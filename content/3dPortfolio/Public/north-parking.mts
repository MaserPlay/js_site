// North court parking integration developed with ChatGPT assistance.
import * as T from 'three';
import type { RoadNetwork } from './road_network.mjs';

type Point = [number, number, number];
type Bay = { id: string; position: Point; forward: Point; width: number; length: number };
type ParkingLayout = { bays: Bay[]; entry: RoadEdge; exit: RoadEdge; turn: RoadEdge };
type Leg = { curve: T.CubicBezierCurve3; reverse: boolean; length: number };
export type ParkingRoute = { bay: Bay; legs: Leg[] };
export type ParkingCar = { route: ParkingRoute; pose: T.Object3D; release: () => boolean };

const EAST = new Set(['parking.north.E3']);
const WEST = 'parking.north.W2';
const TURN = 'edge.avenue.vehicle.turn.north';
const speed = 3.2;
const up = new T.Vector3(0, 1, 0);
const vector = (point: Point) => new T.Vector3().fromArray(point);
const point = (p: unknown): p is Point =>
    Array.isArray(p) && p.length === 3 && p.every(v => typeof v === 'number' && Number.isFinite(v));

export function readNorthParking(data: unknown, network: RoadNetwork): ParkingLayout | undefined {
    if (!data || typeof data !== 'object') return;
    const value = data as { schemaVersion?: unknown; space?: unknown; markers?: unknown };
    if (value.schemaVersion !== 1 || value.space !== 'v13-world' || !Array.isArray(value.markers)) return;
    const markers = value.markers as Array<Partial<Bay> & { role?: string; edgeId?: string }>;
    const entryMarker = markers.find(m => m?.role === 'entry');
    const exitMarker = markers.find(m => m?.role === 'exit');
    const entry = entryMarker?.edgeId ? network.getEdge(entryMarker.edgeId) : undefined;
    const exit = exitMarker?.edgeId ? network.getEdge(exitMarker.edgeId) : undefined;
    const turn = network.getEdge(TURN);
    if (!entry || !exit || !turn || entry.mode !== 'vehicle' || exit.mode !== 'vehicle' ||
        turn.from !== entry.to || turn.to !== exit.from || entry.points.length < 2 || exit.points.length < 2 ||
        !point(entryMarker?.position) || !point(exitMarker?.position) ||
        vector(entryMarker.position).distanceTo(vector(entry.points.at(-1)!)) > 0.1 ||
        vector(exitMarker.position).distanceTo(vector(exit.points[0])) > 0.1) return;
    const bays = markers.filter((m): m is Bay & { role: string } =>
        m?.role === 'bay' && typeof m.id === 'string' && (EAST.has(m.id) || m.id === WEST) &&
        point(m.position) && point(m.forward) &&
        typeof m.width === 'number' && Number.isFinite(m.width) && m.width > 0 &&
        typeof m.length === 'number' && Number.isFinite(m.length) && m.length > 0);
    return { bays: [...new Map(bays.map(b => [b.id, b])).values()], entry, exit, turn };
}

export function chooseNorthBays(layout: ParkingLayout, random = Math.random): readonly Bay[] {
    const east = layout.bays.filter(b => EAST.has(b.id));
    const west = layout.bays.find(b => b.id === WEST);
    return [east[Math.floor(random() * east.length)], west].filter((b): b is Bay => !!b);
}

export function makeParkingRoute(bay: Bay, exit: RoadEdge): ParkingRoute {
    const start = vector(bay.position);
    const [x,y,z] = bay.position;
    const goal = vector(exit.points[0]);
    const goalHeading = vector(exit.points[1]).sub(goal).normalize();
    const beforeGoal = goal.clone().addScaledVector(goalHeading, EAST.has(bay.id) ? -12 : -8.5);
    const legs: Leg[] = [];
    const add = (a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, reverse = false) => {
        const curve = new T.CubicBezierCurve3(a,b,c,d);
        legs.push({ curve, reverse, length: curve.getLength() });
    };
    if (EAST.has(bay.id)) {
        // Back out facing the aisle, then drive forward toward the southbound exit.
        const turn = new T.Vector3(9.1,y,z-4.9);
        add(start,new T.Vector3(x-2.7,y,z),new T.Vector3(9.1,y,z-2.15),turn,true);
        add(turn,new T.Vector3(9.1,y,z+1.6),beforeGoal,goal);
    } else {
        add(start,new T.Vector3(x,y,z+6.25),beforeGoal,goal);
    }
    return { bay, legs };
}

