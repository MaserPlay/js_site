// Animated pedestrian traffic and the provisional scooter model developed with ChatGPT assistance.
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

const placements = [
    [0, 0.13, 'walk'], [0, 0.73, 'scooter'],
    [1, 0.28, 'walk'], [1, 0.79, 'walk'],
    [2, 0.09, 'scooter'], [2, 0.68, 'walk'],
    [3, 0.22, 'walk'], [3, 0.85, 'walk'],
] as const;
const variations = [0.19, 0.81, 0.63, 0.32, 0.47, 0.88, 0.12, 0.55];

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

function scooterTemplate(): THREE.Group {
    const scooter = new THREE.Group();
    scooter.name = 'Scooter';
    const body = new THREE.MeshStandardMaterial({ color: 0x36b8aa, roughness: 0.7 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x242628, roughness: 0.9 });
    const wheel = new THREE.CylinderGeometry(0.115, 0.115, 0.06, 10);
    for (const z of [-0.39, 0.43]) {
        const part = new THREE.Mesh(wheel, rubber);
        part.position.set(0, 0.115, z);
        part.rotation.z = Math.PI / 2;
        scooter.add(part);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.045, 0.69), body);
    deck.position.set(0, 0.145, -0.02);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.77, 7), body);
    stem.position.set(0, 0.55, 0.37);
    stem.rotation.x = -0.1;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 7), rubber);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0.94, 0.33);
    scooter.add(deck, stem, bar);
    return scooter;
}

export class StreetCrowd {
    readonly group = new THREE.Group();
    private readonly views: ActorView[] = [];

    private constructor(readonly traffic: SidewalkTraffic) {
        this.group.name = 'Pedestrians and scooters';
    }

    static async load(network: RoadNetworkData, baseUrl: string, mayCross: (edgeId: string) => boolean): Promise<StreetCrowd> {
        const catalog = await fetchJson<{ models: Model[] }>(baseUrl + '/pedestrian-catalog.json');
        const footpaths = network.edges.filter(edge => edge.mode === 'pedestrian' && edge.kind === 'sidewalk');
        const crowd = new StreetCrowd(new SidewalkTraffic(network, mayCross));
        if (!catalog.models.length || !footpaths.length) return crowd;

        const loader = new GLTFLoader();
        const files = new Map([...new Set(catalog.models.map(model => model.url))]
            .map(url => [url, loader.loadAsync(baseUrl + '/' + url)]));
        await Promise.all(files.values());
        const scooter = scooterTemplate();

        for (const [i, [pathIndex, fraction, kind]] of placements.entries()) {
            const model = catalog.models[(i * 3 + pathIndex) % catalog.models.length];
            const gltf = await files.get(model.url)!;
            const source = tagged(gltf.scene, model.nodeId);
            const walkClip = THREE.AnimationClip.findByName(gltf.animations, model.animations.walk);
            const idleClip = THREE.AnimationClip.findByName(gltf.animations, model.animations.idle);
            if (!source || !tagged(source, model.meshNodeId) || !walkClip || !idleClip) {
                console.warn('Pedestrian rig or animation unavailable:', model.id);
                continue;
            }

            const edge = footpaths[pathIndex % footpaths.length];
            const agent = crowd.traffic.spawn(edge.id, fraction, kind, variations[i]);
            if (!agent) continue;

            const rig = clone(source);
            rig.traverse(object => {
                if (typeof object.userData.web_variant_id === 'string') {
                    object.visible = object.userData.web_variant_id === model.meshNodeId;
                }
            });
            const root = new THREE.Group();
            root.name = kind === 'scooter' ? 'Scooter rider' : 'Pedestrian';
            const basis = new THREE.Group();
            basis.rotation.y = rigHeadingCorrection(source.userData.web_forward_axis ?? model.forwardAxis);
            basis.add(rig);
            root.add(basis);
            if (kind === 'scooter') {
                basis.position.y = 0.17;
                root.add(scooter.clone());
            }
            const mixer = new THREE.AnimationMixer(rig);
            const walk = mixer.clipAction(walkClip);
            const idle = mixer.clipAction(idleClip).play();
            idle.time = idleClip.duration * variations[i];
            const pose = crowd.traffic.pose(agent);
            root.position.set(pose.x, pose.y, pose.z);
            root.rotation.y = pose.yaw;
            crowd.group.add(root);
            crowd.views.push({ agent, root, mixer, walk, idle, active: idle });
        }

        return crowd;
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
            const action = view.agent.kind === 'walk' && view.agent.speed > 0.09 ? view.walk : view.idle;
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
