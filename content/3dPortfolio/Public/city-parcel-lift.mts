import * as T from 'three';
import type { ProjectBuilding } from './buildings.mjs';
import type { StreetCrowd } from './street-crowd.mjs';
import type { ParcelLanding, StreetAgent, StreetPose } from './sidewalk-traffic.mjs';
import { createParcelDepthShading, installCityLiftFog } from './project-parcel-surface.mjs';

export type CityLiftHatch = {
    x: number; z: number; y: number; halfX: number; halfZ: number;
};
type Lot = {
    home: BuildingPlacementData; hatch: CityLiftHatch;
};
type Moving = { project: ProjectBuilding; from: Lot; to: Lot; result: BuildingPlacementData; drop: number };
type Rider = { moving: Moving; origin: StreetPose; landing: ParcelLanding; onDeck: boolean };

const tooClose = (a: StreetPose, b: StreetPose, radius: number) =>
    Math.abs(a.y - b.y) < .75 && Math.hypot(a.x - b.x, a.z - b.z) < radius;

const fall = 1.15;
const dark = .48;
const rise = 1.2;
const end = fall + dark + rise;
const ease = (x: number) => x * x * (3 - 2 * x);

/** Walk away from the city entrance along the avenue, left to right within each row. */
export function compareCityLots(a: CityLiftHatch, b: CityLiftHatch): number {
    return Math.round(b.z) - Math.round(a.z) || a.x - b.x;
}

export function assignCityProjects<T>(order: readonly string[], projects: readonly T[], key: (p: T) => string): T[] {
    const byId = new Map(projects.map(project => [key(project).toLowerCase(), project]));
    const assigned = order.flatMap(id => {
        const project = byId.get(id.toLowerCase());
        if (project === undefined) return [];
        byId.delete(id.toLowerCase());
        return [project];
    });
    if (byId.size) throw new Error('Some city projects are missing from the catalog');
    return assigned;
}

const inside = (h: CityLiftHatch, p: {x: number; y: number; z: number}, margin = 0) =>
    Math.abs(h.x - p.x) < h.halfX + margin && Math.abs(h.z - p.z) < h.halfZ + margin &&
    p.y > h.y - 1 && p.y < h.y + 2.8;

export class CityParcelLift {
    readonly projects: readonly ProjectBuilding[];
    private readonly lotOf = new Map<ProjectBuilding, Lot>();
    private readonly authoredBounds = new Map<ProjectBuilding, T.Box3>();
    private readonly grounds: readonly Lot[];
    private moving: Moving[] = [];
    private elapsed: number | undefined;
    private arrived = false;
    private ready = false;
    private readonly riders = new Map<StreetAgent, Rider>();
    private depth = 0;
    private crowd?: StreetCrowd;
    private open?: (hatches: readonly CityLiftHatch[]) => void;
    private readonly shade: (root: T.Object3D) => void;
    private readonly startupWaiting=new Set<ProjectBuilding>();
    private readonly rising=new Map<ProjectBuilding,{hatch:CityLiftHatch;drop:number;elapsed:number;resolve:()=>void}>();

    static create(projects: readonly ProjectBuilding[], placements: readonly BuildingPlacementData[], city: T.Object3D): CityParcelLift | undefined {
        const source = projects.filter(project => project.technical_name);
        const guards: CityLiftHatch[] = [];
        city.updateWorldMatrix(true, true);
        city.traverse(object => {
            if (!/^Lift_guard/i.test(object.name)) return;
            const box = new T.Box3().setFromObject(object);
            if (box.isEmpty()) return;
            const center = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
            // Use the inside edge of the exported guard, not the pivot of an individual model.
            guards.push({ x: center.x, z: center.z, y: box.max.y + .08,
                halfX: size.x / 2 - .09, halfZ: size.z / 2 - .09 });
        });
        if (source.length < 2 || guards.length !== source.length) return;
        const entries: [ProjectBuilding, Lot][] = [];
        for (const project of source) {
            const home = placements.find(p => p.modelId === project.modelId);
            if (!home || project.boudingBox.isEmpty()) return;
            const closest = guards.reduce((a,b) => distance(a) < distance(b) ? a : b);
            function distance(h: CityLiftHatch) {
                return Math.hypot(h.x - home!.position[0], h.z - home!.position[2]);
            }
            if (distance(closest) > 7 || entries.some(([, lot]) => lot.hatch === closest)) return;
            entries.push([project, { home, hatch: closest }]);
        }
        return new CityParcelLift(entries);
    }