export function placeParkingPose(route: ParkingRoute, legIndex: number, along: number, pose: T.Object3D): void {
    const leg = route.legs[legIndex];
    const u = T.MathUtils.clamp(along / leg.length, 0, 1);
    leg.curve.getPointAt(u, pose.position);
    const direction = leg.curve.getTangentAt(u);
    if (leg.reverse) direction.negate();
    pose.quaternion.setFromRotationMatrix(new T.Matrix4().lookAt(
        pose.position, direction.add(pose.position), up,
    ));
}

export function parkingRouteFits(route: ParkingRoute, localBounds: T.Box3): boolean {
    const { width, length } = route.bay;
    if (localBounds.isEmpty() || Math.max(-localBounds.min.x,localBounds.max.x)*2 + 0.16 > width ||
        Math.max(-localBounds.min.z,localBounds.max.z)*2 + 0.2 > length) return false;
    const pose = new T.Object3D(), corner = new T.Vector3();
    for (const [i,leg] of route.legs.entries()) {
        const samples = Math.ceil(leg.length / 0.06);
        for (let s = 0; s <= samples; s++) {
            placeParkingPose(route, i, leg.length*s/samples, pose);
            for (const x of [localBounds.min.x,localBounds.max.x]) {
                for (const z of [localBounds.min.z,localBounds.max.z]) {
                    corner.set(x,0,z).applyQuaternion(pose.quaternion).add(pose.position);
                    // Authored flat court and entrance from city.glb; outside is raised kerb.
                    if (corner.z < -104.92 || corner.x < -7.12 || corner.x > 17.62 ||
                        (corner.z > -88.58 && Math.abs(corner.x) > 3.12)) return false;
                }
            }
        }
    }
    return true;
}

export class NorthParking {
    private elapsed = 0;
    private active?: { car: ParkingCar; leg: number; travelled: number; pause: number };
    private next = 0;
    private readonly deadlines: number[];

    constructor(
        readonly layout: ParkingLayout,
        readonly cars: readonly ParkingCar[],
        private readonly canReserve: () => boolean,
        random = Math.random,
    ) {
        this.deadlines = cars.map((_, i) => 12 + i*11 + random()*7);
        for (const car of cars) placeParkingPose(car.route, 0, 0, car.pose);
    }

    get reserved(): boolean { return this.active !== undefined; }

    update(delta: number): void {
        if (delta <= 0) return;
        this.elapsed += delta;
        if (!this.active && this.next < this.cars.length &&
            this.elapsed >= this.deadlines[this.next] && this.canReserve()) {
            this.active = { car: this.cars[this.next], leg: 0, travelled: 0, pause: 0 };
        }
        const move = this.active;
        if (!move) return;
        if (move.pause > 0) {
            move.pause -= delta;
            return;
        }
        const leg = move.car.route.legs[move.leg];
        // Ease the direction change instead of snapping from reverse to forward.
        const remaining = leg.length - move.travelled;
        const comesToStop = move.leg + 1 < move.car.route.legs.length;
        const startLimit = 0.45 + move.travelled*1.6;
        const endLimit = comesToStop ? 0.45 + remaining*1.6 : speed;
        move.travelled = Math.min(leg.length, move.travelled + Math.min(speed,startLimit,endLimit)*Math.min(delta,0.12));
        placeParkingPose(move.car.route, move.leg, move.travelled, move.car.pose);
        if (move.travelled < leg.length) return;
        if (move.leg + 1 < move.car.route.legs.length) {
            move.leg++;
            move.travelled = 0;
            move.pause = 0.55;
        } else if (move.car.release()) {
            this.next++;
            this.active = undefined;
        } else {
            // Creating the real actor also initializes its transform; retain the exact endpoint on refusal.
            placeParkingPose(move.car.route, move.leg, move.travelled, move.car.pose);
        }
    }
}
