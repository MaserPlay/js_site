// Continuous v13 navigation reaches, developed with ChatGPT assistance.
import { Vector3 } from 'three';

type Reach = {
    centerX: number;
    north: number;
    south: number;
    radius: number;
    speed: number;
    meander: number;
    meanderCenter: number;
    centerSlope: number;
};

const reaches: Record<string, Reach> = {
    // Authored decks at z=0 and z=-55 sit above 3.24 m on the launch lanes.
    // The launch has <=2.76 m dynamic air draft; the 5.82 m yacht stays south.
    'Катер': { centerX: -72.3, north: 39, south: -72, radius: 5.3, speed: 2.6, meander: 1.35, meanderCenter: -35, centerSlope: 0 },
    'Моторная яхта': { centerX: -74.2, north: -104, south: -196, radius: 5.75, speed: 1.8, meander: 0.7, meanderCenter: -150, centerSlope: -0.04 },
};

export const riverBoatNavigationZ = [
    Math.min(...Object.values(reaches).map(reach => reach.south - reach.radius)) - 12,
    Math.max(...Object.values(reaches).map(reach => reach.north + reach.radius)) + 12,
] as const;

export function authoredBoatReach(name: string): Reach | undefined {
    const m = /^River[ _]v23[ _]•[ _](Катер|Моторная[ _]яхта)$/u.exec(name);
    return m ? reaches[m[1].replaceAll('_', ' ')] : undefined;
}

/** A continuous two-lane loop with gentle downstream bends and round turnarounds. */
export function riverBoatRoute(reach: Reach, startZ: number) {
    const { centerX, north, south, radius, speed, meander, meanderCenter, centerSlope } = reach;
    const straight = north - south;
    const bend = Math.PI * radius;
    const nominalLength = (straight + bend) * 2;
    const start = Math.max(0, Math.min(straight, north - startZ));

    function sampleCurve(s: number, position: Vector3, forward: Vector3): void {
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
        const phase = (position.z - meanderCenter) * 0.057;
        position.x += centerSlope * (position.z - meanderCenter) + meander * Math.sin(phase);
        forward.x += (centerSlope + meander * 0.057 * Math.cos(phase)) * forward.z;
        forward.normalize();
    }

    // An arc-length lookup keeps speed steady through bends without per-frame integration.
    const sections = Math.ceil(nominalLength / 0.35);
    const table = new Float64Array(sections + 1);
    const step = nominalLength / sections;
    const previous = new Vector3(), current = new Vector3(), tangent = new Vector3();
    sampleCurve(0, previous, tangent);
    for (let row = 1; row <= sections; row++) {
        sampleCurve(row * step, current, tangent);
        table[row] = table[row - 1] + current.distanceTo(previous);
        previous.copy(current);
    }
    const length = table[sections];
    const startRow = Math.min(sections - 1, Math.floor(start / step));
    const startDistance = table[startRow] + (table[startRow + 1] - table[startRow]) * (start / step - startRow);
    return {
        period: length / speed,
        sample(seconds: number, position: Vector3, forward: Vector3): void {
            let distance = (startDistance + seconds * speed) % length;
            if (distance < 0) distance += length;
            let low = 0, high = sections;
            while (high - low > 1) {
                const mid = (low + high) >>> 1;
                if (table[mid] > distance) high = mid; else low = mid;
            }
            const fraction = (distance - table[low]) / (table[high] - table[low]);
            sampleCurve((low + fraction) * step, position, forward);
        },
    };
}
