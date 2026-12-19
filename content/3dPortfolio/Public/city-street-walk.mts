import { Box3, MathUtils, Vector3 } from 'three';

export type StreetGround = (x: number, z: number, low: number, high: number) => number | undefined;
export type StreetOccupied = (x: number, y: number, z: number, from?: Vector3) => boolean;
export const streetEyeHeight = 1.65;
const radius = .24;
const walkSpeed = 3.7;
const pitchLimit = Math.PI / 2 - .04;

/** No flight and no fallback plane: a real, reachable floor is required for every step. */
export class CityStreetWalk {
    readonly feet: Vector3;
    pitch = 0;

    private constructor(private readonly area: Box3, private ground: StreetGround,
        feet: Vector3, public yaw: number, private readonly occupied?: StreetOccupied) { this.feet = feet; }

    static start(area: Box3, ground: StreetGround, target: Vector3, yaw: number, occupied?: StreetOccupied): CityStreetWalk | undefined {
        if (area.max.x - area.min.x <= radius * 2 || area.max.z - area.min.z <= radius * 2) return;
        for (const distance of [0, .85, 1.7, 3.4, 6.8, 10.2, 17, 26]) {
            for (let i = 0; i < (distance ? 8 : 1); ++i) {
                const angle = i * Math.PI / 4;
                const x = MathUtils.clamp(target.x + Math.cos(angle) * distance, area.min.x + radius, area.max.x - radius);
                const z = MathUtils.clamp(target.z + Math.sin(angle) * distance, area.min.z + radius, area.max.z - radius);
                // The overview target is at street height, not on a roof or the river bed.
                const height = ground(x, z, target.y - 3, target.y + 2);
                if (height !== undefined && !occupied?.(x,height,z)) return new CityStreetWalk(area, ground, new Vector3(x, height, z), yaw, occupied);
            }
        }
    }

    useGround(ground:StreetGround): void { this.ground=ground; }

    turn(dx: number, dy: number): void {
        this.yaw = MathUtils.euclideanModulo(this.yaw - dx * .0026 + Math.PI, Math.PI * 2) - Math.PI;
        this.pitch = MathUtils.clamp(this.pitch - dy * .0026, -pitchLimit, pitchLimit);
    }

    move(forward: number, right: number, realDelta: number, sprint = false, indoors = false): void {
        const magnitude = Math.hypot(forward, right);
        if (!magnitude || !Number.isFinite(realDelta) || realDelta <= 0) return;
        const speed = indoors ? (sprint ? 4.7 : 2.7) : (sprint ? 6.3 : walkSpeed);
        const distance = speed * Math.min(realDelta, .1) / Math.max(1, magnitude);
        const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
        const dx = (right * cos - forward * sin) * distance;
        const dz = (-right * sin - forward * cos) * distance;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx,dz) / .14));
        for (let i=0; i<steps; i++) {
            const x = this.feet.x, z = this.feet.z;
            if (!this.tryStep(x + dx/steps, z + dz/steps)) {
                // Ease past walls and corners instead of sticking when moving diagonally.
                if (dx) this.tryStep(x + dx/steps,z);
                if (dz) this.tryStep(this.feet.x,z + dz/steps);
            }
        }
    }

    private tryStep(x: number, z: number): boolean {
        x = MathUtils.clamp(x, this.area.min.x + radius, this.area.max.x - radius);
        z = MathUtils.clamp(z, this.area.min.z + radius, this.area.max.z - radius);
        if (x === this.feet.x && z === this.feet.z) return true;
        // Curbs and ramps are traversable; a drop, floor above or the water is not.
        const height = this.ground(x,z,this.feet.y - .35,this.feet.y + .26);
        if (height === undefined || this.occupied?.(x,height,z,this.feet)) return false;
        this.feet.set(x,height,z);
        return true;
    }
}
