import type { CityBackgroundPriority } from './city-network-priority.mjs';
import { cityFogCenter } from './city-fog.mjs';
import { CityActorVisualGroup, CityActorVisibility } from './city-actor-visibility.mjs';
// Animated pedestrian traffic developed with ChatGPT assistance.
import * as THREE from 'three';
import { markCityShadowMeshes } from './city-shadows.mjs';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createSharedActorLoader } from './shared-actor-images.mjs';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clonePedestrianRig } from './pedestrian-rig.mjs';
import { createActorLoadQueue } from './actor-load-queue.mjs';
import type { AstraStage1 } from './astra-stage1.mjs';
import { SidewalkTraffic } from './sidewalk-traffic.mjs';
import type { StreetAgent } from './sidewalk-traffic.mjs';
import { fetchJson } from './utils.mjs';
import { cityAssetUrl } from './city-asset-url.mjs';
import { preparedScooterPrototype } from './scooter-prepared.mjs';
import { actorMotionPackBase } from './actor-motion-pack.mjs';
import { walkablePavement } from './walkable-pavement.mjs';
import { normalizePedestrianCount } from './debug-controls.mjs';
import { cityDestinations } from './pedestrian-destinations.mjs';
import { footAnchorBudget, PlantedStop, plantedBlendSeconds } from './planted-stop.mjs';
import { readPortalTrips, randomPortalTrip } from './pedestrian-corridors.mjs';
import type { PortalTrip } from './pedestrian-corridors.mjs';
import { readPortalVisits } from './pedestrian-visit-trips.mjs';
import { choosePedestrianItinerary, chooseStartupItinerary, readPedestrianItineraries } from './pedestrian-itineraries.mjs';
import type { PedestrianItinerary } from './pedestrian-itineraries.mjs';
import type { PortalVisit } from './pedestrian-visit-trips.mjs';
import type { PrepareRenderAssets } from './render-asset-preparation.mjs';

type Model = {
    id: string;
    url: string;
    nodeId: string;
    meshNodeId: string;
    forwardAxis: Possible2DAxisSide;
    footprint?: { halfWidthMetres?: number };
    animations: { walk: string; idle: string; walkSource?: string; idleSource?: string; plantedIdle?: boolean; walkCycleSpeedMps?: number };
};

type ActorView = {
    agent: StreetAgent;
    root: CityActorVisualGroup;
    bodyRadius: number;
    diagnosticModelId: string;
    mixer: THREE.AnimationMixer;
    walk: THREE.AnimationAction;
    idle: THREE.AnimationAction;
    active: THREE.AnimationAction;
    gait: PedestrianGait;
    walkCycleSpeedMps?: number;
    plantedStop?: PlantedStop;
    tripCorridor?: string;
};

type RiderView = { index: number; agent: StreetAgent; root: CityActorVisualGroup; bodyRadius: number };

type Prototype = { model: Model; source: THREE.Object3D; walk: THREE.AnimationClip; idle: THREE.AnimationClip; plantOnStop?: boolean };

const gaitBlendSeconds = 0.19;
const gaitStartSpeedMps = 0.05;
const gaitStopSpeedMps = 0.02;
const defaultWalkCycleSpeedMps = 1.3;

const spawnFractions = [0.19, 0.77, 0.33, 0.92, 0.44, 0.60, 0.07, 0.53, 0.84, 0.26, 0.12, 0.68, 0.39, 0.97, 0.48];

function tagged(root: THREE.Object3D, id: string): THREE.Object3D | undefined {
    let found: THREE.Object3D | undefined;
    root.traverse(object => { if (object.userData.web_id === id) found = object; });
    return found;
}

// Validate separately exported animation clips against the selected rig (ChatGPT-assisted).
function compatibleClip(asset: GLTF | undefined, name: string, rig: THREE.Object3D): THREE.AnimationClip | undefined {
    const clip = asset && THREE.AnimationClip.findByName(asset.animations, name);
    if (!clip || !(clip.duration > 0) || !clip.tracks.length || !clip.validate()) return;
    if (clip.tracks.every(track => {
        const { nodeName } = THREE.PropertyBinding.parseTrackName(track.name);
        return THREE.PropertyBinding.findNode(rig, nodeName) instanceof THREE.Bone;
    })) return clip;
}

// Match the path tangent (+Z) to the GLB heading, not the legacy catalog quaternion (ChatGPT-assisted).
export function rigHeadingCorrection(axis: unknown): number {
    switch (axis) {
        case "-Z": return Math.PI;
        case "+X": return -Math.PI / 2;
        case "-X": return Math.PI / 2;
        default: return 0;
    }
}

