// Animated pedestrian traffic developed with ChatGPT assistance.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { SidewalkTraffic } from './sidewalk-traffic.mjs';
import type { StreetAgent } from './sidewalk-traffic.mjs';
import { fetchJson } from './utils.mjs';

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
};

type Prototype = { model: Model; source: THREE.Object3D; walk: THREE.AnimationClip; idle: THREE.AnimationClip };

const spawnFractions = [0.19, 0.77, 0.33, 0.92, 0.44, 0.60, 0.07];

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

export class StreetCrowd {
    readonly group = new THREE.Group();
    private readonly views: ActorView[] = [];
    private spawnCursor = 0;

    private constructor(readonly traffic: SidewalkTraffic, private readonly footpaths: RoadEdge[], private readonly prototypes: Prototype[]) {
        this.group.name = "Pedestrians";
    }

    static async load(network: RoadNetworkData, baseUrl: string, mayCross: (edgeId: string) => boolean): Promise<StreetCrowd> {
        const catalog = await fetchJson<{ models: Model[] }>(baseUrl + "/pedestrian-catalog.json");
        const footpaths = network.edges.filter(edge => edge.mode === "pedestrian" && edge.kind === "sidewalk");
        const loader = new GLTFLoader();
        const files = new Map([...new Set(catalog.models.map(model => model.url))]
            .map(url => [url, loader.loadAsync(baseUrl + "/" + url)]));
        await Promise.all(files.values());
        const prototypes: Prototype[] = [];
        for (const model of catalog.models) {
            const gltf = await files.get(model.url)!;
            const source = tagged(gltf.scene, model.nodeId);
            const walk = THREE.AnimationClip.findByName(gltf.animations, model.animations.walk);
            const idle = THREE.AnimationClip.findByName(gltf.animations, model.animations.idle);
            if (source && tagged(source, model.meshNodeId) && walk && idle) prototypes.push({ model, source, walk, idle });
            else console.warn("Pedestrian rig or animation unavailable:", model.id);
        }
        return new StreetCrowd(new SidewalkTraffic(network, mayCross), footpaths, prototypes);
    }

    /** Change population without restarting the crossing controllers or reloading models. */
    setPopulation(count: number): void {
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
        for (let tries = 0; this.views.length < count && tries < slots; tries++) {
            const index = this.spawnCursor++;
            const slot = index % slots;
            const path = this.footpaths[slot % this.footpaths.length];
            const origin = spawnFractions[Math.floor(slot / this.footpaths.length)];
            const variation = (0.19 + index * 0.61803398875) % 1;
            const agent = this.traffic.spawn(path.id, origin, "walk", variation);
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
        this.views.push({ agent, root, mixer, walk, idle, active: idle });
    }

    update(delta: number, camera: THREE.Camera, fogFar?: number): void {
        this.traffic.update(delta);
        for (const view of this.views) {
            const pose = this.traffic.pose(view.agent);
            view.root.position.set(pose.x, pose.y, pose.z);
            const angle = pose.yaw - view.root.rotation.y;
            if (view.agent.speed > 0) {
                view.root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-Math.min(delta, 0.12) * 9));
            }
            // Keep simulation running when the person is fully masked by ground fog.
            view.root.visible = fogFar === undefined ||
                Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) <= fogFar + 2;
            if (!view.root.visible) continue;
            const action = view.agent.speed > 0.09 ? view.walk : view.idle;
            if (action !== view.active) {
                action.reset().play();
                view.active.crossFadeTo(action, 0.19, false);
                view.active = action;
            }
            if (action === view.walk) view.walk.setEffectiveTimeScale(Math.max(0.25, Math.min(1.7, view.agent.speed / 1.3)));
            view.mixer.update(Math.min(delta, 0.12));
        }
    }
}
