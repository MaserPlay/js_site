import { TOUCH } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CityCameraController } from './camera.mjs';

/** Mobile modes use native OrbitControls; mouse, wheel and keyboard mappings stay as authored. */
export function installCityTouchControls(orbit: OrbitControls, controller: CityCameraController, doc: Document,
    bindFrame: (update:()=>void)=>void): void {
    const bar=doc.getElementById('city-touch-controls');
    if(!bar)return;
    const win=doc.defaultView;
    const touch=win?.matchMedia('(hover: none) and (pointer: coarse)');
    if(!touch||!win)return;
    const baseRotateSpeed=orbit.rotateSpeed;
    const scaleRotation=()=>{orbit.rotateSpeed=baseRotateSpeed*(touch.matches?Math.min(1,win.innerHeight/Math.max(1,win.innerWidth)):1);};
    const button=bar.querySelector<HTMLButtonElement>('[data-touch-mode]');
    if(!button)return;
    let mode:'pan'|'rotate'='rotate';
    const apply=()=>{
        orbit.touches.ONE=touch.matches&&mode==='pan'?TOUCH.PAN:TOUCH.ROTATE;
        orbit.touches.TWO=TOUCH.DOLLY_PAN;
        scaleRotation();
        button.dataset.touchMode=mode;
        button.setAttribute('aria-pressed',String(mode==='pan'));
    };
    const loading=doc.getElementById('city-loading');
    const sync=()=>{
        const visible=touch.matches&&controller.canInteractOverview&&orbit.enabled&&
            loading?.dataset.state==='ready'&&!doc.querySelector('dialog[open]');
        if(bar.hidden===visible)bar.hidden=!visible;
    };
    const toggle=()=>{mode=mode==='rotate'?'pan':'rotate';apply();};
    // The HTML button owns its touch tap, even if native compatibility click is delayed
    // or its hit target changes. Preserve mouse and keyboard activation.
    let press:{id:number;x:number;y:number;cancelled:boolean}|undefined;
    let touchHandled=false;
    button.addEventListener('pointerdown',event=>{
        touchHandled=false;
        if(event.pointerType!=='touch'||!event.isPrimary||event.button!==0)return;
        press={id:event.pointerId,x:event.clientX,y:event.clientY,cancelled:false};
    });
    button.addEventListener('pointermove',event=>{
        if(press?.id===event.pointerId&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>12)
            press.cancelled=true;
    });
    button.addEventListener('pointerup',event=>{
        if(press?.id!==event.pointerId)return;
        const rect=button.getBoundingClientRect();
        const tap=!press.cancelled&&Math.hypot(event.clientX-press.x,event.clientY-press.y)<=12&&
            event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom;
        press=undefined;
        touchHandled=true;
        if(tap&&!bar.hidden)toggle();
    });
    for(const type of ['pointercancel','lostpointercapture'] as const)button.addEventListener(type,event=>{
        if(press?.id===event.pointerId){press=undefined;touchHandled=true;}
    });
    button.addEventListener('click',event=>{
        if(touchHandled&&event.detail!==0){touchHandled=false;return;}
        touchHandled=false;
        toggle();
    });
    touch.addEventListener('change',()=>{apply();sync();});
    win.addEventListener('resize',scaleRotation);
    apply();sync();bindFrame(sync);
}
