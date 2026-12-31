import { BackSide, BoxGeometry, Color, Float32BufferAttribute, SRGBColorSpace, MeshBasicMaterial, Mesh, MeshDepthMaterial, RGBADepthPacking, Vector4, type Material, type Object3D } from 'three';
import type { ParcelShaft } from './project-parcel-swap.mjs';
import type { CityLiftHatch } from './city-parcel-lift.mjs';

// Shader patches operate after colorspace_fragment but before fog_fragment; use matching sRGB for the
// opaque, unlit backing. Below the falloff both the building and shaft disappear
// into the same colour in the near field, so a project may change lots without a visible roof.
// The shared city fog then composites all shaft surfaces and moving buildings alike.
// Sampled from the real night pavement: unlit tiles 41-74 / 50-75 / 68-87 sRGB.
// Keep the shaft rim in that gray-blue family, with a restrained dark-gray floor.
const parcelInk = { r: .035, g: .041, b: .05 };
const shaftRim = { r: .27, g: .30, b: .35 };
const parcelInkGLSL = `vec3(${parcelInk.r}, ${parcelInk.g}, ${parcelInk.b})`;
const shaftRimGLSL = `vec3(${shaftRim.r}, ${shaftRim.g}, ${shaftRim.b})`;
const parcelFadeDepth = 3.6;
const shaftLightDepth = 6.4;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Static vertex-colour lining: no lighting, texture, transparency or new shader.
 * Keep all four walls and bottom, but omit the ceiling so they enclose the shaft.
 * The top is softly lit, while the floor and the deeper walls match the fog ink.
 */
export function createParcelShaftBacking(width: number, height: number, length: number, topBelowRim = .23): Mesh {
    const bands = Math.max(1, Math.ceil(height / .5));
    const geometry = new BoxGeometry(width, height, length, 1, bands, 1);
    const [right, left, , bottom, front, back] = geometry.groups;
    geometry.clearGroups();
    // Preserve the old two draw groups, including their omitted +Y ceiling.
    geometry.addGroup(right.start, right.count + left.count, 0);
    geometry.addGroup(bottom.start, bottom.count + front.count + back.count, 0);
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const colors: number[] = [];
    const ink = new Color().setRGB(parcelInk.r, parcelInk.g, parcelInk.b, SRGBColorSpace);
    const color = new Color();
    for (let i = 0; i < positions.count; i++) {
        const depth = topBelowRim + height / 2 - positions.getY(i);
        const light = smooth(Math.min(1, Math.max(0, 1 - depth / shaftLightDepth)));
        // Small directional difference defines corners without a bright outline.
        const face = normals.getX(i) * .10 + normals.getZ(i) * .16 + .9;
        if (normals.getY(i) < -.5) color.copy(ink);
        else color.setRGB(parcelInk.r + (shaftRim.r - parcelInk.r) * face * light,
            parcelInk.g + (shaftRim.g - parcelInk.g) * face * light,
            parcelInk.b + (shaftRim.b - parcelInk.b) * face * light, SRGBColorSpace);
        colors.push(color.r, color.g, color.b);
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const lining = new MeshBasicMaterial({ vertexColors: true, fog: true, toneMapped: false, side: BackSide });
    const mesh = new Mesh(geometry, [lining]);
    return mesh;
}

type Mask = {
    key: string;
    uniforms: Record<string, {value: boolean | number | Vector4}>;
    declarations: string;
    discardIf?: string;
    shadeDepth?: boolean;
    paint?: string;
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
            if (mask.paint) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
                mask.paint + '\n#include <fog_fragment>');
            // Vertical depth describes local lighting, not atmospheric extinction.
            // Apply city fog once, after all local shading.
            if (mask.shadeDepth) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
                `\n    float cityParcelDepth = cityParcelShadeRim - vCityParcelWorld.y;\n    float cityParcelLight = 1.0 - smoothstep(0.0, ${parcelFadeDepth}, cityParcelDepth);\n    float cityParcelFill = smoothstep(-0.1, 0.6, cityParcelDepth) * cityParcelLight;\n    gl_FragColor.rgb = mix(${parcelInkGLSL}, gl_FragColor.rgb + vec3(0.11,0.13,0.16) * cityParcelFill, cityParcelLight);\n#include <fog_fragment>`);
        };
        material.customProgramCacheKey = () => source.customProgramCacheKey() + '|' + mask.key;
        replacements.set(source, material);
        applied.add(material);
        return material;
    };
    scene.traverse(object => {
        if (!(object instanceof Mesh) || !names.test(object.name) && !names.test(object.parent?.name ?? "")) return;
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
        key: 'city-parcel-baked-divider-depth-v3',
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
        key: 'city-parcel-moving-depth-v4',
        uniforms: { cityParcelShadeRim: {value: rim} },
        declarations: 'uniform float cityParcelShadeRim;',
        shadeDepth: true,
    }, applied);
}

