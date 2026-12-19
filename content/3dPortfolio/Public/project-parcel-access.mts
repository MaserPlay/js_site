import * as T from 'three';
import type { ProjectParcelSwap } from './project-parcel-swap.mjs';
import { createParcelDepthShading, installBakedDividerOpening, installParcelPromenadeOpenings } from './project-parcel-surface.mjs';
import type { ParcelArrival, StreetAgent, StreetPose } from './sidewalk-traffic.mjs';
import type { StreetCrowd } from './street-crowd.mjs';

export const withinParcel = (at: StreetPose, box: T.Box3, margin = 0): boolean =>
    at.x > box.min.x - margin && at.x < box.max.x + margin &&
    at.z > box.min.z - margin && at.z < box.max.z + margin;

type Rider = { project: 0 | 1; from: T.Vector3; arrival: ParcelArrival; offset: T.Vector3 };

export class ParcelSwapAccess {
    private readonly riders = new Map<StreetAgent, Rider>();
    private readonly shafts = new T.Group();
    private readonly boxes: readonly T.Box3[];
    private readonly shadeDepth: ReturnType<typeof createParcelDepthShading>;
    private readonly setPromenadeOpen: (open: boolean) => void;

    constructor(private readonly swap: ProjectParcelSwap, private readonly crowd: StreetCrowd, scene: T.Scene) {
        this.shadeDepth = createParcelDepthShading(swap.shafts);
        for (const project of swap.projects) this.shadeDepth(project.exteriorRoot);
        this.boxes = swap.projects.map(project => project.boudingBox.clone());
        this.setPromenadeOpen = installParcelPromenadeOpenings(scene, swap.shafts);
        this.shafts.name = 'City parcel lift shafts';
        const steel = new T.MeshBasicMaterial({ color: 0x20232b, fog: false, toneMapped: false });
        const edge = new T.MeshBasicMaterial({ color: 0xb28a4c, fog: false });
        const gates: {mesh: T.Mesh; atRest: number}[] = [];
        swap.shafts.forEach(({minX,maxX,minZ,maxZ,rimY,liningBottom}, index) => {
            const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
            const width = maxX - minX, length = maxZ - minZ;
            const depth = rimY - liningBottom;
            const opposite = swap.shafts[1 - index]!;
            const towardsOther = Math.sign((opposite.minZ + opposite.maxZ) / 2 - z);
            const add = (w: number, h: number, d: number, X: number, Y: number, Z: number,
                mat: T.Material, movable = false) => {
                const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
                mesh.position.set(X,Y,Z);
                if (movable) {
                    mesh.name = 'City parcel divider gate';
                    gates.push({mesh, atRest: Y});
                }
                this.shafts.add(mesh);
            };
            for (const sign of [-1, 1]) {
                // Thin vertical linings; the rectangle has no lid or ground plane.
                const X = x + sign * (width / 2 + .02);
                const Z = z + sign * (length / 2 + .02);
                add(.03, depth, length, X, rimY - depth / 2, z, steel);
                const movable = sign === towardsOther;
                add(width, depth, .03, x, rimY - depth / 2, Z, steel, movable);
                add(.034, .065, length, X, rimY - .08, z, edge);
                add(width, .065, .034, x, rimY - .08, Z, edge, movable);
            }
        });
        // A dark visual backing below/outside both swept volumes; nothing crosses the passage.
        const tunnelMaterial = new T.MeshBasicMaterial({ color: 0x020304, fog: false, toneMapped: false, side: T.BackSide });
        const minX = Math.min(...swap.shafts.map(s => s.minX)) - .3;
        const maxX = Math.max(...swap.shafts.map(s => s.maxX)) + .3;
        const minZ = Math.min(...swap.shafts.map(s => s.minZ)) - .3;
        const maxZ = Math.max(...swap.shafts.map(s => s.maxZ)) + .3;
        const top = Math.max(...swap.shafts.map(s => s.liningBottom)) + .85;
        const bottom = swap.tunnelFloorY;
        const geometry = new T.BoxGeometry(maxX - minX, top - bottom, maxZ - minZ);
        // Keep only the interior side walls and floor, with no roof across the lift path.
        geometry.clearGroups();
        geometry.addGroup(0, 12, 0); // ±X
        geometry.addGroup(18, 18, 0); // -Y, ±Z; omit +Y
        const backing = new T.Mesh(geometry, [tunnelMaterial]);
        backing.name = 'City parcel tunnel backing';
        backing.position.set((minX + maxX) / 2, (top + bottom) / 2, (minZ + maxZ) / 2);
        this.shafts.add(backing);
        this.shadeDepth(this.shafts);
        this.shafts.visible = false;
        const setBakedGateOffset = installBakedDividerOpening(scene, swap.shafts);
        swap.setGateMotion(offset => {
            setBakedGateOffset(offset);
            for (const {mesh, atRest} of gates) mesh.position.y = atRest + offset;
        });
        scene.add(this.shafts);
    }

    prepare(): boolean {
        const { traffic } = this.crowd;
        this.riders.clear();
        // Keep the original route available until every occupant has a checked connection at arrival.
        for (const agent of traffic.agents) {
            const here = traffic.renderPose(agent);
            for (const i of [0,1] as const) {
                const bounds = this.swap.projects[i].boudingBox;
                if (!withinParcel(here, bounds)) continue;
                if (agent.kind !== 'walk' || !withinParcel(here, bounds, -.18)) return false;
                const {origin, destination, target} = this.swap.receivePositions(i);
                const suffix = /:target\.\d+\.(goal|rear):/.exec(agent.edgeId)?.[1];
                if (!suffix) return false;
                const to = [here.x + destination[0] - origin[0], here.y + destination[1] - origin[1],
                    here.z + destination[2] - origin[2]] as const;
                const arrival = traffic.planParcelArrival(agent, to, 'target.' + target + '.' + suffix);
                if (!arrival) return false;
                this.riders.set(agent, { project: i, from: new T.Vector3().fromArray(origin), arrival, offset: new T.Vector3() });
            }
        }
        traffic.setParcelGate((agent, here, next) => this.riders.has(agent) ||
            this.boxes.some(box => withinParcel(next, box, .14) || withinParcel(here, box)));
        this.crowd.setParcelOffsets(agent => {
            const ride = this.riders.get(agent);
            return ride?.offset.subVectors(this.swap.projects[ride.project].exteriorRoot.position, ride.from);
        });
        for (const project of this.swap.projects) this.shadeDepth(project.exteriorRoot);
        this.setPromenadeOpen(true);
        this.shafts.visible = true;
        return true;
    }

    finish(): void {
        for (const [agent, ride] of this.riders) this.crowd.traffic.applyParcelArrival(agent, ride.arrival);
        this.crowd.traffic.setParcelGate();
        this.crowd.setParcelOffsets();
        this.riders.clear();
        this.setPromenadeOpen(false);
        this.shafts.visible = false;
    }
}
