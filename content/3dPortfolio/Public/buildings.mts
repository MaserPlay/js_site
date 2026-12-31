import * as THREE from 'three';
import { Scene } from './scene.mjs';
import type { ModelProgress } from './city-deferred-models.mjs';
import { markCityShadowMeshes } from './city-shadows.mjs';
import { projectContactBounds } from './city-project-contact-shadows.mjs';

import { projectInteriorFloors } from './project-interior-floors.mjs';
import { makeProjectWindowPreview } from './project-window-preview.mjs';
import { prepareInteriorHandoff } from './project-interior-handoff.mjs';
import { RoomWalkSpace } from './city-room-walk.mjs';

// Each deferred GLB owns its GPU data; keep the permanently loaded facade.
function disposeInterior(root: THREE.Object3D): void {
    root.removeFromParent();
    const geometry = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        geometry.add(node.geometry);
        for (const mat of Array.isArray(node.material) ? node.material : [node.material]) materials.add(mat);
    });
    for (const mat of materials) {
        for (const field of Object.values(mat)) if (field instanceof THREE.Texture) textures.add(field);
        mat.dispose();
    }
    for (const item of geometry) item.dispose();
    for (const texture of textures) texture.dispose();
}

export class ProjectBuilding implements MouseInteractible {
    readonly opensOnPress = true;

    public readonly boudingBox: THREE.Box3 = new THREE.Box3()
    private placed = false;
    private closedRoom: string | undefined;
    private parcelInMotion = false;
    private facadeStarted = false;
    private facadeArt?: THREE.Object3D;
    private windowPreview?:THREE.Group;
    private visualShell?:THREE.Group;
    private labelVisualBounds?:THREE.Box3;
    private readonly labelWorldBounds=new THREE.Box3();
    private labelBoundsDirty=true;
    private labelSurfaceY=0;
    private emergenceStarted=false;
    private emergenceOffsetY=0;
    private exteriorLoaded=false;
    private exteriorPending?:Promise<void>;
    private exteriorController?:AbortController;
    private exteriorSpeculative=false;
    private exteriorDownloading=false;
    private exteriorError=false;
    private exteriorProgress?:Parameters<ModelProgress>[0];
    private readonly exteriorListeners=new Set<ModelProgress>();
    private exteriorMounted?: (root:THREE.Object3D)=>Promise<void>|void;
    private exteriorPreflight?: (root:THREE.Object3D)=>void;