    private constructor(entries: [ProjectBuilding, Lot][]) {
        this.projects = entries.map(([p]) => p);
        this.grounds = entries.map(([, lot]) => lot).sort((a,b) => compareCityLots(a.hatch, b.hatch));
        this.shade = createParcelDepthShading(this.grounds.map(({hatch:h}) => ({
            minX:h.x-h.halfX, maxX:h.x+h.halfX, minZ:h.z-h.halfZ, maxZ:h.z+h.halfZ,
            rimY:h.y, liningBottom:h.y-3.6,
        })));
        for (const [p, lot] of entries) {
            this.lotOf.set(p, lot);
            this.authoredBounds.set(p, p.boudingBox.clone());
        }
    }

    connect(crowd: StreetCrowd, city: T.Object3D): void {
        this.crowd = crowd;
        this.open = installCityLiftFog(city, this.grounds.map(lot => lot.hatch));
    }

    get active(): boolean { return this.elapsed !== undefined; }
    get startupActive():boolean {return this.startupWaiting.size>0||this.rising.size>0;}
    waitForStartup(project:ProjectBuilding):void {
        const hatch=this.lotOf.get(project)?.hatch;
        if(!hatch)return;
        this.startupWaiting.add(project);
        this.updateStartupGate();
        this.updateStartupApertures();
    }
    private startupHatchOccupied(hatch:CityLiftHatch):boolean {
        const traffic=this.crowd?.traffic;
        return traffic?.agents.some(agent=>inside(hatch,traffic.renderPose(agent),agent.radius))??false;
    }
    /** Use the sorting lift's own aperture uniforms and world-depth fog, not a second surface. */
    private updateStartupApertures():void {
        if(this.active)return;
        const open=[...new Set([...this.startupWaiting,...this.rising.keys()])].flatMap(project=>{
            const hatch=this.lotOf.get(project)?.hatch;
            return hatch && (this.rising.has(project)||!this.startupHatchOccupied(hatch)) ? [hatch] : [];
        });
        this.open?.(open);
    }
    private updateStartupGate():void {
        const traffic=this.crowd?.traffic;
        if(!traffic)return;
        const hatches=[...new Set([...this.startupWaiting,...this.rising.keys()])].flatMap(p=>this.lotOf.get(p)?.hatch??[]);
        if(!hatches.length){traffic.setParcelGate();return;}
        const covered=(pose:{x:number;y:number;z:number},margin:number)=>hatches.some(h=>inside(h,pose,margin));
        traffic.setParcelGate((agent,here,next)=>covered(next,agent.radius)&&
            (!traffic.agents.includes(agent)||!covered(here,agent.radius*.5)));
    }
    finishStartup(project:ProjectBuilding):void {this.startupWaiting.delete(project);this.updateStartupGate();this.updateStartupApertures();}
    prepareStartupVisual(root:T.Object3D):void {this.shade(root);}
    /** Keep the original black depth-fog aperture open through the entire rise. */
    async emergeStartup(project:ProjectBuilding):Promise<void> {
        const hatch=this.lotOf.get(project)?.hatch;
        if(!hatch||!this.open){this.finishStartup(project);return;}
        this.startupWaiting.add(project);this.updateStartupGate();this.updateStartupApertures();
        const drop=Math.max(5,project.boudingBox.max.y-hatch.y+4.2);
        project.setEmergenceOffset(-drop,hatch.y);
        const occupied=()=>this.startupHatchOccupied(hatch);
        // Do not open beneath a walker already on the platform. Ordinary spawning
        // cannot enter a waiting lot, and this bounded wait handles pre-existing riders.
        for(let i=0;i<30&&occupied();i++)await new Promise<void>(resolve=>setTimeout(resolve,100));
        if(occupied()){project.setEmergenceOffset(0);this.finishStartup(project);return;}
        return new Promise(resolve=>{
            this.rising.set(project,{hatch,drop,elapsed:0,resolve});
            this.updateStartupGate();
            this.updateStartupApertures();
        });
    }
    advanceStartup(realDelta:number):void {
        if(!this.startupActive)return;
        // Never skip the visual lift even when a shader compiles or the tab resumes.
        const dt=Math.min(.15,Math.max(0,Number.isFinite(realDelta)?realDelta:0));
        for(const [project,state] of this.rising){
            state.elapsed+=dt;
            const progress=Math.min(1,state.elapsed/1.35);
            project.setEmergenceOffset(progress===1?0:-state.drop*(1-ease(progress)));
            if(progress===1){this.rising.delete(project);this.finishStartup(project);state.resolve();}
        }
        this.updateStartupApertures();
    }


