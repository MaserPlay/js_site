// Animated pedestrian traffic developed with ChatGPT assistance.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { SidewalkTraffic } from './sidewalk-traffic.mjs';
import type { StreetAgent } from './sidewalk-traffic.mjs';
import { fetchJson } from './utils.mjs';
import { scooterPrototypes } from './scooter-models.mjs';
import { walkablePavement } from './walkable-pavement.mjs';
import { normalizePedestrianCount } from './debug-controls.mjs';
import { cityDestinations } from './pedestrian-destinations.mjs';

type Model = {
    id: string;
    url: string;
    nodeId: string;
    meshNodeId: string;
    forwardAxis: Possible2DAxisSide;
    animations: { walk: string; idle: string };
};

type ActorView = {
    agent: StreetAgent;
    root: THREE.Group;
    mixer: THREE.AnimationMixer;
    walk: THREE.AnimationAction;
    idle: THREE.AnimationAction;
    active: THREE.AnimationAction;
    gait: PedestrianGait;
};

type Prototype = { model: Model; source: THREE.Object3D; walk: THREE.AnimationClip; idle: THREE.AnimationClip };

const spawnFractions = [0.19, 0.77, 0.33, 0.92, 0.44, 0.60, 0.07, 0.53, 0.84, 0.26, 0.12, 0.68, 0.39, 0.97, 0.48];

