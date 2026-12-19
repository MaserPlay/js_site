type ProjectPress = { id: number; x: number; y: number; slop: number; open: () => boolean };

// A drag may start after an arbitrarily long hold. Select on press, commit only a completed tap.
const projectPressSlop = (type: string): number => type === 'touch' ? 12 : type === 'pen' ? 8 : 5;

export function installCityProjectPress(canvas: HTMLCanvasElement, pick: (event: PointerEvent) => (() => boolean) | undefined): void {
    let press: ProjectPress | undefined;
    let swallowClick = false;

    const cancel = () => { press = undefined; };
    const open = () => {
        const current = press;
        cancel();
        if (current?.open()) swallowClick = true;
    };
    const moved = (event: PointerEvent) => !!press &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > press.slop;

    canvas.addEventListener('pointerdown', event => {
        // A second finger cancels the first candidate; OrbitControls still receives the gesture.
        if (press) { cancel(); return; }
        if (!event.isPrimary) return;
        swallowClick = false;
        if (event.button !== 0 || event.buttons !== 1 || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
        const activate = pick(event);
        if (!activate) return;
        press = {id:event.pointerId, x:event.clientX, y:event.clientY, slop:projectPressSlop(event.pointerType), open:activate};
    }, true);
    canvas.addEventListener('pointermove', event => {
        if (event.pointerId === press?.id && (moved(event) ||
            event.getCoalescedEvents?.().some(moved))) cancel();
    }, true);
    canvas.addEventListener('pointerup', event => {
        if (event.pointerId !== press?.id) return;
        // Commit the original target once; do not activate whatever the camera now points at.
        if (moved(event)) cancel();
        else open();
    }, true);
    const cancelPointer = (event: PointerEvent) => { if (event.pointerId === press?.id) cancel(); };
    canvas.addEventListener('pointercancel', cancelPointer, true);
    canvas.addEventListener('lostpointercapture', cancelPointer, true);
    canvas.addEventListener('wheel', cancel, {capture:true, passive:true});
    canvas.ownerDocument.defaultView?.addEventListener('blur', cancel);
    canvas.addEventListener('click', event => {
        if (!swallowClick) return;
        swallowClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
}
