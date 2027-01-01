import type { CityCameraController } from './camera.mjs';

export type StreetAction = { kind:'door' | 'sign'; activate: () => boolean };
const keys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftLeft','ShiftRight']);
const codes = new Map([['KeyW','ArrowUp'],['KeyA','ArrowLeft'],['KeyS','ArrowDown'],['KeyD','ArrowRight']]);

export function cityStreetWalkEnabled(search: string): boolean {
    return new URLSearchParams(search).getAll('street').join(',') === '1';
}

export function installCityStreetWalk(controller: CityCameraController, canvas: HTMLCanvasElement,
    actionAt: (event?: MouseEvent) => StreetAction | undefined, bindFrame: (update: () => void) => void): void {
    if(typeof location==='undefined'||!cityStreetWalkEnabled(location.search))return;
    const start = document.querySelector<HTMLButtonElement>('#city-walk-start');
    const settings = document.querySelector<HTMLDetailsElement>('#city-settings');
    const hud = document.querySelector<HTMLElement>('#city-walk-hud');
    const exit = document.querySelector<HTMLButtonElement>('#city-walk-exit');
    const status = document.querySelector<HTMLElement>('#city-walk-status');
    const hint = hud?.querySelector<HTMLElement>('[data-walk-instructions]');
    const interact = document.querySelector<HTMLButtonElement>('#city-walk-action');
    const capture = document.querySelector<HTMLButtonElement>('#city-walk-capture');
    const reticle = document.querySelector<HTMLElement>('#city-walk-reticle');
    if (!start || !settings || !hud || !exit || !status || !hint || !interact || !capture || !reticle) return;
    const ru = document.documentElement.lang.startsWith('ru');
    capture.textContent = ru ? 'Захватить мышь' : 'Capture mouse';
    const titles = ru ? { door:'E · Войти', sign:'E · Подробнее' } : { door:'E · Enter', sign:'E · Read sign' };
    const unavailable = ru ? 'Курсор недоступен во встроенном просмотре? Открой страницу в отдельной вкладке.' :
        'If this preview blocks mouse capture, open the page in a regular browser tab.';
    capture.title = unavailable;

    const touch=document.defaultView?.matchMedia('(hover: none) and (pointer: coarse)');
    const stick=document.getElementById('city-walk-stick');
    const knob=stick?.firstElementChild as HTMLElement | null;
    let stickId:number|undefined, stickForward=0, stickRight=0;
    let locked = false;
    let visible = false;
    let drag: { id: number; x: number; y: number; moved: number } | undefined;
    let wasDrag = false;
    const held = new Set<string>();
    const drive = () => {
        const pressed = (code: string) => Number(held.has(code) || held.has(codes.get(code)!));
        controller.driveStreetWalk(stickId===undefined?pressed('KeyW')-pressed('KeyS'):stickForward,stickId===undefined?pressed('KeyD')-pressed('KeyA'):stickRight,
            held.has('ShiftLeft') || held.has('ShiftRight'));
    };
    const resetStick=()=>{
        const id=stickId;stickId=undefined;stickForward=stickRight=0;
        if(knob)knob.style.transform='';if(id!==undefined&&stick?.hasPointerCapture(id))stick.releasePointerCapture(id);drive();
    };
    const clearKeys = () => { held.clear(); resetStick(); };
    const moveStick=(event:PointerEvent)=>{
        if(event.pointerId!==stickId||!stick)return;
        const rect=stick.getBoundingClientRect(),radius=rect.width*.31;
        const x=(event.clientX-(rect.left+rect.width/2))/radius,y=(event.clientY-(rect.top+rect.height/2))/radius;
        const length=Math.hypot(x,y),amount=length<.12?0:Math.min(1,(length-.12)/.88);
        stickRight=length?x/length*amount:0;stickForward=length?-y/length*amount:0;
        if(knob)knob.style.transform='translate('+stickRight*radius+'px,'+(-stickForward*radius)+'px)';drive();
    };
    stick?.addEventListener('pointerdown',event=>{
        if(!visible||event.pointerType!=='touch'||stickId!==undefined)return;
        event.preventDefault();stickId=event.pointerId;stick.setPointerCapture(stickId);moveStick(event);
    });
    stick?.addEventListener('pointermove',moveStick);
    for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)stick?.addEventListener(type,event=>{
        if(event.pointerId===stickId)resetStick();
    });
    const release = () => {
        clearKeys();
        if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
        drag = undefined;
        locked = false;
        if (document.pointerLockElement === canvas) document.exitPointerLock();
    };
    const showHint = () => {
        hint.textContent = ((locked ? hint.dataset.mouse : hint.dataset.drag) ?? '') + (ru ? ' · Shift — бег' : ' · Shift — run');
        hud.style.top = controller.isFreeRoom ? '4.9rem' : '';
        hud.style.bottom = controller.isFreeRoom ? 'auto' : '';
        exit.textContent = controller.isFreeRoom ? (ru ? 'На улицу' : 'Back to street') : (ru ? 'К виду города' : 'Back to city');
        exit.hidden = locked;
        if(stick)stick.hidden=!visible||!touch?.matches;
        capture.hidden = !!touch?.matches || locked || typeof canvas.requestPointerLock !== 'function';
        if (visible) canvas.style.cursor = locked ? 'none' : 'grab';
    };
    const toggleHud = () => {
        const next = controller.canDriveFirstPerson && !document.querySelector('dialog[open]');
        if (next === visible) return;
        visible = next;
        hud.hidden = reticle.hidden = !next;
        settings.hidden = controller.isWalkingStreet;
        if (next) showHint();
        else { if(stick)stick.hidden=true; release(); }
    };
    const stop = () => {
        if (!controller.canDriveFirstPerson) return;
        if (controller.isFreeRoom) { controller.leaveFirstPersonRoom(); toggleHud(); return; }
        controller.stopStreetWalk();
        toggleHud();
        settings.hidden = false;
        settings.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});
    };
    const tryLock = () => {
        if (touch?.matches || locked || !controller.canDriveFirstPerson || typeof canvas.requestPointerLock !== 'function') return;
        try {
            void Promise.resolve(canvas.requestPointerLock()).catch(() => showHint());
        } catch { showHint(); }
    };
    const activate = (action: StreetAction | undefined) => {
        if (action?.activate()) { toggleHud(); return true; }
        return false;
    };
    document.addEventListener('pointerlockchange', () => {
        const nowLocked = document.pointerLockElement === canvas;
        if (!controller.canDriveFirstPerson) { if (nowLocked) document.exitPointerLock(); return; }
        if (locked && !nowLocked) {
            locked = false;
            if (controller.isFreeRoom) showHint();
            else stop();
            return;
        }
        locked = nowLocked;
        showHint();
    });
    document.addEventListener('pointerlockerror', () => { if (visible) showHint(); });
    start.disabled = false;
    start.addEventListener('click', () => {
        if (!controller.startStreetWalk()) {
            status.textContent = status.dataset.unavailable ?? '';
            return;
        }
        status.textContent = '';
        settings.open = false;
        toggleHud();
        tryLock();
    });
    capture.addEventListener('click',tryLock);
    interact.addEventListener('click',() => { activate(actionAt()); });
    exit.addEventListener('click',stop);
    let checkedAt = -Infinity;
    bindFrame(() => {
        toggleHud();
        if (settings.hidden !== controller.isWalkingStreet) settings.hidden = controller.isWalkingStreet;
        if (!visible) return;
        const now = performance.now();
        if (now-checkedAt < 100) return;
        checkedAt = now;
        const target = actionAt();
        interact.hidden = !target;
        if (target) interact.textContent = titles[target.kind];
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
    window.addEventListener('blur',()=>{clearKeys();if(drag&&canvas.hasPointerCapture(drag.id))canvas.releasePointerCapture(drag.id);drag=undefined;});
    touch?.addEventListener('change',()=>{resetStick();if(visible)showHint();});
    window.addEventListener('keydown',event => {
        if (!controller.canDriveFirstPerson || document.querySelector('dialog[open]')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            if (locked && controller.isFreeRoom) document.exitPointerLock();
            else stop();
            return;
        }
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.code === 'KeyE' && !event.repeat) { event.preventDefault(); activate(actionAt()); return; }
        if (!keys.has(event.code)) return;
        event.preventDefault();
        held.add(event.code);
        drive();
    },true);
    window.addEventListener('keyup',event => { if (held.delete(event.code)) drive(); });
    document.addEventListener('mousemove',event => {
        if (locked && controller.canDriveFirstPerson) controller.lookStreetWalk(event.movementX,event.movementY);
    });
    canvas.addEventListener('pointerdown',event => {
        if (locked || !controller.canDriveFirstPerson || drag || (event.pointerType!=='touch'&&!event.isPrimary) || event.button !== 0) return;
        wasDrag = false;
        drag = {id:event.pointerId,x:event.clientX,y:event.clientY,moved:0};
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove',event => {
        if (!drag || locked || event.pointerId !== drag.id) return;
        const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
        drag.moved += Math.hypot(dx,dy);
        if (drag.moved > 4) {
            controller.lookStreetWalk(dx,dy);
            canvas.style.cursor = 'grabbing';
        }
        drag.x = event.clientX;
        drag.y = event.clientY;
    });
    const endDrag = (event: PointerEvent) => {
        if (drag?.id !== event.pointerId) return;
        wasDrag = drag.moved > 4 || event.type !== 'pointerup';
        drag = undefined;
        if (visible && !locked) showHint();
    };
    canvas.addEventListener('pointerup',endDrag);
    canvas.addEventListener('pointercancel',endDrag);
    canvas.addEventListener('lostpointercapture',endDrag);
    canvas.addEventListener('click',event => {
        if (!controller.canInteractStreet || (!locked && wasDrag)) return;
        event.preventDefault();
        if (!activate(actionAt(locked ? undefined : event)) && !locked) tryLock();
    });
}
