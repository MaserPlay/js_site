// Restore authored paving colors lost when Blender's procedural nodes were exported.
// Runtime restoration developed with ChatGPT assistance.
import { Mesh, MeshStandardMaterial, type Object3D } from 'three';

// Linear Base Color defaults in City_Terrain_0173.blend. Keep identical tones
// on the two halves of a project frontage even though they are separate GLBs.
const pavingColors = new Map<string, readonly [number, number, number]>([
    ['City v09 • pedestrian stone', [0.36, 0.39, 0.40]],
    ['Exposition • paving', [0.27, 0.29, 0.29]],
    ['CP • paving', [0.25, 0.29, 0.32]],
]);

/** Only repair named, untextured white export fallbacks, not new authored materials. */
export function restoreMissingPavingColors(scene: Object3D): void {
    scene.traverse(object => {
        if (!(object instanceof Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            if (!(material instanceof MeshStandardMaterial) || material.map || material.vertexColors) continue;
            const color = pavingColors.get(material.name);
            if (color && material.color.r === 1 && material.color.g === 1 && material.color.b === 1) {
                material.color.setRGB(...color);
            }
        }
    });
}