/** Mask the authored slab only at active apertures. The fade is in world space, not camera fog. */
export function installCityLiftFog(city: Object3D, hatches: readonly CityLiftHatch[]) {
    const rects = hatches.map(h => new Vector4(h.x-h.halfX, h.z-h.halfZ, h.x+h.halfX, h.z+h.halfZ));
    const openings = hatches.map(() => ({ value: false }));
    const uniforms = Object.assign({}, ...hatches.map((h, i) => ({
        ['cityLiftRect'+i]: { value: rects[i]! }, ['cityLiftY'+i]: {value:h.y}, ['cityLiftOpen'+i]: openings[i]!,
    })));
    const declarations = hatches.map((_,i) =>
        'uniform vec4 cityLiftRect'+i+'; uniform float cityLiftY'+i+'; uniform bool cityLiftOpen'+i+';').join('\n');
    const active = (i: number) => 'cityLiftOpen'+i+' && insideParcelHatch(cityLiftRect'+i+')';
    const discardIf = hatches.map((_,i) => '('+active(i)+' && vCityParcelWorld.y < cityLiftY'+i+'+1.1)').join(' || ');
    const shade = hatches.map((_,i) =>
        'if (cityLiftOpen'+i+' && insideParcelHatch(cityLiftRect'+i+' + vec4(-0.65,-0.65,0.65,0.65))) {\n'+
        '  float shaftDepth = cityLiftY'+i+' - vCityParcelWorld.y;\n'+
        '  if (shaftDepth > 0.02) {\n'+
        '    float shaftLight = 1.0 - smoothstep(0.2, '+shaftLightDepth+', shaftDepth);\n'+
        '    vec3 rimLight = clamp(gl_FragColor.rgb, '+shaftRimGLSL+', '+shaftRimGLSL+' + vec3(0.10));\n'+
        '    gl_FragColor.rgb = mix('+parcelInkGLSL+', rimLight, shaftLight);\n'+
        '  }\n'+
        '}').join('\n');
    // The thin baked strip connecting adjacent hatches remains walkable above grade,
    // but its underground edge must not show through the fog between two open shafts.
    const joinShade: string[] = [];
    for (const [i,a] of hatches.entries()) for (let j=i+1; j<hatches.length; j++) {
        const b=hatches[j]!;
        if (Math.abs(a.x-b.x) > .3) continue;
        const [near, far] = a.z>b.z ? [a,b] : [b,a];
        const gap = near.z-near.halfZ - (far.z+far.halfZ);
        if (gap < 0 || gap > 2.4) continue;
        const edge = new Vector4(
            Math.max(a.x-a.halfX,b.x-b.halfX), far.z+far.halfZ-.2,
            Math.min(a.x+a.halfX,b.x+b.halfX), near.z-near.halfZ+.2,
        );
        const name = 'cityLiftJoin'+i+'x'+j;
        uniforms[name] = {value:edge};
        joinShade.push('if (cityLiftOpen'+i+' && cityLiftOpen'+j+' && insideParcelHatch('+name+') && vCityParcelWorld.y < max(cityLiftY'+i+',cityLiftY'+j+')) { float d = max(cityLiftY'+i+',cityLiftY'+j+') - vCityParcelWorld.y; gl_FragColor.rgb = mix('+parcelInkGLSL+', clamp(gl_FragColor.rgb, '+shaftRimGLSL+', '+shaftRimGLSL+' + vec3(0.10)), 1.0-smoothstep(0.15, '+shaftLightDepth+', d)); }');
    }
    const joinDeclarations = Object.keys(uniforms).filter(name=>name.startsWith('cityLiftJoin'))
        .map(name=>'uniform vec4 '+name+';').join('\n');
    maskStaticMeshes(city, /(?:(?:Flat_terrain|ground)_with_open_river_channel|v20_courtyard_partition|v10_project_promenades|City_v09_pedestrian_connections|Static_shaft_and_guide_frames|City_v18.*shaft_frames_and_guides|Retractable_perimeter_guard|Lift_guard)/i,
        { key:'city-lift-apertures-v4-'+hatches.length, uniforms, declarations: declarations+'\n'+joinDeclarations, discardIf, paint:shade+'\n'+joinShade.join('\n') });
    const rooms = hatches.map(h => {
        const height = 14, topBelowRim=.08, rim = h.y - topBelowRim;
        const mesh = createParcelShaftBacking(2*h.halfX-.10, height, 2*h.halfZ-.10, topBelowRim);
        mesh.name = 'City lift gradient lining';
        mesh.position.set(h.x,rim-height/2,h.z);
        mesh.visible = false;
        city.add(mesh);
        return mesh;
    });
    return (open: readonly CityLiftHatch[]) => {
        for (const [i,h] of hatches.entries()) rooms[i]!.visible = openings[i]!.value = open.includes(h);
    };
}
