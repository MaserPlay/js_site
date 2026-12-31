// Night river material and Three.js adapter developed with ChatGPT assistance.
import * as THREE from 'three';
import { cityFogCenter, cityFogEyeToCenter } from './city-fog.mjs';
import { limitRiverDraw, riverBankAttribute, subdivideRiverStrips } from './river-wave-geometry.mjs';
import { navigatingRiverBoats, riverLiftGLSL, riverVertexLift } from './river-wave-motion.mjs';
import { authoredBoatReach } from './river-boat-route.mjs';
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
uniform float cityDaylight;
${riverWaterFragment}
#undef main
#define gl_FragColor riverColor

void main() {
    shadeRiver();
    // Keep the authored ripples/shore patterns; daylight changes reflected sky tone only.
    if (cityDaylight > 0.0) riverColor.rgb = mix(riverColor.rgb, riverColor.rgb * 2.45 + vec3(0.035, 0.085, 0.135), cityDaylight);
    #include <colorspace_fragment>
    #include <fog_fragment>
}
`;

const riverSurfaceName = /(?:^|\/\s*)river_water$/i;

const riverEconomy = new WeakMap<THREE.Object3D, (enabled:boolean)=>void>();
const riverDaylight=new WeakMap<THREE.Object3D,number>();
const riverDaylightUpdates=new WeakMap<THREE.Object3D,(value:number)=>void>();
export function setCityRiverDaylight(city:THREE.Object3D,value:number):void {
    const daylight=THREE.MathUtils.clamp(value,0,1);riverDaylight.set(city,daylight);riverDaylightUpdates.get(city)?.(daylight);
}
export function setCityRiverEconomy(city:THREE.Object3D,enabled:boolean):void { riverEconomy.get(city)?.(enabled); }

const riverUpdates = new WeakMap<THREE.Object3D, (camera: THREE.Camera, seconds?: number, trafficSeconds?: number, skipOffscreen?: boolean) => void>();

/** Advance the hull transforms before frustum/shadow evaluation and share the water clock. */
export function updateCityRiverWater(city: THREE.Object3D, camera: THREE.Camera, seconds?: number, trafficSeconds?: number,
    skipOffscreen = false): void {
    riverUpdates.get(city)?.(camera, seconds, trafficSeconds, skipOffscreen);
}

export { riverVertexLift };
export function applyCityRiverWater(city: THREE.Object3D, lift = riverVertexLift, startEconomy = false): void {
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
    const boatsToShow: {node:THREE.Object3D;visible:boolean}[] = [];
    city.traverse(node => {if(authoredBoatReach(node.name))boatsToShow.push({node,visible:node.visible});});
    const flats=new Map<THREE.Side,THREE.MeshBasicMaterial>();
    const nightWater=new THREE.Color(0x233b57),dayWater=new THREE.Color(0x538dab);
    const daylight={value:riverDaylight.get(city)??0};
    riverDaylightUpdates.set(city,value=>{
        daylight.value=value;
        for(const material of flats.values())material.color.lerpColors(nightWater,dayWater,value);
    });
    const flat=(side:THREE.Side)=>{
        if(!flats.has(side))flats.set(side,new THREE.MeshBasicMaterial({
            name:'City river economy water',color:nightWater.clone().lerp(dayWater,daylight.value),side,fog:true,toneMapped:false,
        }));
        return flats.get(side)!;
    };
    if(startEconomy) {
        // Start weak devices on literal flat geometry/material: no custom shader, tessellation,
        // route checks, wakes or wave CPU work. Build detailed water only if quality recovers.
        const originals = surfaces.map(({mesh}) => ({mesh, material:mesh.material}));
        for(const {mesh,side} of surfaces)mesh.material=flat(side);
        for(const {node} of boatsToShow)node.visible=false;
        riverUpdates.set(city,()=>{});
        riverEconomy.set(city,enabled=>{
            if(enabled)return;
            for(const {mesh,material} of originals)mesh.material=material;
            for(const {node,visible} of boatsToShow)node.visible=visible;
            for(const material of flats.values())material.dispose();
            riverUpdates.delete(city);
            riverEconomy.delete(city);
            applyCityRiverWater(city,lift);
        });
        return;
    }

    const riverAcrossX = new THREE.Vector2(
        (bounds.min.x + bounds.max.x) * 0.5,
        Math.max((bounds.max.x - bounds.min.x) * 0.5, 0.5),
    );
    const startedAt = performance.now();
    const materials = new Map<number, THREE.ShaderMaterial>();
    const animated: THREE.Mesh[] = [];
    const time = { value: 0 };
    let ticked = false, economy = false;
    const normalSurfaces: {mesh:THREE.Mesh;side:THREE.Side;originalGeometry:THREE.BufferGeometry;
        normalGeometry:THREE.BufferGeometry;material:THREE.ShaderMaterial;normalHook:THREE.Mesh['onBeforeRender'];originalHook:THREE.Mesh['onBeforeRender']}[]=[];

    for (const { mesh, side } of surfaces) {
        const originalGeometry = mesh.geometry, originalHook = mesh.onBeforeRender;
        const tessellated = subdivideRiverStrips(mesh.geometry, mesh.matrixWorld);
        if (tessellated) {
            mesh.geometry = tessellated;
            animated.push(mesh);
            mesh.onBeforeRender = (_renderer, scene, camera) => {
                const far = scene.fog instanceof THREE.Fog ? scene.fog.far : Infinity;
                limitRiverDraw(tessellated, cityFogCenter(camera).z, far);
            };
        }
        const key = side * 2 + Number(Boolean(tessellated));
        let material = materials.get(key);
        if (!material) {
            material = new THREE.ShaderMaterial({
                name: 'City river night water',
                glslVersion: THREE.GLSL3,
                defines: tessellated ? { RIVER_VERTICAL_WAVES: 1 } : {},
                uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), cityFogEyeToCenter:{value:cityFogEyeToCenter},riverTime: time,
                    riverAcrossX: { value: riverAcrossX }, cityDaylight:daylight },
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
        normalSurfaces.push({mesh,side,originalGeometry,normalGeometry:mesh.geometry,material,
            normalHook:mesh.onBeforeRender,originalHook});
    }
    const oldChildren=new Set(city.children);
    const boats = navigatingRiverBoats(city, animated, lift);
    for(const node of city.children)if(!oldChildren.has(node))boatsToShow.push({node,visible:node.visible});
    riverEconomy.set(city,enabled=>{
        if(economy===enabled)return;
        economy=enabled;
        for(const {mesh,side,originalGeometry,normalGeometry,material,normalHook,originalHook} of normalSurfaces){
            mesh.geometry=enabled?originalGeometry:normalGeometry;
            mesh.material=enabled?flat(side):material;
            mesh.onBeforeRender=enabled?originalHook:normalHook;
        }
        for(const {node,visible} of boatsToShow)node.visible=!enabled&&visible;
    });
    const eye = new THREE.Vector3();
    // Conservatively include the entire river plus hulls, wakes and their possible Y motion.
    const visualBounds = bounds.clone().expandByScalar(20);
    const view = new THREE.Frustum(), projection = new THREE.Matrix4();
    riverUpdates.set(city, (camera, seconds, trafficSeconds, skipOffscreen) => {
        if(economy)return;
        if(skipOffscreen){
            camera.updateMatrixWorld();
            view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
            // Time is absolute, so a visible river resumes at the current phase without catch-up work.
            if(!view.intersectsBox(visualBounds))return;
        }
        ticked = true;
        time.value = seconds ?? (performance.now() - startedAt) * 0.001;
        if (!boats.length) return;
        camera.getWorldPosition(eye);
        for (const animate of boats) animate(eye, time.value, trafficSeconds ?? time.value);
    });
}
