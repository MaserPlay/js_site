// Horizontal fog shader developed with ChatGPT assistance.
import { ShaderChunk } from 'three';

// The lean v13 web pack is certified against these shared camera/fog limits.
export const cityOverviewOrbitLimit = 50;
export const cityFullFogDistance = 138;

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
    ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace(varying, offset);
    ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace(varying, offset);
    ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace(
        originalVertex,
        'vCityFogOffsetXZ = (mvPosition.xyz * mat3(viewMatrix)).xz;'
    );
    ShaderChunk.fog_fragment = ShaderChunk.fog_fragment
        .replaceAll('vFogDepth', 'cityFogDepth')
        .replace(preamble, preamble + '\n    float cityFogDepth = length(vCityFogOffsetXZ);');

    installed = true;
    return true;
}
