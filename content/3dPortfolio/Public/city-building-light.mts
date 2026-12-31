import { Color, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, type Material, type Object3D } from 'three';

// Match the named building roots in both packed and full city exports.
const backgroundBuilding = /^(?:Skyline[ _]v\d+|Urban[ _]district[ _]v\d+|Street[ _]v\d+.*building$|URBAN.*готовое[ _]здание)/i;

function recolor(roots: readonly Object3D[], change: (material: MeshStandardMaterial) => MeshStandardMaterial) {
    const cache = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    for (const root of roots) root.traverse(object => {
        if (!(object instanceof Mesh)) return;
        const remap = (material: Material) => {
            if (!(material instanceof MeshStandardMaterial) || material.transparent || (material instanceof MeshPhysicalMaterial && material.transmission > 0)) return material;
            if (!cache.has(material)) cache.set(material, change(material));
            return cache.get(material)!;
        };
        object.material = Array.isArray(object.material) ? object.material.map(remap) : remap(object.material);
    });
}

export function dimBackgroundBuildings(city: Object3D): void {
    const buildings: Object3D[] = [];
    city.traverse(node => { if (backgroundBuilding.test(node.name)) buildings.push(node); });
    recolor(buildings, material => {
        const dimmed = material.clone();
        dimmed.color.multiplyScalar(.87);
        dimmed.emissiveIntensity *= .87;
        return dimmed;
    });
}

const nonFacadeMaterial = /^(?:City v|v1[78] \/)|(?:^|[\s_./-])(?:glass|glazing|ground|paving|sidewalk|sign|signage|interior)(?:$|[\s_./-])/i;

function isFacadeMaterial(material: Material): material is MeshStandardMaterial {
    return material instanceof MeshStandardMaterial && !material.transparent &&
        !(material instanceof MeshPhysicalMaterial && material.transmission > 0) &&
        material.userData.city_v20_grass !== true &&
        !String(material.userData.web_material_id ?? '').startsWith('material.mobility.') &&
        !nonFacadeMaterial.test(material.name);
}

/** Apply only to project exterior roots, before adding preview rooms or signs. */
export function brightenProjectFacades(roots: readonly Object3D[]): void {
    const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    const skyTint = new Color(0x536e91);
    const brighten = (material: Material) => {
        if (!isFacadeMaterial(material)) return material;
        if (copies.has(material)) return copies.get(material)!;
        const lit = material.clone();
        lit.color.multiplyScalar(1.2);
        // Color-matched fill improves legibility at night without lighting the street.
        if (!material.emissiveMap && material.emissive.r === 0 && material.emissive.g === 0 && material.emissive.b === 0) {
            lit.emissive.copy(material.color).lerp(skyTint, .1);
            lit.emissiveIntensity = .32;
            lit.userData.cityFacadeNightFill = true;
            lit.emissiveMap = material.map;
        }
        copies.set(material, lit);
        return lit;
    };
    for (const root of roots) root.traverse(object => {
        if (!(object instanceof Mesh) || object.userData.projectWindowPreview) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (materials.length && materials.every(isFacadeMaterial)) {
            object.userData.skipProjectShadowReceive = true;
            object.receiveShadow = false;
        }
        object.material = Array.isArray(object.material) ? materials.map(brighten) : brighten(object.material);
    });
}
