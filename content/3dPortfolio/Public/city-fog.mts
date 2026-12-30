// Horizontal fog shader developed with ChatGPT assistance.
import { ShaderChunk, ShaderLib, UniformsLib, Vector3, type Camera, type IUniform } from 'three';

// The lean v13 web pack is certified against these shared camera/fog limits.
export const cityOverviewOrbitLimit = 50;
export const cityFullFogDistance = 138;

// Deliberately plain: Three's uniform clone preserves this shared value. All
// standard fog programs and the custom river use the same horizontal origin.
export const cityFogEyeToCenter = { x:0,y:0 };
const centers=new WeakMap<Camera,Vector3>();
const fallbackCenters=new WeakMap<Camera,Vector3>();
export function cityFogCenter(camera:Camera):Vector3 {
    const known=centers.get(camera);
    if(known)return known;
    let fallback=fallbackCenters.get(camera);
    if(!fallback){fallback=new Vector3();fallbackCenters.set(camera,fallback);}
    return camera.getWorldPosition(fallback);
}
export function setCityFogCenter(camera:Camera,center:Vector3):void {
    let stored=centers.get(camera);
    if(!stored){stored=new Vector3();centers.set(camera,stored);}
    stored.copy(center);
    cityFogEyeToCenter.x=camera.position.x-center.x;
    cityFogEyeToCenter.y=camera.position.z-center.z;
}
/** Orbit distance changes perspective, not the city's fog origin. Street/room
 * cameras use their position; blend mode changes rather than flashing fog. */
export class CityFogAnchor {
    readonly center=new Vector3();
    private mode?:boolean;
    private until=0;
    private last=0;
    update(eye:Vector3,target:Vector3,overview:boolean,now:number):Vector3 {
        const desired=overview?target:eye;
        if(this.mode===undefined){this.mode=overview;this.center.copy(desired);}
        else if(this.mode!==overview){this.mode=overview;this.until=now+360;}
        if(now<this.until)this.center.lerp(desired,1-Math.exp(-Math.max(0,Math.min(now-this.last,100))/75));
        else this.center.copy(desired);
        this.last=now;
        return this.center;
    }
}

let installed = false;

/** Use a circle on the ground, independent of the height and heading of the camera. */
export function installCityFog(): boolean {
    if (installed) return true;

    const varying = 'varying float vFogDepth;';
    const originalVertex = 'vFogDepth = - mvPosition.z;';
    const preamble = '#ifdef USE_FOG';
    if (!ShaderChunk.fog_pars_vertex.includes(varying) ||
        !ShaderChunk.fog_pars_fragment.includes(varying) ||
        !ShaderChunk.fog_vertex.includes(originalVertex) ||
        !ShaderChunk.fog_fragment.includes(preamble) ||
        !ShaderChunk.fog_fragment.includes('vFogDepth')) {
        return false;
    }

    // Undo the view rotation to get the camera-relative world XZ displacement.
    // Interpolate the displacement, then take its length per fragment (not per vertex).
    const offset = 'varying vec2 vCityFogOffsetXZ;';
    ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace(varying, offset+'\nuniform vec2 cityFogEyeToCenter;');
    ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace(varying, offset);
    ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace(
        originalVertex,
        'vCityFogOffsetXZ = (mvPosition.xyz * mat3(viewMatrix)).xz + cityFogEyeToCenter;'
    );
    ShaderChunk.fog_fragment = ShaderChunk.fog_fragment
        .replaceAll('vFogDepth', 'cityFogDepth')
        .replace(preamble, preamble + '\n    float cityFogDepth = length(vCityFogOffsetXZ);');

    const addUniform=(uniforms:Record<string,IUniform>)=>{
        if(uniforms.fogColor)uniforms.cityFogEyeToCenter={value:cityFogEyeToCenter};
    };
    addUniform(UniformsLib.fog);
    for(const shader of Object.values(ShaderLib))addUniform(shader.uniforms);
    installed = true;
    return true;
}
