// Astra lawn material, integrated with ChatGPT assistance.
import * as THREE from 'three';

// Only the three certified v13 lawn materials. Exclude soil, blades and pavement.
export function isCityLawn(m: unknown): m is THREE.MeshStandardMaterial {
    return m instanceof THREE.MeshStandardMaterial && m.userData.city_v20_grass === true &&
        (m.name === 'Exposition / textured lawn / 2 metre tile' || m.name === 'Cyber Road / v12 • green cycle loop / road_grass' ||
            m.name === 'Cyber Road / v12 • tree boulevard / road_grass');
}

const field = `
varying vec2 lawnXZ;
float lawnHash(vec2 p) {
    vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx + 33.33);
    return fract((h.x+h.y)*h.z);
}
float lawnNoise(vec2 p) {
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(lawnHash(i),lawnHash(i+vec2(1,0)),u.x),
               mix(lawnHash(i+vec2(0,1)),lawnHash(i+1.),u.x),u.y)-.5;
}
`;
const tint = `
    vec2 q=mat2(.8,.6,-.6,.8)*lawnXZ;
    float footprint=max(length(dFdx(q)),length(dFdy(q)));
    float lawnPatch=lawnNoise(q*.37);
    // Once a detail is subpixel its fade is exactly zero. Avoid evaluating
    // four extra hashes per noise layer across distant lawn fragments.
    float tuftWeight=1.-smoothstep(.09,.36,footprint);
    float speckWeight=1.-smoothstep(.012,.065,footprint);
    float tuft=0., speck=0.;
    if(tuftWeight>0.)tuft=lawnNoise(lawnXZ*2.35+lawnPatch)*tuftWeight;
    if(speckWeight>0.)speck=lawnNoise(q*vec2(27.,13.))*speckWeight;
    float dry=clamp(.42+lawnPatch+.36*tuft,0.,1.);
    diffuseColor.rgb *= mix(vec3(.59,.83,.86),vec3(1.46,1.12,.73),dry)
                      * (1.14+.47*lawnPatch+.54*tuft+.62*speck);
`;
const applied = new WeakSet<THREE.MeshStandardMaterial>();

export function grassMaterial(source: THREE.MeshStandardMaterial) {
    if (!isCityLawn(source) || applied.has(source)) return source;
    if(source.userData.cityProceduralLawnTileOnly===true)return source;
    const m=source.clone();
    m.roughness=1;
    // Keep the GLB texture's mean hue, suppress its repeated two-metre pattern.
    m.customProgramCacheKey = () => 'city-lawn-v1';
    m.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec2 lawnXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',`
            #include <project_vertex>
            vec4 lawnPoint=vec4(transformed,1.);
            #ifdef USE_INSTANCING
                lawnPoint=instanceMatrix*lawnPoint;
            #endif
            lawnXZ=(modelMatrix*lawnPoint).xz;
        `);
        shader.fragmentShader=field+shader.fragmentShader.replace('#include <map_fragment>',`
            #ifdef USE_MAP
                vec3 lawnMean=textureLod(map, vMapUv, 12.).rgb;
                diffuseColor.rgb *= mix(lawnMean, texture2D(map,vMapUv).rgb,.16);
            #endif
        `+tint);
    };
    applied.add(m);
    return m;
}
export function applyCityGrass(root: THREE.Object3D) {
    const styles=new Map<THREE.MeshStandardMaterial,THREE.MeshStandardMaterial>();
    root.traverse(o=>{
        if (!(o instanceof THREE.Mesh) || !isCityLawn(o.material)) return;
        if (!styles.has(o.material)) styles.set(o.material,grassMaterial(o.material));
        o.material=styles.get(o.material)!;
    });
}
