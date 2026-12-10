// Debug form state synchronization developed with ChatGPT assistance.
type DebugControls = {
    speed: HTMLInputElement;
    speedOutput: HTMLOutputElement;
    markers: HTMLInputElement;
    overlay: HTMLElement;
    crowd?: { count: HTMLInputElement; output: HTMLOutputElement };
};

export function readSimulationSpeed(speed: Pick<HTMLInputElement, 'valueAsNumber'>): number {
    return Number.isFinite(speed.valueAsNumber) ? speed.valueAsNumber : 1;
}

export function readPedestrianCount(crowd: Pick<HTMLInputElement, "valueAsNumber">): number {
    const count = crowd.valueAsNumber;
    return Number.isFinite(count) ? Math.min(16, Math.max(0, Math.round(count))) : 6;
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
    // Browsers can restore form values without dispatching input or change.
    page.addEventListener('pageshow', sync);
    sync();
}
