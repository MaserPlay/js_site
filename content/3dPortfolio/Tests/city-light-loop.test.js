// Check that the compact no-shadow path does not replace mapped or shadowed spotlights.
const assert = require('node:assert/strict');

describe('Compact city spot lighting', () => {
    let T, compact, compactRoom, install,enabled;
    before(async () => {
        T = await import('three');
        ({compactStreetLightLoop: compact, compactRoomPointLoop: compactRoom, installCityLightLoop: install,cityLightLoopEnabled:enabled} =
            await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-light-loop.mjs'));
    });

    it('reuses the same light calculation and leaves the original shadow and projector path intact', () => {
        const original = T.ShaderChunk.lights_fragment_begin;
        const result = compact(original);
        assert(result);
        assert(result.includes('#if NUM_SPOT_LIGHT_MAPS == 0 && NUM_SPOT_LIGHT_SHADOWS == 0'));
        assert(result.includes('getSpotLightInfo( spotLights[ lampIndex ], geometryPosition, directLight );'));
        const spot = original.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )');
        const sun = original.indexOf('#if ( NUM_SUN_LIGHTS > 0 )');
        assert(spot >= 0 && sun > spot);
        assert(result.includes('#else\n' + original.slice(spot, sun).trimEnd() + '\n#endif\n'));
        assert(result.startsWith(original.slice(0, spot)));
        assert(result.endsWith(original.slice(sun)));
    });

    it('also retains the original shadowed point-light path and the order of the spotlight code', () => {
        const original = T.ShaderChunk.lights_fragment_begin;
        const spots = compact(original);
        const result = compactRoom(spots);
        assert(result);
        assert(result.includes('getPointLightInfo( pointLights[ roomIndex ], geometryPosition, directLight );'));
        assert(result.includes('#if NUM_POINT_LIGHT_SHADOWS == 0'));
        const point = spots.indexOf('#if ( NUM_POINT_LIGHTS > 0 )');
        const spot = spots.indexOf('#if NUM_SPOT_LIGHT_MAPS == 0');
        assert(spot > point && point >= 0);
        assert(result.includes('#else\n' + spots.slice(point, spot).trimEnd() + '\n#endif\n'));
        assert(result.endsWith(spots.slice(spot)));
    });

    it('skips inactive or strictly out-of-range lights before normalizing and attenuation, only in compact paths',()=>{
        const spots=compact(T.ShaderChunk.lights_fragment_begin);
        const result=compactRoom(spots);
        for(const [name,index,delta,range,call] of [['spotLights','lampIndex','lampDelta','lampRange','getSpotLightInfo'],['pointLights','roomIndex','roomDelta','roomRange','getPointLightInfo']]){
            const color=result.indexOf(name+'[ '+index+' ].color == vec3( 0.0 )');
            const bounds=result.indexOf('dot( '+delta+', '+delta+' ) > '+range+' * '+range+' * 1.00001');
            const calculate=result.indexOf(call+'( '+name+'[ '+index+' ]');
            assert(color>=0&&bounds>color&&calculate>bounds);
        }
        assert.equal(enabled(true,true,''),true);
        assert.equal(enabled(false,false,''),true);
        assert.equal(enabled(true,false,''),false);
        assert.equal(enabled(true,false,'city-compact-lights=1'),true);
        assert.equal(enabled(false,true,'stock-light-loop=1'),false);
    });
    it('does not patch an unrecognized source and installs at most once', () => {
        const original = T.ShaderChunk.lights_fragment_begin;
        try {
            T.ShaderChunk.lights_fragment_begin = 'unrecognized shader';
            assert.equal(install(), false);
            assert.equal(T.ShaderChunk.lights_fragment_begin, 'unrecognized shader');
            T.ShaderChunk.lights_fragment_begin = original;
            assert.equal(install(), true);
            const patched = T.ShaderChunk.lights_fragment_begin;
            assert.equal(install(), true);
            assert.equal(T.ShaderChunk.lights_fragment_begin, patched);
        } finally {
            T.ShaderChunk.lights_fragment_begin = original;
        }
    });
});
