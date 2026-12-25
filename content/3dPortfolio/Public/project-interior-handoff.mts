// Blend only the room being visited. The facade and its real glass stay in place.
import { MathUtils, Mesh, type Material, type Object3D } from 'three';

export function interiorApproachStart(pathDistance: number, doorwayDistance: number): number {
    return Math.max(0, doorwayDistance - MathUtils.clamp(pathDistance * .24, 4, 16));
}

export function interiorApproachBlend(pathDistance: number, doorwayDistance: number, progress: number): number {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    const start = interiorApproachStart(pathDistance, doorwayDistance);
    const end = Math.min(pathDistance, doorwayDistance + .35);
    return MathUtils.smoothstep(pathDistance * progress, start, end);
}

class InteriorLayer {
    private readonly materials = new Map<Material, number>();
    private readonly casters: Mesh[] = [];

    constructor(private readonly root: Object3D) {
        root.traverse(node => {
            if (!(node instanceof Mesh)) return;
            if (node.castShadow) this.casters.push(node);
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                this.materials.set(material, material.opacity);
                // Keep depth sorting and the transmission buffer intact for opaque furniture.
                if (!material.transparent && !material.alphaHash) {
                    material.alphaHash = true;
                    material.needsUpdate = true;
                }
            }
        });
    }

    setCoverage(coverage: number): void {
        this.root.visible = coverage > 0;
        for (const [material, opacity] of this.materials) material.opacity = opacity * coverage;
        // The shared shadow pass doesn't apply alpha hash to these materials.
        for (const mesh of this.casters) mesh.castShadow = coverage === 1;
    }
}

export function prepareInteriorHandoff(room: Object3D, preview?: Object3D) {
    const interior = new InteriorLayer(room);
    // Constructing during lazy loading must not change the preview currently on screen.
    let distant: InteriorLayer | undefined;
    let last = -1;
    return {
        update(blend: number): void {
            if (last === blend) return;
            last = blend;
            if (preview && !distant && blend > 0) distant = new InteriorLayer(preview);
            // A short overlap keeps the window from looking empty at the midpoint.
            interior.setCoverage(MathUtils.smoothstep(blend, 0, .88));
            distant?.setCoverage(1 - MathUtils.smoothstep(blend, .16, .86));
        },
        restorePreview(): void {
            distant?.setCoverage(1);
        },
    };
}