    constructor(
        private readonly data: BuildingModel, 
        private readonly model: THREE.Group,
        private readonly rContext: () => RenderContext,
        private readonly loadInterior?: (progress?: ModelProgress,signal?:AbortSignal) => Promise<{ scene: THREE.Group }>,
        private readonly prepareInterior?: (roots: readonly THREE.Object3D[]) => Promise<void>,
        private readonly loadFacade?: () => Promise<{ scene: THREE.Group }>,
        private readonly localBounds?:THREE.Box3,
        private readonly loadExterior?: (progress?:ModelProgress,signal?:AbortSignal)=>Promise<{scene:THREE.Group}>,
        readonly prefetchInterior?: (signal:AbortSignal)=>Promise<void>,
    ) {
        this.exteriorLoaded=!loadExterior;
        if(this.exteriorLoaded)this.installWindowPreview(model);
    }
    private installWindowPreview(model:THREE.Group):void {
        const modelPreview: unknown = model.userData.windowPreview;
        delete model.userData.windowPreview;
        this.windowPreview = this.loadInterior
            ? modelPreview instanceof THREE.Group ? modelPreview : makeProjectWindowPreview(this.modelId, model)
            : undefined;
        if (this.windowPreview) {
            this.windowPreview.traverse(object => {
                object.userData.projectWindowPreview = true;
                object.raycast = () => {};
            });
            model.add(this.windowPreview);
        }
    }
    get hasDeferredExterior():boolean {return !!this.loadExterior;}
    get canPrefetchExterior():boolean {return !this.exteriorLoaded&&!this.exteriorPending&&!this.exteriorError;}
    get exteriorSettled():boolean {return this.exteriorLoaded||this.exteriorError;}
    get exteriorFailed():boolean {return this.exteriorError;}
    get exteriorTransferring():boolean{return this.exteriorDownloading;}
    onExteriorMount(callback:(root:THREE.Object3D)=>Promise<void>|void,preflight?:(root:THREE.Object3D)=>void):void {
        this.exteriorMounted=callback;this.exteriorPreflight=preflight;
    }
    // Move only the visual child, never the final collision box or authored entrance transform.
    setEmergenceOffset(worldY:number, surfaceY?:number):void {
        if(!this.visualShell)return;
        this.emergenceStarted=true;
        this.emergenceOffsetY=worldY;
        if(surfaceY!==undefined)this.labelSurfaceY=surfaceY;
        this.visualShell.position.y=worldY/this.model.scale.y;
        this.labelBoundsDirty=true;
    }
    /**
     * Real rendered roof, not the always-present collision proxy. Cache the
     * world bounds; only lifts, sorting or a new mounted shell move them.
     * Return opacity from the amount of roof that has emerged above its shaft.
     */
    readLabelPose(anchor:THREE.Vector3, reducedMotion=false):number {
        if(!this.placed||!this.model.visible||this.exteriorError)return 0;
        let bounds=this.boudingBox;
        if(this.hasDeferredExterior){
            const shell=this.visualShell;
            if(!shell||shell.parent!==this.model||!shell.visible||(!this.exteriorLoaded&&!this.emergenceStarted)||
                !this.labelVisualBounds||this.labelVisualBounds.isEmpty())return 0;
            if(this.labelBoundsDirty){
                shell.updateWorldMatrix(true,false);
                this.labelWorldBounds.copy(this.labelVisualBounds).applyMatrix4(shell.matrixWorld);
                this.labelBoundsDirty=false;
            }
            bounds=this.labelWorldBounds;
        }
        if(bounds.isEmpty())return 0;
        bounds.getCenter(anchor);
        anchor.y=bounds.max.y+.65;
        if(!this.parcelInMotion&&this.emergenceOffsetY>=0)return 1;
        const exposed=bounds.max.y-this.labelSurfaceY;
        if(exposed<=0)return 0;
        if(reducedMotion)return 1;
        const fadeHeight=Math.max(.35,Math.min(3.5,(bounds.max.y-bounds.min.y)*.55));
        return THREE.MathUtils.smoothstep(exposed,0,fadeHeight);
    }
    private readonly contactAnchor=new THREE.Vector3();
    private contactLocalBounds?:THREE.Box3;
    private readonly contactWorldBounds=new THREE.Box3();
    /** The same live shell and exposure used by the label, including sorting and emergence. */
    readContactShadow(rect:THREE.Vector4,parameters:THREE.Vector4):void {
        const opacity=this.readLabelPose(this.contactAnchor);
        if(opacity<=0){parameters.set(0,0,0,0);return;}
        let bounds=this.hasDeferredExterior?this.labelWorldBounds:this.boudingBox;
        const root=this.visualShell??this.model;
        if(!this.contactLocalBounds)this.contactLocalBounds=projectContactBounds(root);
        if(!this.contactLocalBounds.isEmpty()){
            root.updateWorldMatrix(true,false);
            bounds=this.contactWorldBounds.copy(this.contactLocalBounds).applyMatrix4(root.matrixWorld);
        }
        const halfX=Math.max(.25,(bounds.max.x-bounds.min.x)*.5-.12);
        const halfZ=Math.max(.25,(bounds.max.z-bounds.min.z)*.5-.12);
        const height=Math.max(0,bounds.max.y-this.labelSurfaceY);
        rect.set((bounds.min.x+bounds.max.x)*.5,(bounds.min.z+bounds.max.z)*.5,halfX,halfZ);
        parameters.set(this.labelSurfaceY,opacity,Math.min(1.65,.5+height*.10),Math.min(2.2,height*.2));
    }

