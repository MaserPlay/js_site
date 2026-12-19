import { BoxGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial } from 'three';
import type { Object3D } from 'three';

type Box = readonly [x:number, y:number, z:number, width:number, height:number, depth:number];
type Swatch = 'fabric' | 'wood' | 'screen' | 'lamp' | 'shade';
type Piece = readonly [Swatch, Box];
type Room = {
    glass: RegExp;
    pieces: readonly Piece[];
    palette?: Partial<Record<Swatch, number>>;
};
const paint: Record<Swatch, number> = {
    fabric: 0x70858a, wood: 0x94775e, screen: 0x738fa4, lamp: 0xffcb8d, shade: 0xbe9471,
};

// Surveyed in building-local metres. Glazing and doors are not modified; these
// silhouettes sit behind the real glass, in the footprints of deferred displays
// and benches. Luminance is painted into the proxy, not added to the lighting system.
const benchX = (x:number, floor:number, z:number, length:number): Piece[] => [
    ['wood', [x, floor + .17, z, length * .82, .32, .68]],
    ['fabric', [x, floor + .48, z, length, .29, .86]],
    ['fabric', [x, floor + .80, z - .32, length, .46, .22]],
];
const sofaZ = (x:number, floor:number, z:number, length:number): Piece[] => [
    ['fabric', [x, floor + .29, z, .80, .42, length]],
    ['fabric', [x - .35, floor + .63, z, .21, .53, length]],
];
const lamp = (x:number,y:number,z:number,length:number): Piece[] => [
    ['shade', [x,y,z,length+.12,.075,.36]],
    ['lamp', [x,y-.049,z,length,.03,.24]],
];
const litScreen = (x:number,y:number,z:number,w:number,h:number): Piece[] => [
    ['wood', [x,y,z,w,h,.10]],
    ['screen', [x,y,z+.064,w*.87,h*.89,.024]],
];

const rooms: Readonly<Record<string, Room>> = {
    'building.avenue.01': {
        glass: /^AppAi.*glass$/i,
        pieces: [
            ...litScreen(2.27, 1.85, -3.2, 1.27, 2.60),
            ...litScreen(-2.10, 1.95, -3.2, .92, 1.79),
            ...lamp(-1.70, 2.92, .65, 1.75), ...lamp(1.70, 2.92, .65, 1.75),
        ],
    },
    'building.avenue.02': {
        glass: /^glass$/i,
        pieces: [
            ...litScreen(1.30, 2.27, -3.30, 3.69, 2.14),
            ['wood', [-2.45, .90, -2.35, .89, 1.40, .70]],
            ...litScreen(-2.45, 1.80, -2.20, .87, .87),
            ...lamp(0, 3.09, -.9, 2.72),
        ],
    },
    'building.avenue.04': {
        glass: /^FS2.*glass$/i,
        // The dark navy facade and cool-tinted glazing only need the impression
        // of a dimly lit room at night, not the warm, bright palette used elsewhere.
        palette: { fabric: 0x363f48, wood: 0x3b4148, lamp: 0x536c75, shade: 0x384550 },
        pieces: [
            ...benchX(-4.7,.1,-8.6,3.3), ...benchX(3.5,.1,-10.4,3.0),
            ...benchX(-4.4,.1,-3.15,3.7), ...benchX(-4.6,4,-10.5,3.4),
            ...benchX(3.65,4,-10.6,3.0), ...benchX(-5.55,4,-2.65,.70),
            ...benchX(-3.65,4,-2.65,.70),
            ...lamp(-2.9,3.64,-5.7,3.15), ...lamp(2.9,3.64,-5.7,3.15),
            ...lamp(-2.9,7.63,-5.7,3.15), ...lamp(2.9,7.63,-5.7,3.15),
        ],
    },
    'building.avenue.05': {
        glass: /^GamesM2023.*glass$/i,
        pieces: [
            ...litScreen(-2.79, 1.95, -3.33, 1.05, 2.11),
            ...litScreen(1.62, 1.90, -3.33, 2.71, 2.69),
            ...lamp(-1.78, 3.06, .65, 1.90), ...lamp(1.78, 3.06, .65, 1.90),
        ],
    },
    'building.avenue.06': {
        glass: /^QV.*glass$/i,
        pieces: [
            ...sofaZ(-4.82,.16,-3.45,2.65), ...sofaZ(-4.65,3.69,-2.6,2.6),
            ...sofaZ(-4.65,3.69,-6.4,2.6),
            ['wood', [-.2,.56,-6.45,3.3,1.02,1.1]],
            ...litScreen(-.3,2,-9.70,4.7,2.50),
            ['wood', [-2,3.98,-2.6,1.4,.16,.80]], ['wood', [-2,3.98,-6.4,1.4,.16,.80]],
            ...lamp(-2.5,3.28,-4.5,2.84), ...lamp(2.5,3.28,-4.5,2.84),
            ...lamp(-2.5,6.18,-4.5,2.84), ...lamp(2.5,6.18,-4.5,2.84),
        ],
    },
    'building.avenue.08': {
        glass: /^CP.*glass$/i,
        palette: { fabric: 0x80504a, wood: 0x8c634a },
        pieces: [
            ...benchX(-3.65, .08, -3.64, 2.8), ...benchX(3.65, .08, -3.64, 2.8),
            ['wood', [-3.65, .55, -2.2, 1.65, .14, .77]],
            ['wood', [3.65, .55, -2.2, 1.65, .14, .77]],
            ...lamp(-3.65, 2.47, -2.92, 1.95), ...lamp(3.65, 2.47, -2.92, 1.95),
        ],
    },
    'building.avenue.07': {
        glass: /^TelegramBot.*glass$/i,
        pieces: [
            ...litScreen(-2.21, 1.90, -3.43, 1.06, 2.05),
            ...litScreen(2.21, 1.90, -3.43, 1.16, 2.34),
            ...lamp(-1.70, 2.96, .65, 1.75), ...lamp(1.70, 2.96, .65, 1.75),
        ],
    },
};

