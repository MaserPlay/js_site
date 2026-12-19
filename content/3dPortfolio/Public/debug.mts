import type { Viewer } from "./index.mjs";

import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import * as THREE from 'three';
import { VehicleActor } from "./vehicle.mjs";
import { bindDebugControls, readSimulationSpeed, readPedestrianCount, cityDebugEnabled, DEFAULT_STARTING_VEHICLES, DEFAULT_PEDESTRIAN_COUNT } from "./debug-controls.mjs";
import { Scene } from "./scene.mjs";

const browser = typeof document !== "undefined" && typeof location !== "undefined";
const enabled = browser && cityDebugEnabled(location.search);
const panel = browser ? document.getElementById("debug") : null;
if (enabled && panel) {
    panel.hidden = false;
    document.getElementById("city-settings")?.remove();
} else {
    panel?.remove();
}

const elements = browser ? {
    simulation_speed: document.querySelector<HTMLInputElement>("#simulation-speed")!,
    simulation_speed_out: document.querySelector<HTMLOutputElement>('output[for="simulation-speed"]')!,
    starting_vehicles_count: document.querySelector<HTMLInputElement>("#starting-vehicles-count")!,
    starting_vehicles_count_out: document.querySelector<HTMLOutputElement>("output[for=\"starting-vehicles-count\"]")!,
    pedestrian_count: document.querySelector<HTMLInputElement>("#pedestrian-count")!,
    pedestrian_count_out: document.querySelector<HTMLOutputElement>('output[for="pedestrian-count"]')!,
    simulation_pause: document.querySelector<HTMLButtonElement>("#simulation-pause")!,
    debug_markers: document.querySelector<HTMLInputElement>("#debug-labels")!
} : undefined;

const debugContext = {
    starting_vehicles_count: DEFAULT_STARTING_VEHICLES,
    simulationEnabled: true,
    debugRenderer: undefined as CSS2DRenderer | undefined,
    textMarkPool: Array<CSS2DObject>(0) 
}

export function modificateDelta(delta:DeltaTime) {
    return elements?.simulation_speed ? readSimulationSpeed(elements.simulation_speed) * delta * Number(debugContext.simulationEnabled) : delta;
}

export function getPedestrianCount(): number {
    return elements?.pedestrian_count ? readPedestrianCount(elements.pedestrian_count) : DEFAULT_PEDESTRIAN_COUNT;
}

export function getStartingVehiclesCount() {
    return debugContext.starting_vehicles_count
}

export function setup(viewer:Viewer) {
    if (!enabled || !elements?.starting_vehicles_count) return;
    const debugRenderer = debugContext.debugRenderer = new CSS2DRenderer();
    elements.starting_vehicles_count.addEventListener("input", () => {
        localStorage.setItem("starting_vehicles_count", elements.starting_vehicles_count.value)
        location.reload()
    })
    elements.simulation_pause.addEventListener("click", () => {
        debugContext.simulationEnabled = !debugContext.simulationEnabled
    })

    // First-run traffic default fixed with ChatGPT assistance.
    const countInput = elements.starting_vehicles_count;
    const savedCount = Number(localStorage.getItem("starting_vehicles_count") ?? countInput.value);
    if (Number.isInteger(savedCount) &&
        savedCount >= Number(countInput.min) && savedCount <= Number(countInput.max)) {
        countInput.value = String(savedCount);
    }
    debugContext.starting_vehicles_count = countInput.valueAsNumber;
    elements.starting_vehicles_count_out.value = countInput.value;

    debugContext.textMarkPool = Array(debugContext.starting_vehicles_count).fill(() => {
        const css2dObj = new CSS2DObject(document.createElement('div'))
        css2dObj.element.className = 'badge bg-dark text-white';
        css2dObj.visible = false;
        css2dObj.element.style.whiteSpace = 'pre-line';
        return css2dObj
    }).map(f => f())

    const debugMarkGroup = new THREE.Group()
    debugMarkGroup.name = "debugGroup"
    // Empty marker group handling fixed with ChatGPT assistance.
    for (const marker of debugContext.textMarkPool) debugMarkGroup.add(marker);
    // Keep the label renderer from walking the entire city (ChatGPT-assisted).
    const labelsScene = new THREE.Scene();
    labelsScene.add(debugMarkGroup);

    Object.assign(debugRenderer.domElement.style, {
        position: 'fixed',
        inset: '0',
        pointerEvents: 'none',
    });

    // The form is the source of truth for startup and restored values (ChatGPT-assisted).
    const overlay = debugRenderer.domElement;
    overlay.id = "city-debug-overlay";
    bindDebugControls({
        speed: elements.simulation_speed,
        speedOutput: elements.simulation_speed_out,
        markers: elements.debug_markers,
        crowd: { count: elements.pedestrian_count, output: elements.pedestrian_count_out },
        overlay,
    }, window);
    document.body.append(overlay);

    viewer.addRenderer({
        setSize: (width, height) => debugRenderer.setSize(width, height),
        render: (_scene, camera) => {
            if (!overlay.hidden) debugRenderer.render(labelsScene, camera);
        },
    });
}

export function loop(_delta: DeltaTime, sContext: Scene): void {
    if (!debugContext.debugRenderer || debugContext.debugRenderer.domElement.hidden) return;
    const { textMarkPool } = debugContext;

    for (let i = 0; i < textMarkPool.length; i++) {
        const mark = textMarkPool[i];
        const actor = sContext.actors[i];

        if (!(actor instanceof VehicleActor)) {
            mark.visible = false;
            continue;
        }

        mark.position.copy(actor.position);
        mark.position.y += 3;
        const leader = actor.vehicleAhead;
        const nextEdgeLabel = leader && leader.edgeId !== actor.edgeId ? ' (next edge)' : '';

        const text = [
            "name: " + actor.name,
            "ahead: " + leader?.name + nextEdgeLabel,
            "forwardCar: " + (actor.laneQueue.forwardCar?.name ?? "—"),
            "backCar: " + (actor.laneQueue.backCar?.name ?? "—"),
        ].join("\n");
        if (mark.element.textContent !== text) mark.element.textContent = text;
        mark.visible = true;
    }
}