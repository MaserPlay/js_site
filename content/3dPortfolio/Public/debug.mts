import type { Viewer } from "./index.mjs";

import { bindDebugControls, readSimulationSpeed, readPedestrianCount, cityDebugEnabled, DEFAULT_STARTING_VEHICLES, DEFAULT_PEDESTRIAN_COUNT } from "./debug-controls.mjs";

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
    simulation_pause: document.querySelector<HTMLButtonElement>("#simulation-pause")!
} : undefined;

const debugContext = {
    starting_vehicles_count: DEFAULT_STARTING_VEHICLES,
    simulationEnabled: true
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

export function setup(_viewer: Viewer) {
    if (!enabled || !elements?.starting_vehicles_count) return;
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

    bindDebugControls({
        speed: elements.simulation_speed,
        speedOutput: elements.simulation_speed_out,
        crowd: { count: elements.pedestrian_count, output: elements.pedestrian_count_out },
    }, window);
}
