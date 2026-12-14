import * as THREE from 'three';
import { warn } from './notification.mjs';
import { markCityShadowMeshes } from './city-shadows.mjs';
import { ProjectExhibits } from './project-exhibits.mjs';
import { addFinalContactLinks } from './final-contact-links.mjs';
import { projectInteriorFloors } from './project-interior-floors.mjs';
import { makeProjectWindowPreview } from './project-window-preview.mjs';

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

    public readonly boudingBox: THREE.Box3 = new THREE.Box3()
    private placed = false;
    private closedRoom: string | undefined;
    private parcelInMotion = false;
    private facadeStarted = false;
    private facadeArt?: THREE.Object3D;
    private readonly windowPreview?: THREE.Group;

    constructor(
        private readonly data: BuildingModel, 
        private readonly model: THREE.Group,
        private readonly rContext: () => RenderContext,
        private readonly loadInterior?: () => Promise<{ scene: THREE.Group }>,
        private readonly prepareInterior?: (roots: readonly THREE.Object3D[]) => Promise<void>,
        private readonly loadFacade?: () => Promise<{ scene: THREE.Group }>,
    ) {
        this.windowPreview = loadInterior ? makeProjectWindowPreview(data.id, model) : undefined;
        if (this.windowPreview) {
            this.windowPreview.traverse(object => { object.userData.projectWindowPreview = true; });
            model.add(this.windowPreview);
        }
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
        this.model.position.y += liftOffset;
        this.model.quaternion.fromArray(placement.quaternion)
        this.model.scale.fromArray(placement.scale)
        this.facadeArt?.removeFromParent();
        this.boudingBox.setFromObject(this.model);
        if (this.facadeArt) this.model.add(this.facadeArt);
    }
    get exteriorRoot(): THREE.Object3D { return this.model; }
    setParcelInMotion(moving: boolean): void { this.parcelInMotion = moving; }
    setParcelMotionPosition(x: number, y: number, z: number): void {
        const position = this.model.position;
        const dx = x - position.x, dy = y - position.y, dz = z - position.z;
        position.set(x, y, z);
        const { min, max } = this.boudingBox;
        min.set(min.x + dx, min.y + dy, min.z + dz);
        max.set(max.x + dx, max.y + dy, max.z + dz);
    }
    get canLoadFacade(): boolean { return !!this.loadFacade && !this.facadeStarted; }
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
    onClicked(_ray: THREE.Ray): boolean {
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
        if (!load) return camera.enterBuilding(...points, this.modelId);
        return camera.enterBuildingWhenReady(...points, async () => {
            const { scene } = await load();
            markCityShadowMeshes(scene);
            const ctx = this.rContext();
            const project = this.technical_name;
            const exhibits = project ? new ProjectExhibits(project, scene, this.model, ctx.camera, camera, this.modelId) : undefined;
            const stopLinks = this.modelId === 'building.avenue.08' ? addFinalContactLinks(scene, ctx.camera, camera) : undefined;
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
                const ready = camera.onRoomReady(this.modelId, () => document.body.append(button));
                const exit = camera.setRoomExit(() => current === 2 && change());
                stopFloors = () => { button.remove(); ready(); exit(); };
            }
            if (this.prepareInterior) {
                try { await this.prepareInterior([scene]); }
                catch (error) { console.warn('Interior shader preflight failed:', error); }
            }
            this.model.add(scene);
            if (this.windowPreview) this.windowPreview.visible = false;
            return () => {
                if (this.windowPreview) this.windowPreview.visible = true;
                stopFloors?.();
                exhibits?.dispose();
                stopLinks?.();
                disposeInterior(scene);
            };
        }, error => {
            console.warn('Could not load the project interior:', error);
            warn('Не удалось загрузить интерьер. Попробуйте открыть здание ещё раз.');
        }, this.modelId);
    }
}

export class ProjectsManager {
    constructor(
        public readonly placementData:BuildingPlacementsData,
        private readonly sContext: () => SceneContext
    ) {}
    setup() {
        // Placement by exported model ID developed with ChatGPT assistance.
        const models = new Map(this.sContext().projectBuildings.map((building) => [building.modelId, building]));
        for (const placement of this.placementData.buildings) {
            models.get(placement.modelId)?.showProjectAt(placement);
        }
    }
}