function tagged(root: THREE.Object3D, id: string): THREE.Object3D | undefined {
    let found: THREE.Object3D | undefined;
    root.traverse(object => { if (object.userData.web_id === id) found = object; });
    return found;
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
        const moving = speed >= (this.walking ? 0.1 : 0.2);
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

export class StreetCrowd {
    readonly group = new THREE.Group();
    private readonly views: ActorView[] = [];
    private readonly riders: { agent: StreetAgent; root: THREE.Group }[] = [];
    private readonly prototypes: Prototype[] = [];
    private spawnCursor = 0;
    private readonly viewVolume = new THREE.Frustum();
    private readonly viewProjection = new THREE.Matrix4();
    private readonly animationBounds = new THREE.Sphere(new THREE.Vector3(), 1.65);
    private readonly destinations: string[] = [];

    private constructor(readonly traffic: SidewalkTraffic, private readonly footpaths: RoadEdge[]) {
        this.group.name = "Pedestrians";
    }

    static create(network: RoadNetworkData, city: THREE.Object3D, mayCross: (edgeId: string) => boolean): StreetCrowd {
        const footpaths = network.edges.filter(edge => edge.mode === "pedestrian" && edge.kind === "sidewalk");
        const crowd = new StreetCrowd(new SidewalkTraffic(network, mayCross, walkablePavement(city, footpaths)), footpaths);
        for (const visit of cityDestinations) {
            if (crowd.traffic.addDestination(visit)) crowd.destinations.push(visit.id);
        }
        const models = scooterPrototypes(city);
        if (footpaths.length) models.forEach((root, index) => {
            const edge = footpaths[(index * 2) % footpaths.length];
            const agent = crowd.traffic.spawn(edge.id, index ? 0.1 : 0.74, "scooter", index ? 0.33 : 0.71);
            if (!agent) return;
            const pose = crowd.traffic.pose(agent);
            root.position.set(pose.x, pose.y, pose.z);
            root.rotation.y = pose.yaw;
            crowd.group.add(root);
            crowd.riders.push({ agent, root });
        });
        return crowd;
    }

    async loadPedestrians(baseUrl: string): Promise<void> {
        const catalog = await fetchJson<{ models: Model[] }>(baseUrl + "/pedestrian-catalog.json");
        const loader = new GLTFLoader();
        const files = new Map([...new Set(catalog.models.map(model => model.url))]
            .map(url => [url, loader.loadAsync(baseUrl + "/" + url)]));
        await Promise.all(files.values());
        for (const model of catalog.models) {
            const gltf = await files.get(model.url)!;
            const source = tagged(gltf.scene, model.nodeId);
            const walk = THREE.AnimationClip.findByName(gltf.animations, model.animations.walk);
            const idle = THREE.AnimationClip.findByName(gltf.animations, model.animations.idle);
            if (source && tagged(source, model.meshNodeId) && walk && idle) this.prototypes.push({ model, source, walk, idle });
            else console.warn("Pedestrian rig or animation unavailable:", model.id);
        }
    }

    /** Change population without restarting the crossing controllers or reloading models. */
    setPopulation(count: number): void {
        count = normalizePedestrianCount(count, 0);
        while (this.views.length > count) {
            const view = this.views.pop()!;
            this.traffic.remove(view.agent);
            this.group.remove(view.root);
            view.mixer.stopAllAction();
            view.mixer.uncacheRoot(view.mixer.getRoot());
            view.root.traverse(object => {
                if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose();
            });
        }
        if (!this.footpaths.length || !this.prototypes.length) return;
        const slots = this.footpaths.length * spawnFractions.length;
        // Spread skeleton allocation across frames, even if the slider jumps to its maximum.
        const target = Math.min(count, this.views.length + 2);
        for (let tries = 0; this.views.length < target && tries < slots; tries++) {
            const index = this.spawnCursor++;
            const slot = index % slots;
            const path = this.footpaths[slot % this.footpaths.length];
            const origin = spawnFractions[Math.floor(slot / this.footpaths.length)];
            const variation = (0.19 + index * 0.61803398875) % 1;
            const destination = index % 4 === 3 ? this.destinations[Math.floor(index / 4) % this.destinations.length] : undefined;
            const agent = (destination ? this.traffic.spawn(destination, 0.4, "walk", variation) : undefined)
                ?? this.traffic.spawn(path.id, origin, "walk", variation);
            if (!agent) continue;
            const prototype = this.prototypes[(index + Math.floor(index / this.footpaths.length)) % this.prototypes.length];
            this.createView(agent, prototype, variation);
        }
    }

    private createView(agent: StreetAgent, { model, source, walk: walkClip, idle: idleClip }: Prototype, variation: number): void {
        const rig = clone(source);
        rig.traverse(object => {
            if (typeof object.userData.web_variant_id === "string") {
                object.visible = object.userData.web_variant_id === model.meshNodeId;
            }
        });
        const root = new THREE.Group();
        root.name = "Pedestrian";
        const basis = new THREE.Group();
        basis.rotation.y = rigHeadingCorrection(source.userData.web_forward_axis ?? model.forwardAxis);
        basis.add(rig);
        root.add(basis);
        const mixer = new THREE.AnimationMixer(rig);
        const walk = mixer.clipAction(walkClip);
        const idle = mixer.clipAction(idleClip).play();
        idle.time = idleClip.duration * variation;
        const pose = this.traffic.pose(agent);
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
        this.group.add(root);
        this.views.push({ agent, root, mixer, walk, idle, active: idle, gait: new PedestrianGait() });
    }

    update(delta: number, camera: THREE.Camera, fogFar?: number): void {
        this.traffic.update(delta);
        this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.viewVolume.setFromProjectionMatrix(this.viewProjection);
        for (const view of this.riders) this.positionActor(view.agent, view.root, delta, camera, fogFar);
        const animationDelta = Math.min(delta, 0.12);
        for (const view of this.views) {
            const walking = view.gait.update(view.agent.speed, animationDelta);
            this.positionActor(view.agent, view.root, delta, camera, fogFar);
            if (!view.root.visible) continue;
            this.animationBounds.center.copy(view.root.position);
            this.animationBounds.center.y += 0.85;
            if (!this.viewVolume.intersectsSphere(this.animationBounds)) continue;
            const action = walking ? view.walk : view.idle;
            if (action !== view.active) {
                action.reset().play();
                if (action === view.walk) action.time = action.getClip().duration * (view.agent.side + 1) / 2;
                view.active.crossFadeTo(action, 0.19, false);
                view.active = action;
            }
            if (action === view.walk) view.walk.setEffectiveTimeScale(Math.max(0.25, Math.min(1.7, view.agent.speed / 1.3)));
            view.mixer.update(animationDelta);
        }
    }

    private positionActor(agent: StreetAgent, root: THREE.Group, delta: number, camera: THREE.Camera, fogFar?: number): void {
        const pose = this.traffic.pose(agent);
        root.position.set(pose.x, pose.y, pose.z);
        const angle = pose.yaw - root.rotation.y;
        if (agent.speed > 0) {
            root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-Math.min(delta, 0.12) * 9));
        }
        root.visible = fogFar === undefined || Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) <= fogFar + 2;
    }
}
