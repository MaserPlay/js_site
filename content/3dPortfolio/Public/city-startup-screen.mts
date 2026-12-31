export type CityStartupProgress = { phase: 'metadata'|'models'|'prepare'; completed?:number; total?:number };
export type CityStartupReporter=(progress:CityStartupProgress)=>void;

/** The number is a count of real finished resources, not a time estimate. */
export function writeCityProgress(meter:HTMLProgressElement|null,details:HTMLElement|null,completed?:number,total?:number):void {
    const known=Number.isFinite(completed)&&Number.isFinite(total)&&total!>0&&completed!>=0&&completed!<=total!;
    if(meter){
        if(known){
            if(meter.max!==total!)meter.max=total!;
            if(!meter.hasAttribute('value')||meter.value!==completed!)meter.value=completed!;
        }else if(meter.hasAttribute('value'))meter.removeAttribute('value');
    }
    if(details){const value=known?`${completed} / ${total}`:'';if(details.textContent!==value)details.textContent=value;}
}

export function cityStartupScreen(document: Pick<Document, 'getElementById'>): { reveal: () => void; fail: () => void; report:CityStartupReporter } {
    const element = document.getElementById('city-loading');
    const canvas = document.getElementById('canvas');
    const settle = (state: 'ready' | 'error') => {
        if (!element || element.dataset.state !== 'loading') return;
        element.dataset.state = state;
        canvas?.setAttribute('aria-busy', 'false');
        if (state === 'ready') element.setAttribute('aria-hidden', 'true');
    };
    const report:CityStartupReporter=({phase,completed,total})=>{
        if(!element||element.dataset.state!=='loading')return;
        if(element.dataset.phase!==phase)element.dataset.phase=phase;
        const message=element.querySelector<HTMLElement>('[data-loading-copy]');
        if(message&&element.dataset[phase]&&message.textContent!==element.dataset[phase])message.textContent=element.dataset[phase]!;
        writeCityProgress(element.querySelector('progress'),element.querySelector('[data-city-load-count]'),completed,total);
    };
    return { reveal: () => settle('ready'), fail: () => settle('error'), report };
}

/** Gallery phase is non-modal. A foreground room owns the shared HUD slot. */
export function cityGalleryProgress(document:Pick<Document,'getElementById'>): (total:number,finished:number,foreground:boolean,failed?:number)=>void {
    const panel=document.getElementById('city-gallery-status');
    let previous='';
    return (total,finished,foreground,failed=0)=>{
        if(!panel)return;
        const hidden=foreground||total<=0||finished>=total;
        const key=`${total}:${finished}:${hidden}:${failed}`;
        if(key===previous)return;previous=key;
        panel.hidden=hidden;
        if(hidden)return;
        writeCityProgress(panel.querySelector('progress'),panel.querySelector('[data-gallery-count]'),finished,total);
        const detail=panel.querySelector<HTMLElement>('[data-gallery-failed]');
        if(detail)detail.textContent=failed?`${failed} ${panel.dataset.failed??''}`:'';
    };
}