    /** Frozen pedestrians can otherwise hold the parcel gate indefinitely. */
    get needsTrafficClearance(): boolean {
        return (this.ready || this.active) && !!this.crowd?.traffic.agents.length;
    }

    plan(order: readonly string[]): boolean {
        const ordered = assignCityProjects(order, this.projects, p => p.technical_name!);
        this.moving = ordered.flatMap((project, i) => {
            const from = this.lotOf.get(project)!, to = this.grounds[i]!;
            if (from === to) return [];
            const original = this.grounds.find(lot => lot.home.modelId === project.modelId)!.home;
            const originalBounds = this.authoredBounds.get(project)!;
            const destination = this.fit(original, originalBounds, to);
            const roof = Math.max(project.boudingBox.max.y, destination.roof);
            return [{ project, from, to, result: destination.placement,
                drop: Math.max(5, roof - Math.min(from.hatch.y, to.hatch.y) + 4.2) }];
        });
        return this.moving.length > 0;
    }

    /** Initial placement never opens shafts or waits for pedestrians. */
    placeInitial(order: readonly string[] | undefined): boolean {
        if (!order || this.active || this.crowd) return false;
        try {
            this.plan(order);
        } catch {
            // An incomplete catalog leaves the authored city intact.
            return false;
        }
        for (const {project, to, result} of this.moving) {
            project.showProjectAt(result);
            this.lotOf.set(project, to);
        }
        this.moving = [];
        return true;
    }

