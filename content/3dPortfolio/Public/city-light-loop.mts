// Keep unshadowed city spotlights in one GLSL loop instead of expanding a whole
// PBR lighting calculation for each lamp. Developed with ChatGPT assistance.
import { ShaderChunk } from 'three';

export function compactStreetLightLoop(source: string): string | undefined {
    const startMarker = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
    const endMarker = '#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )';
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    if (start < 0 || end < 0 || source.indexOf(startMarker, end) !== -1) return;
    const stock = source.slice(start, end);
    if (!stock.includes('getSpotLightInfo( spotLight, geometryPosition, directLight );') ||
        !stock.includes('spotLightMap[ SPOT_LIGHT_MAP_INDEX ]') ||
        !stock.includes('UNROLLED_LOOP_INDEX')) return;

    const block = [
        '#if NUM_SPOT_LIGHT_MAPS == 0 && NUM_SPOT_LIGHT_SHADOWS == 0',
        startMarker,
        '    for ( int lampIndex = 0; lampIndex < NUM_SPOT_LIGHTS; ++lampIndex ) {',
        '        getSpotLightInfo( spotLights[ lampIndex ], geometryPosition, directLight );',
        '        if ( directLight.visible ) {',
        '            RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
        '        }',
        '    }',
        '#endif',
        '#else',
        stock.trimEnd(),
        '#endif',
        '',
    ].join('\n');

    return source.slice(0, start) + block + source.slice(end);
}

export function compactRoomPointLoop(source: string): string | undefined {
    const startMarker = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
    const endMarker = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
    const start = source.indexOf(startMarker);
    // The compact spot wrapper begins before its underlying spot start.
    const compactSpotMarker = '#if NUM_SPOT_LIGHT_MAPS == 0 && NUM_SPOT_LIGHT_SHADOWS == 0';
    const compactSpot = source.indexOf(compactSpotMarker, start + startMarker.length);
    const stockSpot = source.indexOf(endMarker, start + startMarker.length);
    const end = compactSpot >= 0 ? Math.min(compactSpot, stockSpot) : stockSpot;
    if (start < 0 || end < 0) return;
    const stock = source.slice(start, end);
    if (!stock.includes('getPointLightInfo( pointLight, geometryPosition, directLight );') ||
        !stock.includes('pointShadowMap[ i ]') || !stock.includes('UNROLLED_LOOP_INDEX')) return;

    const block = [
        '#if NUM_POINT_LIGHT_SHADOWS == 0',
        startMarker,
        '    for ( int roomIndex = 0; roomIndex < NUM_POINT_LIGHTS; ++roomIndex ) {',
        '        getPointLightInfo( pointLights[ roomIndex ], geometryPosition, directLight );',
        '        if ( directLight.visible ) {',
        '            RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
        '        }',
        '    }',
        '#endif',
        '#else',
        stock.trimEnd(),
        '#endif',
        '',
    ].join('\n');

    return source.slice(0, start) + block + source.slice(end);
}

const marker = 'spotLights[ lampIndex ]';
const roomMarker = 'pointLights[ roomIndex ]';
export function installCityLightLoop(): boolean {
    const current = ShaderChunk.lights_fragment_begin;
    const spots = current.includes(marker) ? current : compactStreetLightLoop(current);
    if (spots === undefined) return false;
    const useRoom = typeof location === 'undefined' || new URLSearchParams(location.search).get('stock-room-loop') !== '1';
    ShaderChunk.lights_fragment_begin = useRoom && !spots.includes(roomMarker)
        ? compactRoomPointLoop(spots) ?? spots : spots;
    return true;
}