function isAuditedWindowShell(modelId: string, root: Object3D, pattern: RegExp): boolean {
    let identity = false;
    let glazing = false;
    root.traverse(node => {
        if (node.userData.web_id === modelId && node.userData.web_role === 'building') identity = true;
        if (!(node instanceof Mesh)) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        if (materials.some(m => m instanceof MeshPhysicalMaterial &&
            m.transmission > .5 && pattern.test(m.name))) glazing = true;
    });
    return identity && glazing;
}

/** One unlit batch for the distant view. No new shadow maps, textures or ray targets. */
export function makeProjectWindowPreview(modelId: string, shell: Object3D): Group | undefined {
    const room = Object.hasOwn(rooms, modelId) ? rooms[modelId] : undefined;
    if (!room || !isAuditedWindowShell(modelId, shell, room.glass)) return;

    const root = new Group();
    root.name = 'Exterior interior preview';
    const geometry = new BoxGeometry();
    // Basic shading avoids light dependencies; subtly tint the six faces so
    // furniture silhouettes still read as volumes from high, oblique viewpoints.
    const normals = geometry.getAttribute('normal');
    const faces = new Float32Array(normals.count * 3);
    for (let i = 0; i < normals.count; i++) {
        const shade = normals.getY(i) > 0 ? 1 : normals.getY(i) < 0 ? .68 : normals.getX(i) === 0 ? .91 : .81;
        faces.set([shade, shade, shade],i * 3);
    }
    geometry.setAttribute('color',new Float32BufferAttribute(faces,3));
    const material = new MeshBasicMaterial({ color:0xffffff, vertexColors:true });
    const batch = new InstancedMesh(geometry,material,room.pieces.length);
    batch.name = 'Unlit window silhouettes';
    batch.raycast = () => {};
    const matrix = new Matrix4();
    const color = new Color();
    room.pieces.forEach(([swatch,[x,y,z,w,h,d]], index) => {
        matrix.makeScale(w,h,d).setPosition(x,y,z);
        batch.setMatrixAt(index,matrix);
        batch.setColorAt(index,color.setHex(room.palette?.[swatch] ?? paint[swatch]));
    });
    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    batch.computeBoundingSphere();
    root.add(batch);
    return root;
}
