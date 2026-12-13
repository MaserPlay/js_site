// ChatGPT-assisted diagnostic for green approaches only; never used by traffic steering.
const deadband = .075;
const reportAfter = 4;
const renewAfter = 10;

export function observeApproachProgress(previous, current) {
    if (!current) return undefined;
    const {edge, zebra, clock, along} = current;
    if (!previous || previous.edge !== edge || previous.zebra !== zebra ||
        clock < previous.clock || clock - previous.started >= renewAfter) {
        return {edge,zebra,clock,started:clock,anchor:along,initial:along,
            trend:0,switches:0,backward:0,forward:0,oscillating:false};
    }
    const change = along - previous.anchor;
    const state = {...previous,clock};
    if (Math.abs(change) >= deadband) {
        const sign = Math.sign(change);
        state.anchor = along;
        if (state.trend && state.trend !== sign) state.switches++;
        state.trend = sign;
        if (sign < 0) state.backward -= change;
        else state.forward += change;
    }
    const net = along - state.initial;
    state.oscillating = clock - state.started >= reportAfter && state.switches >= 2 &&
        state.backward >= .22 && state.forward >= .22 && net < .22;
    return state;
}