    cancelExteriorPrefetch():void {
        if(this.exteriorSpeculative&&this.exteriorDownloading)this.exteriorController?.abort();
    }
    async ensureExterior(progress?:ModelProgress,speculative=false,signal?:AbortSignal):Promise<void> {
        signal?.throwIfAborted();
        if(this.exteriorLoaded||!this.loadExterior)return;
        // The explicitly requested facade owns its in-flight prefetch rather
        // than aborting and downloading it again.
        if(this.exteriorController?.signal.aborted&&this.exteriorPending){
            await this.exteriorPending.catch(()=>undefined);return this.ensureExterior(progress,speculative,signal);
        }
        if(!speculative)this.exteriorSpeculative=false;
        const report:ModelProgress=value=>{this.exteriorProgress=value;for(const listener of this.exteriorListeners)listener(value);};
        if(progress){this.exteriorListeners.add(progress);if(this.exteriorProgress)progress(this.exteriorProgress);}
        if(!this.exteriorPending){
            this.exteriorError=false;
            const controller=this.exteriorController=new AbortController();
            this.exteriorSpeculative=speculative;this.exteriorDownloading=true;
            this.exteriorPending=Promise.resolve().then(()=>this.loadExterior!(report,controller.signal)).then(async ({scene})=>{
                this.exteriorDownloading=false;
                if(controller.signal.aborted){disposeInterior(scene);throw controller.signal.reason;}
                this.visualShell=new THREE.Group();
                this.visualShell.add(scene);
                // One local geometry measurement when the visual arrives; collision metadata is unchanged.
                this.labelVisualBounds=new THREE.Box3().setFromObject(this.visualShell);
                this.labelBoundsDirty=true;
                this.installWindowPreview(scene);
                markCityShadowMeshes(this.visualShell);
                this.exteriorPreflight?.(this.visualShell);
                await this.prepareInterior?.([this.visualShell]).catch(()=>undefined);
                this.model.add(this.visualShell);
                await this.exteriorMounted?.(this.visualShell);
                this.exteriorLoaded=true;
            }).catch(error=>{this.exteriorError=!controller.signal.aborted;throw error;}).finally(()=>{
                this.exteriorPending=undefined;this.exteriorProgress=undefined;this.exteriorController=undefined;
                this.exteriorDownloading=false;this.exteriorSpeculative=false;
            });
        }
        const stop=()=>{if(!this.exteriorSpeculative&&this.exteriorDownloading)this.exteriorController?.abort();};
        if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
        try{await this.exteriorPending;}finally{signal?.removeEventListener('abort',stop);if(progress)this.exteriorListeners.delete(progress);}
    }
    // Model-ID lookup for project placement added with ChatGPT assistance.
    get modelId() {
        return this.data.id;
    }
    get technical_name() {
        return this.data.technical_name === null ? undefined : this.data.technical_name
    }
    hideProject() {
        this.placed = this.model.visible = false;
    }
    setClosedRoomVisibility(modelId: string | undefined): void {
        this.closedRoom = modelId;
        this.model.visible = this.placed && (modelId === undefined || modelId === this.modelId);
    }
    showProjectAt(placement: BuildingPlacementData, liftOffset = 0) {
        this.placed = true;
        this.setClosedRoomVisibility(this.closedRoom);
        this.model.position.fromArray(placement.position)
        this.labelSurfaceY=placement.position[1];
        this.labelBoundsDirty=true;
        this.model.position.y += liftOffset;
        this.model.quaternion.fromArray(placement.quaternion)
        this.model.scale.fromArray(placement.scale)
        this.facadeArt?.removeFromParent();
        if(this.localBounds){this.model.updateWorldMatrix(true,false);this.boudingBox.copy(this.localBounds).applyMatrix4(this.model.matrixWorld);}
        else this.boudingBox.setFromObject(this.model);
        if (this.facadeArt) this.model.add(this.facadeArt);
    }
    get exteriorRoot(): THREE.Object3D { return this.model; }
    setParcelInMotion(moving: boolean): void { this.parcelInMotion = moving; }
    setParcelMotionPosition(x: number, y: number, z: number, surfaceY?:number): void {
        if(surfaceY!==undefined)this.labelSurfaceY=surfaceY;
        this.labelBoundsDirty=true;
        const position = this.model.position;
        const dx = x - position.x, dy = y - position.y, dz = z - position.z;
        position.set(x, y, z);
        const { min, max } = this.boudingBox;
        min.set(min.x + dx, min.y + dy, min.z + dz);
        max.set(max.x + dx, max.y + dy, max.z + dz);
    }
    get canLoadFacade(): boolean { return !!this.loadFacade && !this.facadeStarted && this.exteriorLoaded; }
    async addFacadeArtwork(track: (root: THREE.Object3D) => void): Promise<void> {
        if (!this.loadFacade || this.facadeStarted) return;
        this.facadeStarted = true;
        try {
            const { scene } = await this.loadFacade();
            scene.traverse(node => { node.castShadow = node.receiveShadow = false; });
            this.facadeArt = scene;
            this.model.add(scene);
            track(scene);
        } catch (error) {
            console.warn("Optional facade sign could not load:", error);
        }
    }
    addTo(to: THREE.Group) {
        to.add(this.model)
    }
    // Visibility gating, light markers and entry route developed with ChatGPT assistance.
    isHovered(ray: THREE.Ray): boolean {
        return this.model.visible && !this.parcelInMotion && ray.intersectsBox(this.boudingBox)
    }
    pickDistance(ray: THREE.Ray): number | undefined {
        if (!this.model.visible || this.parcelInMotion) return;
        return ray.intersectBox(this.boudingBox,new THREE.Vector3())?.distanceTo(ray.origin);
    }
    getInteriorLighting(): { positions: THREE.Vector3[]; distance: number } | undefined {
        const lights = this.data.interaction.point.interiorLighting;
        if (!this.placed || !lights || !(lights.distance > 0)) return undefined;

        this.model.updateWorldMatrix(true, false);
        return {
            positions: lights.positions.map(point => this.model.localToWorld(new THREE.Vector3().fromArray(point))),
            distance: lights.distance,
        };
    }
    streetEntranceDistance(eye: THREE.Vector3): number | undefined {
        if (!this.model.visible || this.parcelInMotion) return;
        const route = this.data.interaction.cameraRoute.points;
        const door = route.at(-2), inside = route.at(-1);
        if (!door || !inside) return;
        this.model.updateWorldMatrix(true,false);
        const threshold = this.model.localToWorld(new THREE.Vector3().fromArray(door));
        const entrance = this.model.localToWorld(new THREE.Vector3().fromArray(inside));
        const delta = new THREE.Vector3().subVectors(eye, threshold);
        const distance = Math.hypot(delta.x,delta.z);
        if (distance > 5.8 || Math.abs(delta.y) > 1.45) return;
        // Door marker and inside marker define the side where the street entrance actually is.
        const out = threshold.sub(entrance);
        if (delta.x*out.x + delta.z*out.z < -.22*Math.hypot(out.x,out.z)) return;
        return distance;
    }
    onClicked(_ray: THREE.Ray): boolean { return this.open(); }

