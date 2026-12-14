import { Mesh, MeshDepthMaterial, RGBADepthPacking, Vector4, type Material, type Object3D } from 'three';
import type { ParcelShaft } from './project-parcel-swap.mjs';

// The authored promenade has a narrow overhang into both lift openings.
// Mask only that slab in the optional swap demo; the walking mesh stays intact.
export function installParcelPromenadeOpenings(scene: Object3D, shafts: readonly ParcelShaft[]): (open: boolean) => void {
    const open = { value: false };
    if (shafts.length !== 2) return () => {};
    const openings = shafts.map(s => new Vector4(s.minX, s.minZ, s.maxX, s.maxZ));
    const replacements = new Map<Material, Material>();
    const clip = (source: Material): Material => {
        const previous = replacements.get(source);
        if (previous) return previous;
        const material = source.clone();
        material.onBeforeCompile = function (shader, renderer) {
            source.onBeforeCompile.call(this, shader, renderer);
            shader.uniforms.cityParcelHatchesOpen = open;
            shader.uniforms.cityParcelHatchWest = { value: openings[0] };
            shader.uniforms.cityParcelHatchEast = { value: openings[1] };
            shader.vertexShader = 'varying vec2 vCityParcelXZ;\n' + shader.vertexShader.replace(
                '#include <project_vertex>',
                '#include <project_vertex>\nvCityParcelXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
            );
            shader.fragmentShader = `varying vec2 vCityParcelXZ;
uniform bool cityParcelHatchesOpen;
uniform vec4 cityParcelHatchWest;
uniform vec4 cityParcelHatchEast;
bool insideParcelHatch(vec4 rect) {
    return all(greaterThan(vCityParcelXZ, rect.xy)) && all(lessThan(vCityParcelXZ, rect.zw));
}
` + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (cityParcelHatchesOpen && (insideParcelHatch(cityParcelHatchWest) || insideParcelHatch(cityParcelHatchEast))) discard;`);
        };
        material.customProgramCacheKey = () => source.customProgramCacheKey() + '|city-parcel-prom-end-v1';
        replacements.set(source, material);
        return material;
    };
    scene.traverse(object => {
        if (!(object instanceof Mesh) || !/v10_project_promenades002$/.test(object.name)) return;
        object.material = Array.isArray(object.material) ? object.material.map(clip) : clip(object.material);
        // Keep the new opening free of a matching cast shadow, if the slab casts one.
        if (object.castShadow) object.customDepthMaterial = clip(object.customDepthMaterial ??
            new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
    });
    return (value: boolean) => { open.value = value; };
}
