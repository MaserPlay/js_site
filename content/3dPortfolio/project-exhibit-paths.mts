// ChatGPT-assisted directed exhibit approaches from the audited Astra visitor grids.
// Every sequence starts at the active floor's saved camera pose and can be reversed.
type EyePoint = [number, number, number];
export interface ProjectExhibitPath {
    readonly floor: 1 | 2;
    readonly points: readonly EyePoint[];
    readonly lookAt: EyePoint;
}
export const projectExhibitMaxFov = 100;

const quickEntry: EyePoint = [4.1268094719271176e-7, 1.5, -1.8000015020370483];
const quickUpper: EyePoint = [.3,5.07,-4.62];
const fenesUpper: EyePoint = [0,5.4,-10.56];
const quickTabletApproach: readonly EyePoint[] = [quickEntry,[0,1.5,-5]];
const quickLeftApproach: readonly EyePoint[] = [quickEntry,[0,1.5,-2.4],[-3.65,1.5,-2.4]];
const quickVox: Readonly<Record<string, ProjectExhibitPath>> = {
    'screenshot.01': {
        floor: 1,
        // Move around the right end of the monitor island rather than zoom through it.
        points: [quickEntry,[0,1.5,-3.15],[2.65,1.5,-4.86],[2.65,1.5,-7.42],[2.32,1.5,-7.78],[-.3,1.5,-7.38]],
        lookAt: [-.3,2,-9.654],
    },
    'screenshot.02': {floor:1,points:quickLeftApproach,lookAt:[-5.645,1.96,-2.35]},
    'screenshot.03': {floor:1,points:[...quickLeftApproach,[-3.65,1.5,-4.45]],lookAt:[-5.645,1.96,-4.45]},
    'screenshot.04': {floor:1,points:quickTabletApproach,lookAt:[-1.3,1.35,-6.284]},
    'screenshot.05': {floor:1,points:quickTabletApproach,lookAt:[-.2,1.35,-6.284]},
    'screenshot.06': {floor:1,points:quickTabletApproach,lookAt:[.9,1.35,-6.284]},
    'comments.01': {floor:2,points:[quickUpper,[-3.48,5.07,-4.62]],lookAt:[-4.55,5.65,-6.3785]},
    'comments.02': {floor:2,points:[quickUpper,[.3,5.07,-4.95]],lookAt:[.3,5.65,-6.3785]},
    'comments.03': {
        floor:2,
        // The near panel faces +Z. Approach the front; the upstairs arrival is behind it.
        points:[quickUpper,[-3.38,5.07,-4.62],[-3.38,5.07,-1.18]],
        lookAt:[-4.55,5.65,-2.5785],
    },
};
const fenesyyySupport: Readonly<Record<string, ProjectExhibitPath>> = {
    'comments.01': {floor:2,points:[fenesUpper,[-3.4,5.4,-9.45]],lookAt:[-4.7,5.9,-12.612]},
    'comments.02': {floor:2,points:[fenesUpper,[0,5.4,-10.8]],lookAt:[0,5.9,-12.612]},
    'comments.03': {
        floor:2,
        // The rail and furniture rule out a straight walk parallel to the back wall.
        points:[fenesUpper,[2.7,5.4,-8.5],[4.6,5.4,-8.5],[4.8,5.4,-8.8],[4.8,5.4,-9.6],[4.7,5.4,-9.6]],
        lookAt:[4.7,5.9,-12.612],
    },
};
export function projectExhibitPath(buildingId: string, slotId: string): ProjectExhibitPath | undefined {
    const suffix = /^point\.avenue\.(04|06)\.(screenshot|comments)\.(\d{2})$/.exec(slotId);
    if (!suffix || buildingId !== 'building.avenue.'+suffix[1]) return;
    return (suffix[1]==='06' ? quickVox : fenesyyySupport)[suffix[2]+'.'+suffix[3]];
}

