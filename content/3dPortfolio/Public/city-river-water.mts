// Night river material and Three.js adapter developed with ChatGPT assistance.
import * as THREE from 'three';
import { limitRiverDraw, riverBankAttribute, subdivideRiverStrips } from './river-wave-geometry.mjs';
import { navigatingRiverBoats, riverLiftGLSL, riverVertexLift } from './river-wave-motion.mjs';
import { riverWaterFragment } from './shaders/river-water.generated.mjs';

export const vertexShader = `
uniform float riverTime;
#ifdef RIVER_VERTICAL_WAVES
in float ${riverBankAttribute};

${riverLiftGLSL}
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
export const fragmentShader = `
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

const riverUpdates = new WeakMap<THREE.Object3D, (camera: THREE.Camera, seconds?: number, trafficSeconds?: number) => void>();

/** Advance the hull transforms before frustum/shadow evaluation and share the water clock. */
export function updateCityRiverWater(city: THREE.Object3D, camera: THREE.Camera, seconds?: number, trafficSeconds?: number): void {
    riverUpdates.get(city)?.(camera, seconds, trafficSeconds);
}

export { riverVertexLift };
export function applyCityRiverWater(city: THREE.Object3D, lift = riverVertexLift): void {
    if (riverUpdates.has(city)) return;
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
    const animated: THREE.Mesh[] = [];
    const time = { value: 0 };
    let ticked = false;

    for (const { mesh, side } of surfaces) {
        const tessellated = subdivideRiverStrips(mesh.geometry, mesh.matrixWorld);
        if (tessellated) {
            mesh.geometry = tessellated;
            animated.push(mesh);
            const eyePosition = new THREE.Vector3();
            mesh.onBeforeRender = (_renderer, scene, camera) => {
                const far = scene.fog instanceof THREE.Fog ? scene.fog.far : Infinity;
                limitRiverDraw(tessellated, camera.getWorldPosition(eyePosition).z, far);
            };
        }
        const key = side * 2 + Number(Boolean(tessellated));
        let material = materials.get(key);
        if (!material) {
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
                if (!ticked) time.value = (performance.now() - startedAt) * 0.001;
                water.uniformsNeedUpdate = true;
            };
            materials.set(key, material);
        }
        mesh.material = material;
    }

    const boats = navigatingRiverBoats(city, animated, lift);
    const eye = new THREE.Vector3();
    riverUpdates.set(city, (camera, seconds, trafficSeconds) => {
        ticked = true;
        time.value = seconds ?? (performance.now() - startedAt) * 0.001;
        if (!boats.length) return;
        camera.getWorldPosition(eye);
        for (const animate of boats) animate(eye, time.value, trafficSeconds ?? time.value);
    });
}
