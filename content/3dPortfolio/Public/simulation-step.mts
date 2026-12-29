// Shared traffic time stepping developed with ChatGPT assistance.
const maximumStepSeconds = 1 / 30;
// Drop time only after a genuine stall, not at e.g. 10 FPS in 3x mode.
const maximumCatchUpSeconds = 0.6;

export function advanceCitySimulation(delta: number, advance: (step: number) => void): number {
    if (!Number.isFinite(delta) || delta <= 0) return 0;
    const seconds = Math.min(delta, maximumCatchUpSeconds);
    const steps = Math.ceil(seconds / maximumStepSeconds);
    const step = seconds / steps;
    for (let i = 0; i < steps; i++) advance(step);
    return seconds;
}

// When hidden traffic must clear a parcel hatch, do only the pedestrian/road-signal
// work the lift needs. Cars, vehicle spawns and boats stay suspended.
export function advanceCityTraffic(delta: number, enabled: boolean, clearance: boolean,
    advance: (step: number) => void, clearPedestrians: (step: number) => void): number {
    if(enabled)return advanceCitySimulation(delta,advance);
    if(clearance)advanceCitySimulation(delta,clearPedestrians);
    return 0;
}
