// Opt-in proof for two compatible parcels. Project identity is never tied to a lot.
import { loadCityProjectCatalog, readCachedCityParcelCatalog, type CityStartupOrder } from './city-project-shell-data.mjs';
import type { ProjectBuilding } from './buildings.mjs';
import type { Viewer } from './index.mjs';
import { defaultParcelSort, fetchParcelOrder, sortCachedParcelCatalog, parcelSortKeys, parseParcelSortChoice } from './project-parcel-sort.mjs';

const dropSeconds = 1.15;
const travelSeconds = 2.2;
const riseAt = dropSeconds + travelSeconds;
const totalSeconds = riseAt + dropSeconds;
const ease = (x: number) => x * x * (3 - 2 * x);
const lerp = (a: number, b: number, progress: number) =>
    progress === 0 ? a : progress === 1 ? b : a + (b - a) * progress;

export function parcelLiftPose(seconds: number): { depth: number; travel: number; done: boolean } {
    if (seconds >= totalSeconds) return { depth: 0, travel: 1, done: true };
    const t = Math.max(0, seconds);
    if (t < dropSeconds) return { depth: ease(t / dropSeconds), travel: 0, done: false };
    if (t < riseAt) return { depth: 1, travel: ease((t - dropSeconds) / travelSeconds), done: false };
    return { depth: ease((totalSeconds - t) / dropSeconds), travel: 1, done: false };
}

// Open the divider after descent has visibly begun and keep it open throughout transit.
export function parcelGateProgress(seconds: number): number {
    const begin = .27;
    if (seconds <= begin || seconds >= totalSeconds) return 0;
    if (seconds < dropSeconds) return ease((seconds - begin) / (dropSeconds - begin));
    if (seconds <= riseAt) return 1;
    return ease(1 - (seconds - riseAt) / dropSeconds);
}

type Pair<T> = readonly [T, T];
const opposite = (index: number) => index === 0 ? 1 : 0;
const apertureMargin = .24;
const liningDepth = 2.8;
const tunnelHeadroom = .6;

export type ParcelShaft = {
    minX: number; maxX: number; minZ: number; maxZ: number; rimY: number; liningBottom: number;
};

export class ProjectParcelSwap {
    private elapsed: number | undefined;
    private reversed = false;
    private arrived = false;
    private drops: Pair<number> = [0, 0];
    private gateTravel = 0;
    private moveGates?: (liftOffset: number) => void;

    setGateMotion(update: (liftOffset: number) => void): void {
        this.moveGates = update;
        update(0);
    }

    static create(search: string, projects: readonly ProjectBuilding[],
                  placements: readonly BuildingPlacementData[], allowPublicSort = false): ProjectParcelSwap | undefined {
        const params = new URLSearchParams(search);
        if (!allowPublicSort && (params.get('debug') !== '1' || params.get('project-swap') !== '1')) return;
        const app = projects.find(p => p.technical_name?.toLowerCase() === 'appai');
        const arcade = projects.find(p => p.technical_name?.toLowerCase() === 'arcadegames');
        if (!app || !arcade || [app, arcade].some(p => p.boudingBox.isEmpty())) return;
        const a = placements.find(p => p.modelId === app.modelId);
        const b = placements.find(p => p.modelId === arcade.modelId);
        if (!a || !b || a.id === b.id) return;
        // This demo is deliberately limited to the surveyed pair and matching orientations/scales.
        const dot = a.quaternion.reduce((sum, v, i) => sum + v * b.quaternion[i]!, 0);
        if (Math.abs(dot) < 0.999 || a.scale.some((v, i) => Math.abs(v - b.scale[i]!) > .01) ||
            Math.abs(a.position[1] - b.position[1]) > .25) return;
        return new ProjectParcelSwap([app, arcade], [a, b]);
    }

    readonly shafts: readonly ParcelShaft[];
    readonly tunnelFloorY: number;

