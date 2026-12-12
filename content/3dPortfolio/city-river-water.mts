// Night river material and Three.js adapter developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverBankAttribute, subdivideRiverStrips } from './river-wave-geometry.mjs';
import { riverWaterFragment } from './shaders/river-water.generated.mjs';

const vertexShader = `
uniform float riverTime;
#ifdef RIVER_VERTICAL_WAVES
in float ${riverBankAttribute};

float riverLift(vec3 world) {
    float x = world.x;
    // The long height waves drift at about half the speed of the surface ripples.
    float downstream = world.z - riverTime * 0.44;
    float turn = sin(x * 0.103 + downstream * 0.061);
    float flow = sin(downstream * 0.13 - x * 0.18 + turn * 1.1);
    float amp = 0.115 + 0.035 * turn + 0.028 * flow;
    float longWave = sin(downstream * 0.51 + x * 0.15 + turn * 0.92);
    float crossWave = sin(downstream * 0.34 - x * 0.38 + flow * 0.77);
    float shore = smoothstep(0.0, 0.31, 1.0 - abs(${riverBankAttribute}));
    float farFade = 1.0 - smoothstep(53.0, 118.0, length(cameraPosition - world));
    return (amp * longWave + 0.062 * crossWave) * shore * farFade;
}
#endif

out vec3 vRiverWorld;
out vec3 vRiverEye;
#include <fog_pars_vertex>

void main() {
    vec4 localPosition = vec4(position, 1.0);
    vec4 world = modelMatrix * localPosition;
#ifdef RIVER_VERTICAL_WAVES
    world.y += riverLift(world.xyz);
#endif
    vRiverWorld = world.xyz;
    vRiverEye = cameraPosition - vRiverWorld;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

// Three owns version/precision, color-space conversion and the city's fog.
// The generated code owns the complete color calculation.
const fragmentShader = `
#include <fog_pars_fragment>
#define main shadeRiver
${riverWaterFragment}
#undef main
#define gl_FragColor riverColor

void main() {
    shadeRiver();
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

const riverSurfaceName = /(?:^|\/\s*)river_water$/i;

export function applyCityRiverWater(city: THREE.Object3D): void {
    const surfaces: { mesh: THREE.Mesh; side: THREE.Side }[] = [];
    const bounds = new THREE.Box3();
    const worldBounds = new THREE.Box3();
    city.traverse(object => {
        if (!(object instanceof THREE.Mesh) || object.type !== 'Mesh' ||
            !(object.material instanceof THREE.MeshStandardMaterial) ||
            !riverSurfaceName.test(object.material.name)) return;
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
        const localBounds = object.geometry.boundingBox;
        if (!localBounds || localBounds.isEmpty()) return;
        object.updateWorldMatrix(true, false);
        bounds.union(worldBounds.copy(localBounds).applyMatrix4(object.matrixWorld));
        surfaces.push({ mesh: object, side: object.material.side });
    });
    if (!surfaces.length) return;

    const riverAcrossX = new THREE.Vector2(
        (bounds.min.x + bounds.max.x) * 0.5,
        Math.max((bounds.max.x - bounds.min.x) * 0.5, 0.5),
    );
    const startedAt = performance.now();
    const materials = new Map<number, THREE.ShaderMaterial>();

    for (const { mesh, side } of surfaces) {
        const tessellated = subdivideRiverStrips(mesh.geometry, mesh.matrixWorld);
        if (tessellated) mesh.geometry = tessellated;
        const key = side * 2 + Number(Boolean(tessellated));
        let material = materials.get(key);
        if (!material) {
            const time = { value: 0 };
            material = new THREE.ShaderMaterial({
                name: 'City river night water',
                glslVersion: THREE.GLSL3,
                defines: tessellated ? { RIVER_VERTICAL_WAVES: 1 } : {},
                uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), riverTime: time,
                    riverAcrossX: { value: riverAcrossX } },
                vertexShader, fragmentShader,
                side, fog: true, toneMapped: false,
            });
            const water = material;
            material.onBeforeRender = () => {
                time.value = (performance.now() - startedAt) * 0.001;
                water.uniformsNeedUpdate = true;
            };
            materials.set(key, material);
        }
        mesh.material = material;
    }
}
