import type { Viewer } from "./index.mjs";

import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import * as THREE from 'three';
import { VehicleActor } from "./vehicle.mjs";
import { bindDebugControls, readSimulationSpeed, readPedestrianCount, cityDebugEnabled, DEFAULT_STARTING_VEHICLES, DEFAULT_PEDESTRIAN_COUNT } from "./debug-controls.mjs";

const enabled = cityDebugEnabled(location.search);
const panel = document.getElementById("debug");
if (enabled && panel) {
    panel.hidden = false;
    document.getElementById("city-settings")?.remove();
} else {
    panel?.remove();
}

const elements = {
    simulation_speed: $<HTMLInputElement>("#simulation-speed")[0]!,
    simulation_speed_out: $<HTMLOutputElement>('output[for="simulation-speed"]')[0]!,
    starting_vehicles_count: $<HTMLInputElement>("#starting-vehicles-count")[0]!,
    starting_vehicles_count_out: $<HTMLOutputElement>("output[for=\"starting-vehicles-count\"]")[0]!,
    pedestrian_count: $<HTMLInputElement>("#pedestrian-count")[0]!,
    pedestrian_count_out: $<HTMLOutputElement>('output[for="pedestrian-count"]')[0]!,
    simulation_pause: $<HTMLButtonElement>("#simulation-pause")[0]!,
    debug_markers: $<HTMLInputElement>("#debug-labels")[0]!
}

const debugContext = {
    starting_vehicles_count: DEFAULT_STARTING_VEHICLES,
    simulationEnabled: true,
    debugRenderer: undefined as CSS2DRenderer | undefined,
    textMarkPool: Array<CSS2DObject>(0) 
}

export function modificateDelta(delta:DeltaTime) {
    return elements.simulation_speed ? readSimulationSpeed(elements.simulation_speed) * delta * Number(debugContext.simulationEnabled) : delta;
}

export function getPedestrianCount(): number {
    return elements.pedestrian_count ? readPedestrianCount(elements.pedestrian_count) : DEFAULT_PEDESTRIAN_COUNT;
}

export function getStartingVehiclesCount() {
    return debugContext.starting_vehicles_count
}

export function setup(viewer:Viewer) {
    if (!enabled || !elements.starting_vehicles_count) return;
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

export function loop(_delta: DeltaTime, sContext: SceneContext): void {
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