/** Debounce short avoidance steps and speed spikes during Walk/Idle blending. */
export class PedestrianGait {
    private walking = false;
    private pendingTime = 0;

    update(speed: number, delta: number): boolean {
        if (!(delta > 0) || !Number.isFinite(delta)) return this.walking;
        const moving = speed >= (this.walking ? gaitStopSpeedMps : gaitStartSpeedMps);
        if (moving === this.walking) this.pendingTime = 0;
        else {
            this.pendingTime += delta;
            if (this.pendingTime >= (moving ? 0.075 : 0.12)) {
                this.walking = moving;
                this.pendingTime = 0;
            }
        }
        return this.walking;
    }
}

// Match the playback rate to the authored flat-foot travel (ChatGPT-assisted).
export function pedestrianWalkRate(speed: number, cycleSpeedMps?: number): number {
    if (!Number.isFinite(speed) || speed <= 0) return 0;
    const nominal = typeof cycleSpeedMps === 'number' && Number.isFinite(cycleSpeedMps) && cycleSpeedMps > 0
        ? cycleSpeedMps : defaultWalkCycleSpeedMps;
    const rate = speed / nominal;
    return Number.isFinite(rate) ? rate : 0;
}

type ParcelOffset = { x: number; y: number; z: number; yaw?: number; hidden?: boolean };

export class StreetCrowd {
    readonly group = new CityActorVisualGroup();
    private readonly views: ActorView[] = [];
    private readonly riders: RiderView[] = [];
    private readonly pendingScooterVisuals=new Map<RiderView,THREE.Object3D>();
    private spawnElapsed=0;
    private scheduleScooterModels?: () => Promise<void>;
    private startScooters?: () => void;
    private trafficEnabled = true;
    private pedestriansEnabled = true;
    private scootersEnabled = true;
    private readonly enabledWaiters = {walk: new Set<() => void>(), scooter: new Set<() => void>()};
    private readonly parseActor = createActorLoadQueue();
    private readonly actorLoader = createSharedActorLoader();
    private readonly prototypes: Prototype[] = [];
    private spawnCursor = 0;
    private readonly viewVolume = new THREE.Frustum();
    private readonly viewProjection = new THREE.Matrix4();
    private readonly animationBounds = new THREE.Sphere(new THREE.Vector3(), 1.65);
    private readonly economyBounds=new THREE.Sphere(new THREE.Vector3(),3);
    private readonly economyVolume=new THREE.Frustum();
    private readonly economyProjection=new THREE.Matrix4();
    private lowVisualCost=false;
    private readonly destinations: string[] = [];
    private portalTrips: PortalTrip[] = [];
    private portalVisits: PortalVisit[] = [];
    private itineraries: PedestrianItinerary[] = [];
    private initialPopulationReady = false;
    private stageEastward?: -1 | 1;

    private constructor(readonly traffic: SidewalkTraffic, private readonly footpaths: RoadEdge[],
        private readonly exportIdentity: Pick<RoadNetworkData, 'exportId' | 'citySha256'>,
        private readonly actorPack?: string, private readonly prepareAssets?: PrepareRenderAssets,
        private readonly stage1?: AstraStage1,private readonly networkPriority?:CityBackgroundPriority) {
        this.group.name = "Pedestrians";
    }

    static create(network: RoadNetworkData, city: THREE.Object3D, mayCross: (edgeId: string) => boolean,
        prepareAssets?: PrepareRenderAssets, stage1?: AstraStage1,
        loadSceneryActors?: () => Promise<THREE.Object3D>, disabled = false, collisionRoot:THREE.Object3D=city,
        startEnabled = !disabled,priority?:CityBackgroundPriority): StreetCrowd {
        const paved = disabled ? [] : network.edges.filter(edge => edge.mode === "pedestrian" && edge.kind === "sidewalk");
        const footpaths = paved.filter(edge => !edge.id.startsWith('edge.walk.s1.'));
        const crowd = new StreetCrowd(new SidewalkTraffic(disabled ? {...network,edges:[]} : network, mayCross, disabled ? undefined : walkablePavement(collisionRoot, paved), stage1?.crossingIds),
            footpaths, { exportId: network.exportId, citySha256: network.citySha256 }, actorMotionPackBase(city), prepareAssets, stage1,priority);
        for (const visit of disabled ? [] : cityDestinations) {
            if (crowd.traffic.addDestination(visit)) crowd.destinations.push(visit.id);
        }
        if (footpaths.length) crowd.startScooters = () => crowd.addScooters(city, loadSceneryActors);
        crowd.setTrafficEnabled(!disabled && startEnabled);
        return crowd;
    }

