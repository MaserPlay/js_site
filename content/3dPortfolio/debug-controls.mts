// Debug form state synchronization developed with ChatGPT assistance.
type DebugControls = {
    speed: HTMLInputElement;
    speedOutput: HTMLOutputElement;
    markers: HTMLInputElement;
    overlay: HTMLElement;
};

export function readSimulationSpeed(speed: Pick<HTMLInputElement, 'valueAsNumber'>): number {
    return Number.isFinite(speed.valueAsNumber) ? speed.valueAsNumber : 1;
}

export function bindDebugControls({ speed, speedOutput, markers, overlay }: DebugControls, page: EventTarget): void {
    const syncSpeed = () => { speedOutput.value = readSimulationSpeed(speed) + '\u00d7'; };
    const syncMarkers = () => { overlay.hidden = !markers.checked; };
    const sync = () => {
        syncSpeed();
        syncMarkers();
    };
    speed.addEventListener('input', syncSpeed);
    markers.addEventListener('change', syncMarkers);
    // Browsers can restore form values without dispatching input or change.
    page.addEventListener('pageshow', sync);
    sync();
}
