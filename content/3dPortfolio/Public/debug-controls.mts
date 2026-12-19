// Debug form state synchronization developed with ChatGPT assistance.
type DebugControls = {
    speed: HTMLInputElement;
    speedOutput: HTMLOutputElement;
    markers: HTMLInputElement;
    overlay: HTMLElement;
    crowd?: { count: HTMLInputElement; output: HTMLOutputElement };
};

export function cityDebugEnabled(search: string): boolean {
    return new URLSearchParams(search).getAll("debug").join(",") === "1";
}

export const DEFAULT_STARTING_VEHICLES = 10;
export const DEFAULT_PEDESTRIAN_COUNT = 6;
const DEFAULT_SIMULATION_SPEED = 1;

export function readSimulationSpeed(speed: Pick<HTMLInputElement, 'valueAsNumber'>): number {
    return Number.isFinite(speed.valueAsNumber) ? speed.valueAsNumber : DEFAULT_SIMULATION_SPEED;
}

// Debug stress-test ceiling, not a hardware limit (ChatGPT-assisted).
export const MAX_PEDESTRIANS = 36;
export function normalizePedestrianCount(count: number, fallback: number): number {
    return Number.isFinite(count) ? Math.min(MAX_PEDESTRIANS, Math.max(0, Math.round(count))) : fallback;
}

export function readPedestrianCount(crowd: Pick<HTMLInputElement, "valueAsNumber">): number {
    return normalizePedestrianCount(crowd.valueAsNumber, DEFAULT_PEDESTRIAN_COUNT);
}

export function bindDebugControls({ speed, speedOutput, markers, overlay, crowd }: DebugControls, page: EventTarget): void {
    const syncSpeed = () => { speedOutput.value = readSimulationSpeed(speed) + '\u00d7'; };
    const syncMarkers = () => { overlay.hidden = !markers.checked; };
    const syncCrowd = () => { if (crowd) crowd.output.value = String(readPedestrianCount(crowd.count)); };
    const sync = () => {
        syncSpeed();
        syncMarkers();
        syncCrowd();
    };
    speed.addEventListener('input', syncSpeed);
    markers.addEventListener('change', syncMarkers);
    crowd?.count.addEventListener("input", syncCrowd);
    // A fresh run always starts at 1x, even if the browser restores an old range value.
    // Back/forward cache resumes the same run and keeps the selected speed.
    const start = () => { speed.valueAsNumber = DEFAULT_SIMULATION_SPEED; sync(); };
    page.addEventListener('pageshow', event => (event as PageTransitionEvent).persisted ? sync() : start());
    start();
}
