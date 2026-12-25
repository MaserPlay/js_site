// Restore the authored Blender paving lost in the original GLB export.
// Paving textures and runtime restoration developed with ChatGPT assistance.
import {
    BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Quaternion,
    RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3, type Object3D, type Texture,
} from 'three';
import { cityAssetUrl } from './city-asset-url.mjs';

const pavement = new Map<string, {
    color: readonly [number, number, number]; tile: string; repeatMetres: number;
}>([
    ['City v09 • pedestrian stone', { color: [0.36, 0.39, 0.40], tile: 'pedestrian-stone', repeatMetres: 2.8 }],
    ['Exposition • paving', { color: [0.27, 0.29, 0.29], tile: 'park-paving', repeatMetres: 2.8 }],
    ['CP • paving', { color: [0.25, 0.29, 0.32], tile: 'contact-paving', repeatMetres: 2.4 }],
]);
const civicPavingName = /^Cyber Civic \/ CIVIC .+ \/ civic_paving(?: \/ v10)?$/;

// In this export the road atlases store the background as sRGB #0d0f10.
const originalCity = 'a70456fbe82fac2d71c0eaf99440e51a5ecf8c572600e0068f6c422725b900ab';
const parkingAsphaltId = 'material.mobility.apron.asphalt';

export type PavingMaps = ReadonlyMap<string, Texture>;

export function usesOriginalPavingExport(network: Pick<RoadNetworkData, 'citySha256'>): boolean {
    return network.citySha256 === originalCity;
}

export async function loadCityPavingMaps(
    base: string,
    load: (url: string) => Promise<Texture> = url => new TextureLoader().loadAsync(cityAssetUrl(url)),
): Promise<PavingMaps> {
    const textures = new Map<string, Texture>();
    await Promise.all([...pavement].map(async ([name, { tile, repeatMetres }]) => {
        try {
            const texture = await load(`${base}/paving-v1/${tile}.webp`);
            texture.colorSpace = SRGBColorSpace;
            texture.wrapS = texture.wrapT = RepeatWrapping;
            texture.repeat.setScalar(1 / repeatMetres);
            texture.channel = 3;
            textures.set(name, texture);
        } catch {
            // An unsuccessful texture load still restores the authored flat color.
        }
    }));
    return textures;
}

function isWhite(material: MeshStandardMaterial): boolean {
    const { r, g, b } = material.color;
    return r === 1 && g === 1 && b === 1;
}

export function applyCityPavingPalette(scene: Object3D, citySha256?: string, maps?: PavingMaps,
    placement?: BuildingPlacementData): void {
    const matchParkingToRoad = citySha256 === originalCity;
    const hasMaps = Boolean(maps?.size);
    const transform = new Matrix4();
    const fromRoot = new Matrix4();
    const vertex = new Vector3();
    if (hasMaps) {
        scene.updateWorldMatrix(true, true);
        if (placement) {
            const { position, quaternion, scale } = placement;
            fromRoot.compose(new Vector3().fromArray(position), new Quaternion().fromArray(quaternion),
                new Vector3().fromArray(scale)).multiply(transform.copy(scene.matrixWorld).invert());
        }
    }

    // Keep the original UVs. A separate metre-scale channel aligns seams across different GLBs.
    const flatReplacements = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();
    const texturedReplacements = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();
    scene.traverse(object => {
        if (!(object instanceof Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material.slice() : [object.material];
        const position = object.geometry.getAttribute('position');
        const eligible = (material: MeshStandardMaterial): boolean =>
            !material.vertexColors && !material.map && (isWhite(material) || material.userData.cityFlatPaving===true);
        const textured = hasMaps && position && !object.geometry.hasAttribute('uv3') &&
            materials.some(m => m instanceof MeshStandardMaterial && eligible(m) && maps!.has(m.name));
        if (textured) {
            transform.multiplyMatrices(fromRoot, object.matrixWorld);
            const uv = new Float32Array(position.count * 2);
            for (let i = 0; i < position.count; i++) {
                vertex.fromBufferAttribute(position, i).applyMatrix4(transform);
                uv[i * 2] = vertex.x;
                uv[i * 2 + 1] = -vertex.z;  // Blender XY becomes web X/-Z.
            }
            // A different instance may share the geometry but have a different placement.
            const geometry = object.geometry.clone();
            geometry.setAttribute('uv3', new BufferAttribute(uv, 2));
            object.geometry = geometry;
        }
        let mapped = false;
        for (let i = 0; i < materials.length; i++) {
            const material = materials[i];
            if (!(material instanceof MeshStandardMaterial) || material.map || material.vertexColors) continue;
            if (matchParkingToRoad && material.userData.web_material_id === parkingAsphaltId) {
                material.color.setHex(0x0d0f10);
                continue;
            }
            if (!isWhite(material) && material.userData.cityFlatPaving!==true) continue;
            const recipe = pavement.get(material.name);
            const map = textured && maps!.get(material.name);
            if (map) {
                let replacement = texturedReplacements.get(material);
                if (!replacement) {
                    replacement = material.clone();
                    // Late maps must preserve parcel shaft/depth shader hooks installed at first frame.
                    replacement.onBeforeCompile=material.onBeforeCompile;
                    replacement.customProgramCacheKey=material.customProgramCacheKey;
                    replacement.map = map;
                    replacement.color.setRGB(1,1,1);
                    delete replacement.userData.cityFlatPaving;
                    texturedReplacements.set(material, replacement);
                }
                materials[i] = replacement;
                mapped = true;
            } else if (recipe && hasMaps) {
                // Missing geometry or a missing map must not recolor an original material
                // that another mesh will use to select its tiled counterpart.
                let replacement = flatReplacements.get(material);
                if (!replacement) {
                    replacement = material.clone();
                    replacement.onBeforeCompile=material.onBeforeCompile;
                    replacement.customProgramCacheKey=material.customProgramCacheKey;
                    replacement.color.setRGB(...recipe.color);
                    replacement.userData.cityFlatPaving=true;
                    flatReplacements.set(material, replacement);
                }
                materials[i] = replacement;
                mapped = true;
            } else if (recipe) {
                material.color.setRGB(...recipe.color);
                material.userData.cityFlatPaving=true;
            } else if (civicPavingName.test(material.name)) {
                material.color.setRGB(0.28, 0.30, 0.29);
            }
        }
        if (mapped) object.material = Array.isArray(object.material) ? materials : materials[0];
    });
}