    setTrafficEnabled(enabled: boolean): void {
        if(this.trafficEnabled !== enabled) this.frameTravel.clear();
        this.trafficEnabled=enabled;
        this.resumeEnabledKinds();
    }

    /** Debug-only independent switches. Disabled actors leave the collision and
     * crossing simulation, retaining downloaded models for instant reuse. */
    setDebugTrafficKinds(transport: boolean, pedestrians: boolean): void {
        if(this.pedestriansEnabled!==pedestrians){
            this.pedestriansEnabled=pedestrians;
            if(!pedestrians){
                while(this.views.length)this.removeView(this.views.length-1);
                this.frameTravel.clear();
            }
        }
        if(this.scootersEnabled!==transport){
            this.scootersEnabled=transport;
            if(!transport)for(const rider of this.riders){
                this.traffic.remove(rider.agent);rider.root.restoreEconomyVisibility();rider.root.visible=false;
            }
        }
        this.resumeEnabledKinds();
    }

    /** Only reduced mobile tiers can suppress completely offscreen visual
     * rigs, and only when shadows are off. The traffic network is unaffected. */
    setLowVisualCost(enabled:boolean):void {
        if(this.lowVisualCost===enabled)return;
        this.lowVisualCost=enabled;this.group.deferHiddenMatrices=enabled;
        const configure=(root:CityActorVisualGroup)=>{
            root.deferHiddenMatrices=enabled;
            if(!enabled)root.restoreEconomyVisibility();
        };
        for(const {root} of this.views)configure(root);
        for(const {root} of this.riders)configure(root);
    }