    private constructor(readonly projects: Pair<ProjectBuilding>, private readonly lots: Pair<BuildingPlacementData>) {
        // Both models must fit in both openings, including after the reverse swap.
        const offsets = projects.map((project,i) => {
            const box = project.boudingBox;
            const [x,,z] = lots[i].position;
            return { minX: box.min.x - x, maxX: box.max.x - x, minZ: box.min.z - z, maxZ: box.max.z - z };
        });
        this.shafts = lots.map(({position:[x,y,z]}) => {
            const rimY = y - .17;
            return {
                minX: x + Math.min(...offsets.map(o => o.minX)) - apertureMargin,
                maxX: x + Math.max(...offsets.map(o => o.maxX)) + apertureMargin,
                minZ: z + Math.min(...offsets.map(o => o.minZ)) - apertureMargin,
                maxZ: z + Math.max(...offsets.map(o => o.maxZ)) + apertureMargin,
                rimY, liningBottom: rimY - liningDepth,
            };
        });
        const highest = Math.max(...projects.map(p => p.boudingBox.max.y));
        const lowest = Math.min(...projects.map(p => p.boudingBox.min.y));
        const lowestSill = Math.min(...this.shafts.map(s => s.liningBottom));
        // Both levels fit below the lining, including the reversed height offset and headroom.
        this.tunnelFloorY = lowestSill - 2 * (highest - lowest) - 4;
    }

    get active(): boolean { return this.elapsed !== undefined; }
    get isReversed(): boolean { return this.reversed; }

    receivePositions(projectIndex: 0 | 1) {
        return {
            origin: this.lots[this.reversed ? opposite(projectIndex) : projectIndex].position,
            destination: this.lots[this.reversed ? projectIndex : opposite(projectIndex)].position,
            target: this.reversed ? (projectIndex === 0 ? '01' : '02') : (projectIndex === 0 ? '02' : '01'),
        };
    }

    start(animate: boolean): boolean {
        if (this.active) return false;
        this.elapsed = 0;
        this.arrived = false;
        const highest = Math.max(...this.projects.map(p => p.boudingBox.max.y));
        const lowest = Math.min(...this.projects.map(p => p.boudingBox.min.y));
        const lotHeights = this.lots.map(slot => slot.position[1]);
        const heightDifference = Math.max(...lotHeights) - Math.min(...lotHeights);
        const lowestSill = Math.min(...this.shafts.map(shaft => shaft.liningBottom));
        const drop = highest + heightDifference - lowestSill + tunnelHeadroom;
        // Two tunnel levels keep even the collision boxes apart during the pass.
        this.drops = [drop, drop + highest - lowest + heightDifference + 1];
        // The inner doors slide below the lower of the two platforms, not just below its roof.
        const deepestPlatform = lowest - this.drops[1] - heightDifference;
        this.gateTravel = Math.max(...this.shafts.map(shaft => shaft.rimY)) - deepestPlatform + tunnelHeadroom;
        for (const project of this.projects) project.setParcelInMotion(true);
        if (!animate) this.advance(totalSeconds);
        return true;
    }

    advance(realSeconds: number): boolean {
        if (this.elapsed === undefined) return false;
        this.elapsed += Number.isFinite(realSeconds) ? Math.max(0, realSeconds) : 0;
        const pose = parcelLiftPose(this.elapsed);
        this.moveGates?.(-this.gateTravel * parcelGateProgress(this.elapsed));
        for (const i of [0, 1] as const) {
            const from = this.lots[this.reversed ? opposite(i) : i];
            const to = this.lots[this.reversed ? i : opposite(i)];
            const project = this.projects[i];
            const offset = -this.drops[i] * pose.depth;
            if (pose.travel === 1 && !this.arrived) project.showProjectAt(to, offset);
            project.setParcelMotionPosition(
                lerp(from.position[0], to.position[0], pose.travel),
                lerp(from.position[1], to.position[1], pose.travel) + offset,
                lerp(from.position[2], to.position[2], pose.travel),
                lerp(this.shafts[this.reversed?opposite(i):i]!.rimY,
                    this.shafts[this.reversed?i:opposite(i)]!.rimY,pose.travel),
            );
        }
        if (pose.travel === 1) this.arrived = true;
        if (!pose.done) return false;
        for (const project of this.projects) project.setParcelInMotion(false);
        this.reversed = !this.reversed;
        this.elapsed = undefined;
        return true;
    }
}

