// Night river material and Three.js adapter developed with ChatGPT assistance.
import * as THREE from 'three';
import { riverWaterFragment } from './shaders/river-water.generated.mjs';

const vertexShader = `
out vec3 vRiverWorld;
out vec3 vRiverEye;
#include <fog_pars_vertex>

void main() {
    vec4 localPosition = vec4(position, 1.0);
    vRiverWorld = (modelMatrix * localPosition).xyz;
    vRiverEye = cameraPosition - vRiverWorld;
    vec4 mvPosition = modelViewMatrix * localPosition;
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
    const materials = new Map<THREE.Side, THREE.ShaderMaterial>();

    for (const { mesh, side } of surfaces) {
        let material = materials.get(side);
        if (!material) {
            const time = { value: 0 };
            material = new THREE.ShaderMaterial({
                name: 'City river night water',
                glslVersion: THREE.GLSL3,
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
            materials.set(side, material);
        }
        mesh.material = material;
    }
}
