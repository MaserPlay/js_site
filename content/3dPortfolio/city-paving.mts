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

// In this Blender export the road atlases store the background as sRGB #0d0f10.
// Match the parking court and its entrance to those texels without touching the
// road textures or striping. A new city export should use its own material colors.
const cityWithDarkRoadAtlases = 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab';
const parkingAsphaltId = 'material.mobility.apron.asphalt';

export function applyCityPavingPalette(scene: Object3D, citySha256?: string): void {
    const matchParkingToRoad = citySha256 === cityWithDarkRoadAtlases;
    scene.traverse(object => {
        if (!(object instanceof Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            if (!(material instanceof MeshStandardMaterial) || material.map || material.vertexColors) continue;
            if (matchParkingToRoad && material.userData.web_material_id === parkingAsphaltId) {
                material.color.setHex(0x0d0f10);
                continue;
            }
            // Restore only the known white fallback; keep new authored colors.
            const color = pavingColors.get(material.name);
            if (color && material.color.r === 1 && material.color.g === 1 && material.color.b === 1) {
                material.color.setRGB(...color);
            }
        }
    });
}
