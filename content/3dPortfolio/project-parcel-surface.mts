import { Mesh, MeshDepthMaterial, RGBADepthPacking, Vector4, type Material, type Object3D } from 'three';
import type { ParcelShaft } from './project-parcel-swap.mjs';

type Mask = {
    key: string;
    uniforms: Record<string, {value: boolean | number | Vector4}>;
    declarations: string;
    discardIf?: string;
    shadeDepth?: boolean;
};

function maskStaticMeshes(scene: Object3D, names: RegExp, mask: Mask, applied = new WeakSet<Material>()): void {
    const replacements = new Map<Material, Material>();
    const clip = (source: Material): Material => {
        if (applied.has(source)) return source;
        const previous = replacements.get(source);
        if (previous) return previous;
        const material = source.clone();
        material.onBeforeCompile = function (shader, renderer) {
            source.onBeforeCompile.call(this, shader, renderer);
            Object.assign(shader.uniforms, mask.uniforms);
            shader.vertexShader = 'varying vec3 vCityParcelWorld;\n' + shader.vertexShader.replace(
                '#include <project_vertex>',
                '#include <project_vertex>\nvCityParcelWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            );
            shader.fragmentShader = `varying vec3 vCityParcelWorld;
bool insideParcelHatch(vec4 rect) {
    return all(greaterThan(vCityParcelWorld.xz, rect.xy)) && all(lessThan(vCityParcelWorld.xz, rect.zw));
}
${mask.declarations}
` + shader.fragmentShader;
            if (mask.discardIf) shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>',
                '#include <clipping_planes_fragment>\nif (' + mask.discardIf + ') discard;');
            // Apply after the city's regular fog so the deep shaft stays dark, not gray.
            if (mask.shadeDepth) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
                '#include <fog_fragment>'+ "\n    gl_FragColor.rgb = mix(vec3(0.009, 0.012, 0.018), gl_FragColor.rgb, smoothstep(cityParcelShadeRim - 3.6, cityParcelShadeRim - 0.20, vCityParcelWorld.y));");
        };
        material.customProgramCacheKey = () => source.customProgramCacheKey() + '|' + mask.key;
        replacements.set(source, material);
        applied.add(material);
        return material;
    };
    scene.traverse(object => {
        if (!(object instanceof Mesh) || !names.test(object.name)) return;
        object.material = Array.isArray(object.material) ? object.material.map(clip) : clip(object.material);
        // Keep the new opening free of a matching cast shadow, if the slab casts one.
        if (mask.discardIf && object.castShadow) object.customDepthMaterial = clip(object.customDepthMaterial ??
            new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
    });
}

// The authored promenade has a narrow overhang into both lift openings.
// Mask only that slab in the optional swap demo; the walking mesh stays intact.
export function installParcelPromenadeOpenings(scene: Object3D, shafts: readonly ParcelShaft[]): (open: boolean) => void {
    const open = { value: false };
    if (shafts.length !== 2) return () => {};
    const openings = shafts.map(s => new Vector4(s.minX, s.minZ, s.maxX, s.maxZ));
    maskStaticMeshes(scene, /v10_project_promenades002$/, {
        key: 'city-parcel-promenade-v2',
        uniforms: { cityParcelHatchesOpen: open, cityParcelHatchWest: {value: openings[0]!},
            cityParcelHatchEast: {value: openings[1]!} },
        declarations: 'uniform bool cityParcelHatchesOpen;\nuniform vec4 cityParcelHatchWest;\nuniform vec4 cityParcelHatchEast;',
        discardIf: 'cityParcelHatchesOpen && (insideParcelHatch(cityParcelHatchWest) || insideParcelHatch(cityParcelHatchEast))',
    });
    return (value: boolean) => { open.value = value; };
}

// The export also contains a second, deeper divider baked into its guide frames.
// Open that part in sync with the runtime doors without hiding the other shaft walls.
export function installBakedDividerOpening(scene: Object3D, shafts: readonly ParcelShaft[]): (offset: number) => void {
    if (shafts.length !== 2) return () => {};
    const [north, south] = [...shafts].sort((a,b) => a.minZ - b.minZ);
    const padding = .22; // Measured: the exported divider protrudes .14 m into each opening.
    const passage = new Vector4(
        Math.max(north!.minX,south!.minX), north!.maxZ - padding,
        Math.min(north!.maxX,south!.maxX), south!.minZ + padding,
    );
    const upperEdge = Math.min(north!.rimY,south!.rimY);
    const gateEdge = { value: upperEdge };
    const open = { value: false };
    maskStaticMeshes(scene, /(?:Static_shaft_and_guide_frames|Retractable_perimeter_guard)(?:_\d+)?$/, {
        key: 'city-parcel-baked-divider-depth-v2',
        shadeDepth: true,
        uniforms: { cityParcelDividerOpen: open, cityParcelDividerPassage: {value: passage},
            cityParcelDividerGateEdge: gateEdge, cityParcelShadeRim: {value: upperEdge} },
        declarations: 'uniform bool cityParcelDividerOpen;\nuniform vec4 cityParcelDividerPassage;\nuniform float cityParcelDividerGateEdge;\nuniform float cityParcelShadeRim;',
        discardIf: 'cityParcelDividerOpen && insideParcelHatch(cityParcelDividerPassage) && vCityParcelWorld.y > cityParcelDividerGateEdge',
    });
    return offset => {
        open.value = offset < -.001;
        gateEdge.value = upperEdge + offset;
    };
}

/** A local depth gradient, with no plane or light added inside the opening. */
export function createParcelDepthShading(shafts: readonly ParcelShaft[]): (root: Object3D) => void {
    const rim = Math.min(...shafts.map(shaft => shaft.rimY));
    const applied = new WeakSet<Material>();
    return root => maskStaticMeshes(root, /.*/, {
        key: 'city-parcel-moving-depth-v1',
        uniforms: { cityParcelShadeRim: {value: rim} },
        declarations: 'uniform float cityParcelShadeRim;',
        shadeDepth: true,
    }, applied);
}
