// Continuous v13 navigation reaches, developed with ChatGPT assistance.
import { Vector3 } from 'three';

type Reach = {
    centerX: number;
    north: number;
    south: number;
    radius: number;
    speed: number;
};

const reaches: Record<string, Reach> = {
    // The spans at z=0 and z=-55 are outside the swept hulls (including the turns).
    'Катер': { centerX: -70.8, north: -19, south: -35, radius: 5, speed: 2.6 },
    'Моторная яхта': { centerX: -74.8, north: -86, south: -145, radius: 5.5, speed: 1.8 },
};

export function authoredBoatReach(name: string): Reach | undefined {
    const m = /^River[ _]v23[ _]•[ _](Катер|Моторная[ _]яхта)$/u.exec(name);
    return m ? reaches[m[1].replaceAll('_', ' ')] : undefined;
}

/** A closed capsule: two parallel straights, joined by tangent half circles. */
export function riverBoatRoute(reach: Reach, startZ: number) {
    const { centerX, north, south, radius, speed } = reach;
    const straight = north - south;
    const bend = Math.PI * radius;
    const length = (straight + bend) * 2;
    const start = Math.max(0, Math.min(straight, north - startZ));
    return {
        period: length / speed,
        sample(seconds: number, position: Vector3, forward: Vector3): void {
            let s = (start + seconds * speed) % length;
            if (s < 0) s += length;
            if (s < straight) {
                position.set(centerX - radius, 0, north - s);
                forward.set(0, 0, -1);
            } else if ((s -= straight) < bend) {
                const a = s / radius;
                position.set(centerX - radius * Math.cos(a), 0, south - radius * Math.sin(a));
                forward.set(Math.sin(a), 0, -Math.cos(a));
            } else if ((s -= bend) < straight) {
                position.set(centerX + radius, 0, south + s);
                forward.set(0, 0, 1);
            } else {
                const a = (s - straight) / radius;
                position.set(centerX + radius * Math.cos(a), 0, north + radius * Math.sin(a));
                forward.set(-Math.sin(a), 0, Math.cos(a));
            }
        },
    };
}