    /** Same interaction for a canvas click and a deep link. */
    open(): boolean {
        if (!this.model.visible || this.parcelInMotion) return false;
        const route = this.data.interaction.cameraRoute;
        const arrival = route.points.at(-1);
        if (!arrival) return false;
        const doorway = route.points.at(-2) ?? arrival;
        this.model.updateWorldMatrix(true, false);
        const toWorld = (point: PossibleVector3) => this.model.localToWorld(
            new THREE.Vector3().fromArray(point)
        );
        const camera = this.rContext().cameraController;
        const points = [toWorld(doorway), toWorld(arrival), toWorld(route.lookAt)] as const;
        const load = this.loadInterior;
        const onFoot = camera.isWalkingStreet;
        const floorsForWalk = projectInteriorFloors(this.modelId);
        const makeWalkSpace = () => {
            const eyeHeight = 1.5*this.model.getWorldScale(new THREE.Vector3()).y;
            const heights = [points[1].y-eyeHeight];
            if (floorsForWalk) heights.push(toWorld(floorsForWalk.points.at(-1)!).y-eyeHeight);
            return new RoomWalkSpace(this.model,points[0],points[1],heights,eyeHeight);
        };
        if (!load) return camera.enterBuilding(...points, this.modelId, onFoot ? makeWalkSpace() : undefined);
        return camera.enterBuildingWhenReady(...points, async (signal, report) => {
            await this.ensureExterior(progress=>report(progress.done?{stage:'prepare'}:{stage:'download',...progress}),false,signal);
            if(signal.aborted)return {update:()=>{},release:()=>{}};
            const isCafe = this.modelId === 'building.avenue.08';
            const project = this.technical_name;
            // Optional room UI is not part of the overview's critical module graph.
            // Request its code and data alongside the chosen interior, not after it finishes.
            const exhibit=project ? import('./project-exhibits.mjs').then(api=>({api,data:api.beginProjectExhibitData(project)}))
                .catch(error=>{console.warn('Project panels unavailable:',error);return undefined;}) : undefined;
            const cafe=isCafe ? import('./final-contact-links.mjs').then(async api=>({api,links:await api.prepareCafeLinks()}))
                .catch(error=>{console.warn('Cafe panels unavailable:',error);return undefined;}) : undefined;
            const [{ scene }, exhibitUI, cafeUI] = await Promise.all([
                load(progress => report(progress.done ? { stage:'prepare' } : { stage:'download', ...progress }),signal), exhibit, cafe,
            ]);
            if (signal.aborted) {
                disposeInterior(scene);
                return { update: () => {}, release: () => {} };
            }
            report({stage:'prepare'});
            markCityShadowMeshes(scene);
            const ctx = this.rContext();
            const exhibits = project && exhibitUI
                ? new exhibitUI.api.ProjectExhibits(project, scene, this.model, ctx.camera, camera, this.modelId, exhibitUI.data, signal) : undefined;
            const stopLinks = cafeUI?.api.addFinalContactLinks(scene, ctx.camera, camera, cafeUI.links, signal);
            const upperReviews = scene.getObjectsByProperty('type', 'Mesh').some(node =>
                node.userData.web_role === 'review-surface' && Number(node.userData.city_floor) === 2);
            const floors = upperReviews ? projectInteriorFloors(this.modelId) : undefined;
            let stopFloors: (() => void) | undefined;
            if (floors) {
                const initial = floors.points.map(toWorld);
                const lowerLook = toWorld(floors.lowerLookAt);
                const upperLook = toWorld(floors.upperLookAt);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-dark city-interior-stair';
                const localRu = document.documentElement.lang.startsWith('ru');
                let current = 1;
                const change = () => {
                    const up = current === 1;
                    const route = up ? initial : initial.slice().reverse();
                    if (!camera.moveWithinRoom(route, up ? upperLook : lowerLook, () => {
                        current = up ? 2 : 1;
                        button.textContent = current === 1 ? (localRu ? '↑ По лестнице · 2 этаж' : '↑ Stairs · Floor 2')
                            : (localRu ? '↓ По лестнице · 1 этаж' : '↓ Stairs · Floor 1');
                        button.disabled = false;
                        exhibits?.setFloor(current);
                    })) return false;
                    button.disabled = true;
                    return true;
                };
                button.textContent = localRu ? '↑ По лестнице · 2 этаж' : '↑ Stairs · Floor 2';
                button.addEventListener('click', change);
                const ready = camera.onRoomReady(this.modelId, () => (document.getElementById('city-interior-controls') ?? document.body).prepend(button), signal);
                const exit = camera.setRoomExit(() => current === 2 && change(), signal);
                stopFloors = () => { button.remove(); ready(); exit(); };
            }
            const handoff = prepareInteriorHandoff(scene, this.windowPreview);
            if (this.prepareInterior) {
                try { await this.prepareInterior([scene]); }
                catch (error) { console.warn('Interior shader preflight failed:', error); }
            }
            handoff.update(0);
            const release = () => {
                handoff.restorePreview();
                stopFloors?.();
                exhibits?.dispose();
                stopLinks?.();
                disposeInterior(scene);
            };
            // The request may have been cancelled during GPU preparation. Do not
            // attach a stale room to the scene, even for one frame.
            if (signal.aborted) {
                release();
                return { update: () => {}, release: () => {} };
            }
            this.model.add(scene);
            return {
                walkSpace: onFoot ? makeWalkSpace() : undefined,
                update: handoff.update,
                release,
            };
        }, () => {}, this.modelId, () => camera.isWalkingStreet===onFoot && this.model.visible && !this.parcelInMotion && toWorld(doorway).distanceToSquared(points[0])<1e-6);
    }
}

export class ProjectsManager {
    constructor(
        public readonly placementData:BuildingPlacementsData,
        private readonly sContext: Scene
    ) {}
    setup() {
        // Placement by exported model ID developed with ChatGPT assistance.
        const models = new Map(this.sContext.projectBuildings.map((building) => [building.modelId, building]));
        for (const placement of this.placementData.buildings) {
            models.get(placement.modelId)?.showProjectAt(placement);
        }
    }
}