    private fit(original: BuildingPlacementData, originalBounds: T.Box3, to: Lot) {
        const { home, hatch } = to;
        const rotation = new T.Quaternion().fromArray(home.quaternion);
        const authored = new T.Quaternion().fromArray(original.quaternion);
        const relative = originalBounds.clone().translate(new T.Vector3().fromArray(original.position).negate())
            .applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(rotation.multiply(authored.invert())));
        const center = relative.getCenter(new T.Vector3()), size = relative.getSize(new T.Vector3());
        const authoredLot = this.grounds.find(lot => lot.home === original)!;
        const atHome = authoredLot === to;
        const scale = atHome ? 1 : Math.min(1, (hatch.halfX - .18) * 2 / size.x, (hatch.halfZ - .18) * 2 / size.z);
        const position: BuildingPlacementData['position'] = atHome ? original.position : [
            hatch.x - center.x * scale, home.position[1], hatch.z - center.z * scale,
        ];
        const placement: BuildingPlacementData = {
            ...home, modelId: original.modelId, position,
            scale: [original.scale[0]*scale, original.scale[1]*scale, original.scale[2]*scale],
        };
        return { placement, roof: position[1] + relative.max.y*scale };
    }

    prepare(): boolean {
        const traffic = this.crowd?.traffic;
        if (!traffic || !this.moving.length) return false;
        const hatches = this.moving.map(({from}) => from.hatch);
        const covered = (p: {x:number;y:number;z:number}, margin = 0) => hatches.some(h => inside(h,p,margin));
        if (!this.ready) {
            traffic.setParcelGate((agent, here, next) => {
                if (this.riders.has(agent)) return true;
                const present = traffic.agents.includes(agent);
                if (this.active) {
                    for (const [rider, {landing}] of this.riders) {
                        const clearance = agent.radius + rider.radius + .24;
                        if (tooClose(next, landing.pose, clearance) && (!present ||
                            !tooClose(here, landing.pose, clearance) ||
                            Math.hypot(next.x-landing.pose.x,next.z-landing.pose.z) <
                            Math.hypot(here.x-landing.pose.x,here.z-landing.pose.z) - .001)) return true;
                    }
                }
                return covered(next, agent.radius) && (!present ||
                    (this.active ? covered(next) || !covered(here, agent.radius) : !covered(here, agent.radius * .5)));
            });
            this.ready = true;
        }
        const people = traffic.agents.map(agent => ({ agent, here: traffic.renderPose(agent) }));
        const onBoard = people.flatMap(({agent, here}) => {
            const moving = this.moving.find(({from}) => inside(from.hatch, here));
            return moving ? [{agent, here, moving}] : [];
        });
        const boarding = new Set(onBoard.map(({agent}) => agent));
        const plans = new Map<StreetAgent, Rider>();
        for (const {agent, here, moving} of onBoard) {
            if (!traffic.canBoardParcel(agent)) return false;
            const {result, to, project} = moving;
            const local = project.exteriorRoot.worldToLocal(new T.Vector3(here.x, here.y, here.z));
            const destination = local.multiply(new T.Vector3().fromArray(result.scale))
                .applyQuaternion(new T.Quaternion().fromArray(result.quaternion)).add(new T.Vector3().fromArray(result.position));
            const busy = (pose: StreetPose) => people.some(other => !boarding.has(other.agent) &&
                tooClose(other.here, pose, agent.radius + other.agent.radius + .24)) ||
                [...plans].some(([other, {landing}]) => tooClose(landing.pose, pose, agent.radius + other.radius + .24));
            const hatch = to.hatch;
            const onPlatform = (pose: StreetPose) => inside(hatch, pose, -agent.radius - .06);
            const deck = traffic.planCityParcelLanding(agent, destination.toArray(), onPlatform, busy, 10, true);
            // Some buildings have a surveyed approach but no verified path on the moving slab.
            // Transfer to the nearby pavement while hidden; never rise through a fixed sidewalk.
            const landing = deck ?? traffic.planCityParcelLanding(agent, destination.toArray(),
                pose => !covered(pose, agent.radius) && inside(hatch, pose, 3), busy, 14, false)
                ?? traffic.planCityParcelLanding(agent, destination.toArray(),
                    pose => !covered(pose, agent.radius) && inside(hatch, pose, 9), busy, 22, false);
            if (!landing) return false;
            plans.set(agent, {moving, origin: here, landing, onDeck: !!deck});
        }
        this.riders.clear();
        for (const [agent, rider] of plans) this.riders.set(agent, rider);
        return true;
    }

    cancel(): void {
        if (this.active) return;
        if (this.ready) this.crowd?.traffic.setParcelGate();
        this.riders.clear();
        this.ready = false;
    }

    start(animate: boolean): boolean {
        if (this.active || !this.moving.length) return false;
        this.elapsed = 0;
        this.arrived = false;
        this.depth = 0;
        if (this.riders.size) {
            this.crowd?.traffic.setParcelRiders(new Set(this.riders.keys()));
            this.crowd?.setParcelOffsets(agent => {
                const rider = this.riders.get(agent);
                if (!rider) return;
                const {origin, landing, moving, onDeck} = rider;
                const point = this.arrived ? landing.pose : origin;
                return {x:point.x-origin.x, y:point.y-origin.y-moving.drop*this.depth, z:point.z-origin.z,
                    yaw:point.yaw, hidden: this.arrived && !onDeck};
            });
        }
        this.open?.(this.moving.map(({from}) => from.hatch));
        for (const {project} of this.moving) {
            this.shade(project.exteriorRoot);
            this.currentHeights.set(project, project.exteriorRoot.position.y);
            project.setParcelInMotion(true);
        }
        if (!animate) this.advance(end);
        return true;
    }

    advance(dt: number): boolean {
        if (this.elapsed === undefined) return false;
        const t = this.elapsed = Math.min(end, this.elapsed + (Number.isFinite(dt) ? Math.max(0,dt) : 0));
        if (t >= fall && !this.arrived) {
            // Change x/z and orientation only after the entire building is beneath the fog.
            for (const {project, result, drop} of this.moving) project.showProjectAt(result, -drop);
            this.arrived = true;
        }
        const depth = this.depth = t < fall ? ease(t/fall) : t < fall+dark ? 1 : ease((end-t)/rise);
        for (const {project, result, drop, from, to} of this.moving) {
            const pos = this.arrived ? result.position : project.exteriorRoot.position.toArray();
            const surface = this.arrived ? result.position[1] :
                this.currentHeights.get(project)!;
            project.setParcelMotionPosition(pos[0], surface - drop * depth, pos[2], (this.arrived?to:from).hatch.y);
        }
        if (t < end) return false;
        for (const {project, to} of this.moving) {
            this.lotOf.set(project, to);
            project.setParcelInMotion(false);
        }
        const traffic = this.crowd?.traffic;
        if (traffic && this.riders.size) {
            for (const [agent, {landing}] of this.riders) {
                if (traffic.agents.includes(agent)) traffic.applyParcelArrival(agent, landing.arrival, landing.pose.yaw);
            }
            traffic.setParcelRiders();
            this.crowd?.setParcelOffsets();
        }
        this.elapsed = undefined;
        this.currentHeights.clear();
        this.moving = [];
        this.open?.([]);
        this.cancel();
        return true;
    }

    private readonly currentHeights = new Map<ProjectBuilding, number>();
}