type CitySortLift = {
    readonly active: boolean;
    plan(order: readonly string[]): boolean;
    start(animate: boolean): boolean;
    advance(seconds: number): boolean;
};

export function installProjectParcelSwap(viewer: Viewer, swap: ProjectParcelSwap | CitySortLift,
                                         onSettled: () => void, preflight?: () => boolean, cancel?: () => void, initialSortApplied = true,
                                         loadCatalog:()=>Promise<unknown[]> = loadCityProjectCatalog,initialOrderSource:CityStartupOrder['source']='fresh'): void {
    const wantsDebug = new URLSearchParams(location.search).get('project-swap') === '1' &&
        new URLSearchParams(location.search).get('debug') === '1';
    const button = wantsDebug ? document.querySelector<HTMLButtonElement>('#city-project-swap') : null;
    const slider = button ? null : document.querySelector<HTMLInputElement>('#city-project-sort');
    const steps = document.querySelector<HTMLDataListElement>('#city-project-sort-steps');
    const sortLabel = document.querySelector<HTMLOutputElement>('#city-project-sort-label');
    const status = document.querySelector<HTMLElement>('#city-project-sort-status');
    const direction = document.querySelector<HTMLButtonElement>('#city-project-sort-direction');
    if (!button && !slider) return;
    const { cameraController } = viewer.getContext();
    if (button) button.hidden = false;
    const label = button?.textContent ?? '';
    const copy = document.documentElement.lang.toLowerCase().startsWith('en') ? {
        wait: 'Waiting for pedestrians to leave the lots…', loading: 'Loading project catalogue…', moving: 'Rearranging the city…', startup: 'Preparing project buildings…',
        failed: 'Could not load the city project order.',
        initialFallback:'Showing the authored order. Select a sort to update it.',cached:'Showing the saved project catalogue.',
        retry: 'Try again from the city overview.',
        timeout: 'The walkway is busy. Try again in a moment.',
    } : {
        wait: 'Ждём, пока пешеходы покинут площадки…', loading: 'Загружаем каталог проектов…', moving: 'Перестраиваем город…', startup: 'Подготавливаем здания…',
        failed: 'Не удалось загрузить порядок проектов.',
        initialFallback:'Показан исходный порядок. Выберите сортировку для обновления.',cached:'Порядок из сохранённого каталога.',
        retry: 'Повтори из общего вида города.',
        timeout: 'На участке остались пешеходы. Сортировка не изменилась.',
    };
    const announce = (message = '') => { if (status && status.textContent !== message) status.textContent = message; };
    let notice=!initialSortApplied?copy.initialFallback:initialOrderSource==='cached'?copy.cached:'';
    let pending: { sortValue: string; seconds: number } | undefined;
    let activeSort: string | undefined;
    let settledSort = defaultParcelSort;
    let descending = true;
    const renderChoice = () => {
        if (slider) {
            const criterion = steps?.options[slider.valueAsNumber]?.label;
            if (criterion) {
                slider.setAttribute('aria-valuetext', criterion);
                if (sortLabel) sortLabel.textContent = criterion;
            }
        }
        if (direction) {
            direction.setAttribute('aria-pressed', String(descending));
            const criterion=slider?.valueAsNumber===2;
            const russian=!document.documentElement.lang.toLowerCase().startsWith('en');
            const text=criterion?(descending?'Z → A':'A → Z') :
                descending?(russian?'Сначала новые':'Newest first'):(russian?'Сначала старые':'Oldest first');
            const glyph=direction.querySelector('[data-sort-arrow]');
            const caption=direction.querySelector('[data-sort-direction-label]');
            if(glyph)glyph.textContent=descending?'↓':'↑';
            if(caption)caption.textContent=text;
            direction.setAttribute('aria-label',text);
        }
    };
    const restoreChoice = () => {
        const choice = parseParcelSortChoice(settledSort);
        if (!choice || !slider) return;
        slider.valueAsNumber = parcelSortKeys.indexOf(choice.key);
        descending = choice.descending;
        renderChoice();
    };
    let requestId = 0;
    let request: AbortController | undefined;
    const finish = () => {
        if (activeSort !== undefined) settledSort = activeSort;
        activeSort = undefined;
        onSettled();
        announce(notice);
    };
    const dispatch = () => {
        if (!pending || preflight?.() === false) return;
        activeSort = pending.sortValue;
        pending = undefined;
        if (button) button.textContent = label;
        announce(copy.moving);
        const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (swap.start(animate)) {
            if(!swap.active)finish();
        } else {
            activeSort=undefined;
            cancel?.();
            restoreChoice();
            announce(copy.retry);
        }
    };
    const queue = (sortValue: string) => {
        // Cancel a nonmodal pending room visit before its building can change lots.
        if(cameraController.canInteractOverview && cameraController.navigationRoomId) cameraController.leaveForNavigation();
        pending = { sortValue, seconds: 0 };
        dispatch();
        if (pending) {
            if (button) button.textContent = button.dataset.waiting || copy.wait;
            announce(copy.wait);
        }
    };
    const startupBusy=()=>'startupActive' in swap && swap.startupActive === true;
    const synchronizeControls = () => {
        const starting=startupBusy(), busy=starting||swap.active||Boolean(pending)||Boolean(request);
        const blocked = busy || !cameraController.canInteractOverview;
        if(status){
            if(status.dataset.busy!==String(busy))status.dataset.busy=String(busy);
            if(starting&&!request&&!pending&&!swap.active)announce(copy.startup);
            else if(!busy&&status.textContent===copy.startup)announce(notice);
        }
        if (slider) slider.disabled = blocked;
        if (direction) direction.disabled = blocked || !slider;
        if (button) button.disabled = blocked;
    };
    button?.addEventListener('click', () => {
        if (!cameraController.canInteractOverview || swap.active || startupBusy() || pending || request) return;
        queue(settledSort);
        synchronizeControls();
    });
    const applyChoice = async () => {
        if (!slider || !cameraController.canInteractOverview || startupBusy()||swap.active||pending||request) return;
        const key = parcelSortKeys[slider.valueAsNumber];
        if (!key) return;
        renderChoice();
        notice='';
        cancel?.();
        request = undefined;
        pending = undefined;
        if (button) button.textContent = label;
        const id = ++requestId;
        const choice = { key, descending };
        const value = key + (descending ? '-desc' : '-asc');
        let wanted: boolean;
        {
            request = new AbortController();
            announce(copy.loading);
            synchronizeControls();
            try {
                const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
                const fresh=await loadCatalog().catch(()=>undefined);
                if(id!==requestId)return;
                const cached=fresh??readCachedCityParcelCatalog();
                const localOrder=cached&&sortCachedParcelCatalog(cached,choice);
                const order=localOrder??await fetchParcelOrder(choice,fetch,signal);
                if(!fresh&&localOrder)notice=copy.cached;
                if (id !== requestId) return;
                if (!('plan' in swap)) return;
                wanted = swap.plan(order);
            } catch {
                if (id === requestId) {
                    restoreChoice();
                    announce(copy.failed);
                }
                return;
            } finally {
                if (id === requestId) {
                    request = undefined;
                    synchronizeControls();
                }
            }
        }
        if (!cameraController.canInteractOverview) {
            restoreChoice();
            announce(copy.retry);
            return;
        }
        if (wanted) queue(value);
        else {
            settledSort = value;
            announce(notice);
        }
        synchronizeControls();
    };
    direction?.addEventListener('click', () => {
        if (direction.disabled) return;
        descending = !descending;
        void applyChoice();
    });
    slider?.addEventListener('input', renderChoice);
    slider?.addEventListener('change', () => void applyChoice());
    viewer.addEventListener('loop', ({ realDelta }) => {
        if (pending) {
            pending.seconds += Math.min(realDelta, .15);
            if (!cameraController.canInteractOverview || pending.seconds >= 22) {
                pending = undefined;
                cancel?.();
                if (button) button.textContent = label;
                restoreChoice();
                announce(cameraController.canInteractOverview ? copy.timeout : copy.retry);
            }
        }
        dispatch();
        // A cold GPU shader or a resumed tab must not skip the visible travel phase.
        if (swap.advance(Math.min(realDelta, .15))) finish();
        synchronizeControls();
    });
    restoreChoice();
    synchronizeControls();
    if(slider&&notice&&!startupBusy())announce(notice);
}