    cullOutsideViewForEconomy(camera:THREE.Camera):void {
        if(!this.lowVisualCost||!this.group.visible||(!this.views.length&&!this.riders.length))return;
        // Use the final camera, after controls and transitions. A generous
        // three-metre sphere includes the rider, scooter, carried animations
        // and avoids suppressing rigs that can enter the edge next frame.
        camera.updateWorldMatrix(true,false);
        this.economyVolume.setFromProjectionMatrix(this.economyProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),
            camera.coordinateSystem,camera.reversedDepth);
        const cull=(root:CityActorVisualGroup)=>{
            root.restoreEconomyVisibility();
            if(!root.visible)return;
            this.economyBounds.center.copy(root.position);
            this.economyBounds.center.y+=.9;
            if(!this.economyVolume.intersectsSphere(this.economyBounds))root.cullForEconomy();
        };
        // Re-evaluate our own last-frame cull even if the camera moved without
        // a simulation tick. Fog/parcel visibility is still owned by positionActor.
        for(const {root} of this.views)cull(root);
        for(const {root} of this.riders)cull(root);
    }

    private kindEnabled(kind: 'walk'|'scooter'): boolean {
        return this.trafficEnabled && (kind==='walk'?this.pedestriansEnabled:this.scootersEnabled);
    }
    private resumeEnabledKinds(): void {
        for(const kind of ['walk','scooter'] as const)if(this.kindEnabled(kind)){
            for(const resolve of this.enabledWaiters[kind])resolve();
            this.enabledWaiters[kind].clear();
        }
        if(this.kindEnabled('scooter')){
            const start=this.startScooters;
            this.startScooters=undefined;
            start?.();
        }
    }
    private async waitForTraffic(kind: 'walk'|'scooter'='walk'): Promise<void> {
        while(!this.kindEnabled(kind))await new Promise<void>(resolve=>this.enabledWaiters[kind].add(resolve));
    }
    private spawnRider(index: number): StreetAgent | undefined {
        const edge = this.footpaths[(index * 2) % this.footpaths.length];
        return this.traffic.spawn(edge.id, index ? 0.1 : 0.74, "scooter", index ? 0.33 : 0.71);
    }

    private addRider(index: number): RiderView | undefined {
        const agent = this.spawnRider(index);
        if (!agent) return;
        const root = new CityActorVisualGroup();
        root.deferHiddenMatrices=this.lowVisualCost;
        const pose = this.traffic.pose(agent);
        root.name = 'Scooter rider';
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
        this.group.add(root);
        const view = { index, agent, root, bodyRadius: agent.halfLength };
        this.riders.push(view);
        return view;
    }

    private background<T>(job:()=>Promise<T>):Promise<T>{return this.networkPriority?this.networkPriority.run(job):job();}
    private async loadActorVisual(loader: GLTFLoader, url: string, kind: 'walk'|'scooter'='walk'): Promise<GLTF> {
        if(!this.kindEnabled(kind)) await this.waitForTraffic(kind);
        // Keep transfers parallel; only expensive parse/binding work takes turns.
        const download=async(signal?:AbortSignal)=>{
            const response=await fetch(cityAssetUrl(url),{signal});
            if(!response.ok)throw new Error('Cannot load actor: '+response.status+' '+url);
            return response.arrayBuffer();
        };
        const bytes=await (this.networkPriority?this.networkPriority.runAbortable(download):download());
        return this.background(()=>this.parseActor(() => loader.parseAsync(bytes, THREE.LoaderUtils.extractUrlBase(url))));
    }

    private async preferCompact<T>(base: string, load: (pack: string) => Promise<T>, kind: 'walk'|'scooter'='walk'): Promise<T> {
        try {
            return await load(base + '-compact');
        } catch (error) {
            console.warn("The compact actor pack could not load; using the original Blender assets:", error);
            await this.waitForTraffic(kind);
            return load(base);
        }
    }

    private addScooters(city: THREE.Object3D, loadSceneryActors?: () => Promise<THREE.Object3D>): void {
        const base = this.actorPack;
        if (!base) {
            // Legacy exports need runtime geometry repair. Never fetch that code on the current Blender path.
            this.scheduleScooterModels = async () => {
                try {
                    await this.waitForTraffic('scooter');
                    const { scooterPrototypes } = await this.background(()=>import("./scooter-models.mjs"));
                    await this.waitForTraffic('scooter');
                    for (const [index, visual] of scooterPrototypes(city).entries()) {
                        const rider = this.addRider(index);
                        if (!rider) continue;
                        markCityShadowMeshes(visual);
                        this.pendingScooterVisuals.set(rider,visual);
                    }
                } catch (error) { console.warn("Optional legacy scooter visuals unavailable:", error); }
            };
            return;
        }
        const models = ([6, 7] as const).map((id, index) => ({ id, index, rider: this.addRider(index) }));
        // These are an optional visual sidecar, not a dependency of the first city frame.
        this.scheduleScooterModels = async () => {
            let legacy: Promise<THREE.Group[]> | undefined;
            await Promise.all(models.map(async ({ id, index, rider }) => {
                if (!rider) return;
                try {
                    const model = await this.preferCompact(base, pack =>
                        this.loadActorVisual(this.actorLoader, pack + '/scooter-' + id + '.glb','scooter'),'scooter');
                    const visual = preparedScooterPrototype(model.scene, id);
                    markCityShadowMeshes(visual);
                    await this.waitForTraffic('scooter');
                    await this.prepareAssets?.([visual]).catch(error => {
                        console.warn("Scooter graphics preparation could not complete:", error);
                    });
                    this.pendingScooterVisuals.set(rider,visual);
                } catch (error) {
                    console.warn("The Blender scooter could not load; using the authored v13 pose:", id, error);
                    await this.waitForTraffic('scooter');
                    legacy ??= Promise.all([loadSceneryActors?.() ?? Promise.resolve(city), this.background(()=>import("./scooter-models.mjs"))])
                        .then(([source, { scooterPrototypes }]) => scooterPrototypes(source)).catch(error => {
                        console.warn('Authored scooter fallback unavailable:', error);
                        return [];
                    });
                    const fallback = (await legacy)[index];
                    if (fallback) {
                        markCityShadowMeshes(fallback);
                        this.pendingScooterVisuals.set(rider,fallback);
                    } else {
                        this.traffic.remove(rider.agent);
                        this.group.remove(rider.root);
                        this.riders.splice(this.riders.indexOf(rider), 1);
                    }
                }
            }));
        };
    }

    async loadPedestrians(baseUrl: string): Promise<void> {
        await this.waitForTraffic();
        const baseline = () => this.loadPrototypes(baseUrl, false);
        const motion = this.actorPack ? this.preferCompact(this.actorPack, pack =>
            this.loadPrototypes(pack, true)).catch(error => {
            console.warn("The Blender walking pack could not load; using v13 walkers:", error);
            return this.waitForTraffic().then(baseline);
        }) : baseline();
        const corridor = this.exportIdentity.exportId && this.exportIdentity.citySha256
            ? this.background(()=>fetchJson<unknown>(baseUrl + (this.stage1 ? "/astra-stage1" : "") + "/pedestrian-corridors.json")).catch(() => undefined) : undefined;
        const visits = this.exportIdentity.exportId && this.exportIdentity.citySha256
            ? this.background(()=>fetchJson<unknown>(baseUrl + '/pedestrian-visit-trips.json')).catch(() => undefined) : undefined;
        const [prototypes, corridorAsset, visitAsset] = await Promise.all([motion, corridor, visits]);
        this.portalTrips = readPortalTrips(corridorAsset, this.exportIdentity).filter(({ edge }) => this.traffic.addPortalTrip(edge));
        this.portalVisits = readPortalVisits(visitAsset, this.exportIdentity).filter(({ edge, crossings, haltAt }) =>
            this.traffic.addPortalTrip(edge, crossings, haltAt));
        this.itineraries = readPedestrianItineraries(visitAsset, this.exportIdentity).filter(({ edge, crossings, pauses }) =>
            this.traffic.addPortalTrip(edge, crossings, pauses));
        // Loading is already asynchronous; warm the GPU before adding the first visible rigs.
        // Normal rendering remains the fallback if pre-warming is not supported.
        await this.waitForTraffic();
        await this.prepareAssets?.(prototypes.map(({ source }) => source)).catch(error => {
            console.warn("Pedestrian graphics preparation could not complete:", error);
        });
        this.prototypes.push(...prototypes);
    }

    private async loadPrototypes(baseUrl: string, requireOverrides: boolean): Promise<Prototype[]> {
        await this.waitForTraffic();
        const catalog = await this.background(()=>fetchJson<{ models: Model[] }>(baseUrl + "/pedestrian-catalog.json"));
        await this.waitForTraffic();
        if (requireOverrides && catalog.models.length !== 4) throw new Error("Incomplete Blender pedestrian catalog");
        const loader = this.actorLoader;
        const prototypes: Prototype[] = [];
        const files = new Map([...new Set(catalog.models.map(model => model.url))]
            .map(url => [url, this.loadActorVisual(loader, baseUrl + "/" + url)]));
        // An optional animation may be shared by multiple appearances of the same rig.
        const sources = new Set(catalog.models.flatMap(({ animations }) =>
            [animations.walkSource, animations.idleSource].filter((url): url is string => Boolean(url))));
        const clips = new Map([...sources].map(url => [url, (this.networkPriority ? this.loadActorVisual(loader,baseUrl + "/" + url) : loader.loadAsync(baseUrl + "/" + url)).catch(error => {
            console.warn("Optional pedestrian animation unavailable:", url, error);
            return undefined;
        })]));
        await Promise.all([...files.values(), ...clips.values()]);
        const override = async (url: string | undefined, name: string, rig: THREE.Object3D) =>
            url ? compatibleClip(await clips.get(url), name, rig) : undefined;
        for (const model of catalog.models) {
            const gltf = await files.get(model.url)!;
            const source = tagged(gltf.scene, model.nodeId);
            if (source && tagged(source, model.meshNodeId)) {
                const { walk: walkName, idle: idleName, walkSource, idleSource, plantedIdle } = model.animations;
                const alternateWalk = await override(walkSource, walkName, source);
                const walk = alternateWalk ?? THREE.AnimationClip.findByName(gltf.animations, walkName);
                const alternateIdle = await override(idleSource, idleName, source);
                const idle = alternateIdle ?? THREE.AnimationClip.findByName(gltf.animations, idleName);
                if (walk && idle && (!requireOverrides || (alternateWalk && alternateIdle))) {
                    prototypes.push({ model, source: clonePedestrianRig(source, model.meshNodeId),
                        walk, idle, plantOnStop: plantedIdle === true && Boolean(alternateIdle) });
                    continue;
                }
            }
            if (requireOverrides) throw new Error('Incompatible candidate pedestrian: ' + model.id);
            console.warn("Pedestrian rig or animation unavailable:", model.id);
        }
        return prototypes;
    }

    /** Change population without restarting the crossing controllers or reloading models. */
    setPopulation(count: number, delta=0, camera?:THREE.Camera, fogFar?:number): void {
        if(!this.kindEnabled('walk'))return;
        count = normalizePedestrianCount(count, 0);
        for (let i = this.views.length - 1; i >= 0; i--) {
            if (this.traffic.finishedPortalTrip(this.views[i].agent)) this.removeView(i);
        }
        // Keep the main city populated; narrow audited corridor centerlines allow one actor each.
        const tripLimit = count > 1 ? Math.ceil(count / 12) : 0;
        // The checked branches include single-file doors. Admit just one visitor
        // across this shared network; the three independent through corridors remain separate.
        const visiting = 'blender-visit';
        const allowVisitor = count >= 3 && this.portalVisits.length > 0;
        if (this.views.length > count) {
            const through = this.views.flatMap((view, index) => view.tripCorridor && view.tripCorridor !== visiting ? [index] : []);
            const visitors = allowVisitor ? [] : this.views.flatMap((view, index) => view.tripCorridor === visiting ? [index] : []);
            for (const index of [...through.slice(tripLimit), ...visitors].sort((a, b) => b - a)) this.removeView(index);
            while (this.views.length > count) this.removeView(this.views.length - 1);
        }
        if (this.views.length === count) return;
        const occupied = new Set(this.views.flatMap(view => view.tripCorridor ? [view.tripCorridor] : []));
        if (!this.footpaths.length || !this.prototypes.length) return;
        let accept:((pose:{x:number;y:number;z:number})=>boolean)|undefined;
        if(camera){
            this.spawnElapsed+=Math.max(0,Math.min(delta,.15));
            if(this.spawnElapsed<.35)return;
            this.spawnElapsed=0;
            const visibility=new CityActorVisibility(camera,fogFar);
            accept=pose=>visibility.hiddenPerson(pose);
        }
        const slots = this.footpaths.length * spawnFractions.length;
        // Spread skeleton allocation across frames, even if the slider jumps to its maximum.
        const target = Math.min(count, this.views.length + (camera?1:2));
        for (let tries = 0; this.views.length < target && tries < slots; tries++) {
            const index = this.spawnCursor++;
            const slot = index % slots;
            const path = this.footpaths[slot % this.footpaths.length];
            const origin = spawnFractions[Math.floor(slot / this.footpaths.length)];
            const variation = (0.19 + index * 0.61803398875) % 1;
            const destination = index % 4 === 3 ? this.destinations[Math.floor(index / 4) % this.destinations.length] : undefined;
            const initial = !this.initialPopulationReady;
            // One walker per surveyed side. Start them in opposite directions,
            // even at the default six-person density, without taking visiting slots.
            let circuit: readonly string[] | undefined;
            if (initial && index < 2 && count >= 6 && this.stage1) {
                const roll = Math.random();
                const eastward = this.stageEastward ??= roll < .5 ? 1 : -1;
                const side = index === 0 ? 'E' : 'W';
                const direction = index === 0 ? eastward : -eastward;
                // Cover both new junctions even when we pick shorter courtyard walks.
                const zebra = index === 0 ? 'edge.y0.crosswalk.E.' : 'edge.y85back.crosswalk.W.';
                const candidates = this.stage1.walks.filter(route =>
                    route.side === side && route.direction === direction && route.path.some(id => id.startsWith(zebra)));
                const pick = index === 0 ? (2 * roll) % 1 : roll;
                circuit = candidates[Math.floor(pick * candidates.length)]?.path;
            }
            const starter = circuit ? this.traffic.spawn(circuit[0], .3, 'walk', variation,accept) : undefined;
            if (starter && circuit) {
                if (this.traffic.setDirectedRoute(starter, circuit, true)) {
                    const prototype = this.prototypes[index % this.prototypes.length];
                    this.createView(starter, prototype, variation);
                    continue;
                }
                this.traffic.remove(starter);
            }
            const visitor = allowVisitor && !occupied.has(visiting) ? ((initial
                // Start one local outing through a nearby audited doorway. Far portals
                // really are outside the city and need minutes to reach downtown.
                ? chooseStartupItinerary(this.itineraries)
                    ?? randomPortalTrip(this.portalVisits.filter(route => route.initialFraction !== undefined), occupied)
                : choosePedestrianItinerary(this.itineraries)) ?? randomPortalTrip(this.portalVisits, occupied)) : undefined;
            const throughCount = occupied.size - Number(occupied.has(visiting));
            const trip = visitor ?? (throughCount < tripLimit ? ((initial
                ? randomPortalTrip(this.portalTrips.filter(route => route.initialFraction !== undefined), occupied)
                : undefined) ?? randomPortalTrip(this.portalTrips, occupied)) : undefined);
            const traveller = trip ? this.traffic.spawn(trip.edge.id, initial ? trip.initialFraction ?? 0 : 0, "walk", variation,accept) : undefined;
            const agent = traveller ?? (destination ? this.traffic.spawn(destination, 0.4, "walk", variation,accept) : undefined)
                ?? this.traffic.spawn(path.id, origin, "walk", variation,accept);
            if (!agent) continue;
            const prototype = this.prototypes[(index + Math.floor(index / this.footpaths.length)) % this.prototypes.length];
            if (traveller && trip) occupied.add(trip.corridor);
            this.createView(agent, prototype, variation, traveller ? trip?.corridor : undefined);
        }
        if (count > 0 && this.views.length === count) this.initialPopulationReady = true;
    }

    private removeView(index: number): void {
        const [view] = this.views.splice(index, 1);
        this.traffic.remove(view.agent);
        this.group.remove(view.root);
        view.mixer.stopAllAction();
        view.mixer.uncacheRoot(view.mixer.getRoot());
        const disposed = new Set<THREE.Skeleton>();
        view.root.traverse(object => {
            if (object instanceof THREE.SkinnedMesh && !disposed.has(object.skeleton)) {
                object.skeleton.dispose();
                disposed.add(object.skeleton);
            }
        });
    }

    private createView(agent: StreetAgent, { model, source, walk: walkClip, idle: idleClip, plantOnStop }: Prototype,
        variation: number, tripCorridor?: string): void {
        const rig = clonePedestrianRig(source);
        const root = new CityActorVisualGroup();
        root.deferHiddenMatrices=this.lowVisualCost;
        root.name = "Pedestrian";
        const basis = new THREE.Group();
        basis.rotation.y = rigHeadingCorrection(source.userData.web_forward_axis ?? model.forwardAxis);
        markCityShadowMeshes(rig);
        basis.add(rig);
        root.add(basis);
        const mixer = new THREE.AnimationMixer(rig);
        const walk = mixer.clipAction(walkClip);
        walk.time = walkClip.duration * variation;
        const idle = mixer.clipAction(idleClip).play();
        idle.time = idleClip.duration * variation;
        const pose = this.traffic.pose(agent);
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
        this.group.add(root);
        const left = plantOnStop && rig.getObjectByName(THREE.PropertyBinding.sanitizeNodeName('foot.L'));
        const right = plantOnStop && rig.getObjectByName(THREE.PropertyBinding.sanitizeNodeName('foot.R'));
        const plantedStop = left && right ? new PlantedStop(root, basis, left, right) : undefined;
        const modelWidth = model.footprint?.halfWidthMetres;
        const bodyRadius = typeof modelWidth === 'number' && Number.isFinite(modelWidth) &&
            modelWidth > 0 ? Math.max(modelWidth, agent.radius) : agent.radius;
        this.views.push({ agent, root, bodyRadius, diagnosticModelId: model.id, mixer, walk, idle, active: idle, gait: new PedestrianGait(), walkCycleSpeedMps: model.animations.walkCycleSpeedMps, plantedStop, tripCorridor });
    }

    // Export only explicit numeric and state fields, never serialize a live Three.js graph.
    captureDiagnosticWalkers() {
        const n = (value: number) => Math.round(value * 1000) / 1000;
        return ([...this.views, ...this.riders] as (ActorView | RiderView)[]).filter(view=>this.traffic.agents.includes(view.agent)).map(view => {
            const { agent, root } = view;
            const pose = this.traffic.pose(agent);
            return {
                id: root.id, kind: agent.kind, edgeId: agent.edgeId, crossingId: agent.crossing?.id ?? null,
                distance: n(agent.distance), offset: n(agent.offset), speedMps: n(agent.speed),
                velocityXZ: [n(agent.vx), n(agent.vz)], radius: n(agent.radius), halfLength: n(agent.halfLength),
                position: [n(pose.x), n(pose.y), n(pose.z)], yaw: n(pose.yaw), drawnYaw: n(root.rotation.y),
                visible: root.visible, motion: agent.diagnosticMotion ?? 'not-updated',
                modelId: 'diagnosticModelId' in view ? view.diagnosticModelId : null,
                clip: 'active' in view ? view.active.getClip().name : null,
            };
        });
    }

    private readonly frameTravel = new Map<StreetAgent, number>();
    private parcelOffsets?: (agent: StreetAgent) => ParcelOffset | undefined;

    setParcelOffsets(offsets?: (agent: StreetAgent) => ParcelOffset | undefined): void {
        this.parcelOffsets = offsets;
    }

    advanceTraffic(delta: number, clearanceOnly = false): void {
        if(!this.trafficEnabled && !clearanceOnly)return;
        if(this.kindEnabled('scooter'))for(const rider of this.riders)if(!this.traffic.agents.includes(rider.agent)){
            const replacement=this.spawnRider(rider.index);
            if(replacement){rider.agent=replacement;const pose=this.traffic.pose(replacement);rider.root.position.set(pose.x,pose.y,pose.z);rider.root.rotation.y=pose.yaw;}
        }
        this.traffic.update(delta);
        if(clearanceOnly)return;
        // Sum every simulation substep; the last speed alone would miss
        // travel just before a pedestrian stops during a slow render frame.
        for (const { agent } of this.views) {
            this.frameTravel.set(agent, (this.frameTravel.get(agent) ?? 0) + agent.speed * delta);
        }
    }

    update(delta: number, camera: THREE.Camera, fogFar?: number): void {
        const step = Number.isFinite(delta) ? Math.min(Math.max(0, delta), 0.12) : 0;
        this.advanceTraffic(step);
        this.updateVisuals(step, camera, fogFar);
    }

    updateVisuals(delta: number, camera: THREE.Camera, fogFar?: number, allowActorDownloads = true): void {
        if(!this.trafficEnabled)return;
        if (this.kindEnabled('scooter') && allowActorDownloads && this.scheduleScooterModels) {
            void Promise.resolve().then(this.scheduleScooterModels);
            this.scheduleScooterModels = undefined;
        }
        this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.viewVolume.setFromProjectionMatrix(this.viewProjection);
        const activeRiders=this.kindEnabled('scooter')?this.riders.filter(view=>this.traffic.agents.includes(view.agent)):[];
        for (const view of activeRiders)this.positionActor(view.agent, view.root, delta, camera, fogFar);
        if(this.kindEnabled('scooter')&&this.pendingScooterVisuals.size){
            const visibility=new CityActorVisibility(camera,fogFar);
            for(const [rider,visual] of this.pendingScooterVisuals)if(this.traffic.agents.includes(rider.agent)&&visibility.hiddenPerson(rider.root.position)){
                rider.root.add(visual);this.pendingScooterVisuals.delete(rider);
            }
        }
        if(!this.kindEnabled('walk'))return;
        for (const view of this.views) this.positionActor(view.agent, view.root, delta, camera, fogFar);
        for (const view of this.views) {
            const speed = delta > 0 ? (this.frameTravel.get(view.agent) ?? 0) / delta : 0;
            const walking = view.gait.update(view.agent.speed, delta);
            if (!view.root.visible) continue;
            this.animationBounds.center.copy(view.root.position);
            this.animationBounds.center.y += 0.85;
            if (!this.viewVolume.intersectsSphere(this.animationBounds)) continue;
            const action = walking ? view.walk : view.idle;
            view.plantedStop?.beforeAnimation();
            if (action !== view.active) {
                const walkPhase = view.walk.time;
                action.reset().play();
                // Resume the same step after a brief wait instead of jumping to an unrelated phase.
                if (action === view.walk) action.time = walkPhase;
                if (action === view.idle && view.agent.speed < gaitStopSpeedMps) view.plantedStop?.begin();
                view.active.crossFadeTo(action, gaitBlendSeconds, false);
                view.active = action;
            }
            // The outgoing action can still affect the feet during its fade. Its
            // clock must also stop advancing when simulated horizontal travel ends.
            view.walk.setEffectiveTimeScale(pedestrianWalkRate(speed, view.walkCycleSpeedMps));
            view.mixer.update(delta);
            view.plantedStop?.update(delta, walking, footAnchorBudget(view, this.views, activeRiders));
        }
        this.frameTravel.clear();
    }

    private positionActor(agent: StreetAgent, root: CityActorVisualGroup, delta: number, camera: THREE.Camera, fogFar?: number): void {
        root.restoreEconomyVisibility();
        const pose = this.traffic.renderPose(agent);
        const shift = this.parcelOffsets?.(agent);
        root.position.set(pose.x + (shift?.x ?? 0), pose.y + (shift?.y ?? 0), pose.z + (shift?.z ?? 0));
        // Finish the same smooth turn toward the zebra even after the feet stop.
        const angle = (shift?.yaw ?? pose.yaw) - root.rotation.y;
        root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-delta * 9));
        const center=cityFogCenter(camera);
        root.visible = !shift?.hidden && (fogFar === undefined ||
            Math.hypot(root.position.x - center.x, root.position.z - center.z) <= fogFar + 2);
    }
}
