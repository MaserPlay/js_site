// Local, bounded diagnostic export developed with ChatGPT assistance.
import type { InstancedMesh, Object3D } from 'three';
import type { Viewer } from './index.mjs';
import type { StreetCrowd } from './street-crowd.mjs';
import type { VehicleActor } from './vehicle.mjs';
import type { JunctionController } from './road_controllers.mjs';

export const diagnosticSampleIntervalMs = 100;
export const diagnosticWindowMs = 8000;
const maxFrames = Math.ceil(diagnosticWindowMs / diagnosticSampleIntervalMs) + 1;

export class SceneHistory<T> {
    private readonly frames: { at: number; state: T }[] = [];
    private next = -Infinity;

    private trim(now: number): void {
        while (this.frames.length && (now - this.frames[0].at > diagnosticWindowMs ||
            this.frames.length > maxFrames)) this.frames.shift();
    }

    sample(now: number, collect: () => T): void {
        if (now < this.next) return;
        this.next = now + diagnosticSampleIntervalMs;
        this.frames.push({ at: now, state: collect() });
        this.trim(now);
    }

    export(now: number, collect: () => T) {
        this.trim(now);
        return {
            schema: 'maserplay.city-scene-diagnostics',
            version: 1,
            sampleIntervalMs: diagnosticSampleIntervalMs,
            windowMs: diagnosticWindowMs,
            frames: this.frames.map(({ at, state }) => ({ msBeforeCapture: Math.round(now - at), state })),
            current: collect(),
        };
    }
}

export function bindSceneDiagnosticDownload<T>(
    viewer: Pick<Viewer, 'addEventListener'>,
    collect: (timing: { simulationMs: number; frameMs: number; stepMs: number }) => T,
    document: Document,
    now: () => number = () => performance.now(),
): void {
    const button = document.querySelector<HTMLButtonElement>('#download-city-diagnostics');
    if (!button) return;
    const history = new SceneHistory<T>();
    let simulationMs = 0, frameMs = 0, stepMs = 0;
    const snapshot = () => collect({ simulationMs: Math.round(simulationMs), frameMs: rounded(frameMs), stepMs: rounded(stepMs) });
    viewer.addEventListener('loop', event => {
        frameMs = event.realDelta * 1000;
        stepMs = event.delta * 1000;
        simulationMs += stepMs;
    });
    viewer.addEventListener('beforeRender', () => history.sample(now(), snapshot));
    button.disabled = false;
    button.addEventListener('click', () => {
        const capturedAt = new Date().toISOString();
        const json = JSON.stringify({ capturedAt, ...history.export(now(), snapshot) });
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'city-diagnostics-' + capturedAt.replace(/[:.]/g, '-') + '.json';
        document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    });
}

const rounded = (x: number) => Math.round(x * 1000) / 1000;
const vector = ({ x, y, z }: { x: number; y: number; z: number }) => [rounded(x), rounded(y), rounded(z)];

type DiagnosticInputs = {
    render: RenderContext;
    setup: ViewerSetupData;
    network: RoadNetworkData;
    crowd: StreetCrowd;
    roadActors: readonly VehicleActor[];
    instancePoses: ReadonlyMap<InstancedMesh, readonly Object3D[]>;
    signal: (edgeId: string) => ReturnType<JunctionController['readPedestrianDiagnostic']>;
};

export function attachSceneDiagnostics(viewer: Pick<Viewer, 'addEventListener'>, inputs: DiagnosticInputs): void {
    if (typeof document === 'undefined') return;
    const { render, setup, network, crowd, roadActors, instancePoses, signal } = inputs;
    const { camera, controls, cameraController } = render;
    const zebras = network.edges.filter(e => e.mode === 'pedestrian' && e.kind === 'crosswalk').map(e => e.id);
    bindSceneDiagnosticDownload(viewer, timing => {
        const actors = new Map(roadActors.map(actor => [actor.spawnData.transform, actor]));
        const emitted = new Set<number>();
        const vehicles = [];
        for (const [mesh, poses] of instancePoses) for (const pose of poses) {
            if (emitted.has(pose.id)) continue;
            emitted.add(pose.id);
            const actor = actors.get(pose);
            vehicles.push({
                id: pose.id, modelId: actor?.spawnData.modelName ?? mesh.name,
                position: vector(pose.position), yaw: rounded(pose.rotation.y),
                edgeId: actor?.edgeId ?? null, metres: actor ? rounded(actor.distanceAlongEdgeMetres) : null,
                speedMps: actor ? rounded(actor.speed) : null,
            });
        }
        return {
            exportId: network.exportId ?? null, citySha256: network.citySha256 ?? null,
            timing, requestedPedestrians: setup.pedestrianCountGetter(),
            camera: { position: vector(camera.position), rotation: camera.quaternion.toArray().map(rounded),
                orbitTarget: vector(controls.target), fov: camera.fov, aspect: rounded(camera.aspect), overview: cameraController.isOverview },
            signals: zebras.map(id => ({ id, ...(signal(id) ?? { lamp: null, entryAllowed: null }),
                occupied: crowd.traffic.occupiedCrosswalks.has(id) })),
            pedestrians: crowd.captureDiagnosticWalkers(),
            vehicles,
        };
    }, document);
}
