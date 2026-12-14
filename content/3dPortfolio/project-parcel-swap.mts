// Opt-in proof for two compatible parcels. Project identity is never tied to a lot.
import type { ProjectBuilding } from './buildings.mjs';
import type { Viewer } from './index.mjs';

const dropSeconds = 1.15;
const coveredSeconds = 0.18;
const liftSeconds = dropSeconds * 2 + coveredSeconds;
const switchAt = dropSeconds + coveredSeconds / 2;
const ease = (x: number) => x * x * (3 - 2 * x);

export function parcelLiftPose(seconds: number): { depth: number; swapped: boolean; done: boolean } {
    if (seconds >= liftSeconds) return { depth: 0, swapped: true, done: true };
    const t = Math.max(0, seconds);
    const depth = t < dropSeconds ? ease(t / dropSeconds)
        : t > dropSeconds + coveredSeconds ? ease((liftSeconds - t) / dropSeconds) : 1;
    return { depth, swapped: t >= switchAt, done: false };
}

type Pair<T> = readonly [T, T];
const opposite = (index: number) => index === 0 ? 1 : 0;

export class ProjectParcelSwap {
    private elapsed: number | undefined;
    private reversed = false;
    private exchanged = false;
    private drop = 0;

    static create(search: string, projects: readonly ProjectBuilding[],
                  placements: readonly BuildingPlacementData[]): ProjectParcelSwap | undefined {
        const params = new URLSearchParams(search);
        if (params.get('debug') !== '1' || params.get('project-swap') !== '1') return;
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

    private constructor(readonly projects: Pair<ProjectBuilding>, private readonly lots: Pair<BuildingPlacementData>) {}

    get active(): boolean { return this.elapsed !== undefined; }

    start(animate: boolean): boolean {
        if (this.active) return false;
        this.elapsed = 0;
        this.exchanged = false;
        // The entire shell must clear the lower deck before switching x/z.
        this.drop = Math.max(...this.projects.map(p => p.boudingBox.max.y)) -
            Math.min(...this.lots.map(slot => slot.position[1])) + 2;
        for (const project of this.projects) project.setParcelInMotion(true);
        if (!animate) this.advance(liftSeconds);
        return true;
    }

    advance(realSeconds: number): boolean {
        if (this.elapsed === undefined) return false;
        this.elapsed += Number.isFinite(realSeconds) ? Math.max(0, realSeconds) : 0;
        const pose = parcelLiftPose(this.elapsed);
        if (pose.swapped && !this.exchanged) {
            // Both transforms change below grade, never mid-rise.
            for (const i of [0, 1] as const) {
                this.projects[i].showProjectAt(this.lots[this.reversed ? i : opposite(i)], -this.drop);
            }
            this.exchanged = true;
        }
        for (const project of this.projects) project.setParcelLiftOffset(-this.drop * pose.depth);
        if (!pose.done) return false;
        for (const project of this.projects) project.setParcelInMotion(false);
        this.reversed = !this.reversed;
        this.elapsed = undefined;
        return true;
    }
}

export function installProjectParcelSwap(viewer: Viewer, swap: ProjectParcelSwap,
                                         onSettled: () => void): void {
    const button = document.querySelector<HTMLButtonElement>('#city-project-swap');
    if (!button) return;
    const { cameraController } = viewer.getContext();
    button.hidden = false;
    button.addEventListener('click', () => {
        if (!cameraController.isOverview || swap.active) return;
        const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (swap.start(animate) && !swap.active) onSettled();
        button.disabled = swap.active;
    });
    viewer.addEventListener('loop', ({ realDelta }) => {
        if (swap.advance(realDelta)) onSettled();
        const blocked = swap.active || !cameraController.isOverview;
        if (button.disabled !== blocked) button.disabled = blocked;
    });
}
