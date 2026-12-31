const assert=require('node:assert/strict');
const base='../../../node_modules/.city-tests/content/3dPortfolio/Public/';

describe('City effective day/night theme',()=>{
    let T,day,lighting,quality,river;
    before(async()=>{[T,day,lighting,quality,river]=await Promise.all([import('three'),import(base+'city-daylight.mjs'),import(base+'lighting.mjs'),import(base+'city-quality.mjs'),import(base+'city-river-water.mjs')]);});
    const fakeTheme=(initial,reducedMotion=false)=>{
        let light=initial,listener;
        return {current:()=>light,subscribe:fn=>{listener=fn;return ()=>{listener=undefined;};},reducedMotion,
            change:next=>{light=next;listener?.(next);},subscribed:()=>!!listener};
    };
    const mesh=(name,intensity)=>{
        const mat=new T.MeshStandardMaterial({name,emissive:0xffffff,emissiveIntensity:intensity});
        return new T.Mesh(new T.BoxGeometry(.4,.4,.4),mat);
    };
    it('starts in effective light mode before first render, darkens only night emission and reuses the same light rig',()=>{
        const scene=new T.Scene(),city=new T.Group(),project=new T.Group();scene.add(city,project);
        const lamp=mesh('Road / road_lamp_lens',6),signal=mesh('Traffic signal / red lens',3),glass=mesh('Cyber Tower / tower / glass',4),facade=mesh('Project facade',.32);
        facade.material.userData.cityFacadeNightFill=true;city.add(lamp,signal,glass);project.add(facade);
        const source=fakeTheme(true),l=new lighting.NightLighting(scene,city,[{exteriorRoot:project,getInteriorLighting:()=>undefined}],source);
        const fog=scene.fog,near=fog.near,far=fog.far;
        const ambient=scene.getObjectByName('Night ambient'),sun=scene.getObjectByName('Moon fill'),rig=scene.getObjectByName('Night lights');
        assert(scene.background.equals(day.cityDayAtmosphere.sky));assert(fog.color.equals(day.cityDayAtmosphere.sky));
        assert(ambient.intensity>quality.cityNightLightLevels(quality.defaultCityGraphics).ambient);assert(sun.intensity>quality.cityNightLightLevels(quality.defaultCityGraphics).moon);
        assert.equal(lamp.material.emissiveIntensity,0);assert.equal(signal.material.emissiveIntensity,3);assert(Math.abs(glass.material.emissiveIntensity-.4)<1e-8);
        assert(Math.abs(facade.material.emissiveIntensity-.32*.08)<1e-8);
        l.update(new T.Vector3(),true);assert(rig.children.filter(o=>o.isSpotLight).every(o=>o.intensity===0));
        // Streamed outdoor material gets the current daylight immediately, with no extra scan per frame.
        const late=mesh('Road / road_lamp_lens',4);city.add(late);assert.equal(late.material.emissiveIntensity,0);
        source.change(false);const start=performance.now();l.update(new T.Vector3(),true,undefined,start+150);
        assert(!scene.background.equals(day.cityNightAtmosphere.sky)&&!scene.background.equals(day.cityDayAtmosphere.sky));
        for(let i=2;i<8;i++)l.update(new T.Vector3(),true,undefined,start+i*150);
        assert(scene.background.equals(day.cityNightAtmosphere.sky));assert(fog.color.equals(day.cityNightAtmosphere.sky));assert.equal(fog.near,near);assert.equal(fog.far,far);
        assert.equal(lamp.material.emissiveIntensity,6);assert.equal(glass.material.emissiveIntensity,4);assert.equal(facade.material.emissiveIntensity,.32);assert.equal(late.material.emissiveIntensity,4);
        assert(rig.children.filter(o=>o.isSpotLight).some(o=>o.intensity>0));assert.equal(scene.getObjectByName('Moon fill'),sun);
        l.dispose();assert.equal(source.subscribed(),false);
    });
    it('does not fade traffic signals or room lighting and respects reduced-motion switching',()=>{
        const scene=new T.Scene(),city=new T.Group(),roomPosition=new T.Vector3(1,2,3);scene.add(city);
        const source=fakeTheme(false,true),l=new lighting.NightLighting(scene,city,[{modelId:'room',getInteriorLighting:()=>({positions:[roomPosition],distance:8})}],source);
        const rig=scene.getObjectByName('Night lights'),point=rig.children.find(o=>o.isPointLight);
        l.update(roomPosition,false,{id:'room',strength:1});const intensity=point.intensity;assert(intensity>0);
        source.change(true);assert(scene.background.equals(day.cityDayAtmosphere.sky));l.update(roomPosition,false,{id:'room',strength:1});assert.equal(point.intensity,intensity);
        source.change(false);assert(scene.background.equals(day.cityNightAtmosphere.sky));l.dispose();
    });
    it('retains flat economy water and applies daylight color without creating a shader',()=>{
        const city=new T.Group(),water=new T.Mesh(new T.PlaneGeometry(8,20),new T.MeshStandardMaterial({name:'river_water'}));city.add(water);
        river.applyCityRiverWater(city,undefined,true);const flat=water.material;assert(flat.isMeshBasicMaterial);assert.equal(flat.color.getHex(),0x233b57);
        river.setCityRiverDaylight(city,1);assert.equal(water.material,flat);assert.equal(flat.color.getHex(),0x538dab);
        river.setCityRiverDaylight(city,0);assert.equal(flat.color.getHex(),0x233b57);
        river.setCityRiverDaylight(city,1);river.setCityRiverEconomy(city,false);assert(water.material.isShaderMaterial);assert.equal(water.material.uniforms.cityDaylight.value,1);
        river.setCityRiverDaylight(city,0);assert.equal(water.material.uniforms.cityDaylight.value,0);
    });
    it('uses existing quality knobs and reverses smoothly from the current fraction',()=>{
        const settings={...quality.defaultCityGraphics,shadows:false,ambient:.7,moon:.4};
        assert.deepEqual(day.cityAtmosphereLevels(settings,0),{ambient:quality.cityNightLightLevels(settings).ambient,sun:quality.cityNightLightLevels(settings).moon});
        const d=day.cityAtmosphereLevels(settings,1);assert(d.ambient>0&&d.sun>0);
        const partial=day.advanceCityDaylight(0,1,.1);assert(partial>0&&partial<1);assert(day.advanceCityDaylight(partial,0,.02)<partial);
    });
});
