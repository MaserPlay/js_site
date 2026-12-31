const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleUrl = name => pathToFileURL(path.resolve('node_modules',process.env.CITY_TEST_BUILD ?? '.city-tests','content/3dPortfolio/Public',name+'.mjs')).href;
const tick = () => new Promise(resolve => setImmediate(resolve));

describe('Economy city traffic and river', () => {
    it('starts a saved Economy preference with both traffic and detailed water off; Maximum restores them', async () => {
        const api = await import(moduleUrl('city-quality'));
        const oldDoc=global.document, oldStorage=global.localStorage;
        try {
            let ratio=1;
            const doc=new EventTarget(), select=new EventTarget();
            select.value='auto'; doc.querySelector=()=>select;doc.getElementById=()=>null;
            global.document=doc;
            const storage=new Map([['city-visitor-quality','economy']]);
            global.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
            const scene={}, renderer={getPixelRatio:()=>ratio,setPixelRatio:v=>{ratio=v;}};
            const runtime=api.installCityGraphics(scene,renderer,null);
            assert.equal(select.value,'economy');
            assert.equal(api.currentCityGraphics(scene).trafficEnabled,false);
            assert.equal(api.currentCityGraphics(scene).riverEconomy,true);
            select.value='maximum';select.dispatchEvent(new Event('change'));
            assert.equal(api.currentCityGraphics(scene).trafficEnabled,true);
            assert.equal(api.currentCityGraphics(scene).riverEconomy,false);

            select.value='auto';select.dispatchEvent(new Event('change'));
            let waterOff, trafficOff;
            api.observeCityGraphics(scene,state=>{
                if(state.riverEconomy && waterOff===undefined)waterOff=now;
                if(!state.trafficEnabled && trafficOff===undefined)trafficOff=now;
            });
            for(var now=0;now<=65000;now+=100)runtime.update(now); // sustained 10 FPS
            assert(Number.isFinite(waterOff),'Auto reduced water quality');
            assert(Number.isFinite(trafficOff),'Auto eventually disabled traffic');
            assert(waterOff<trafficOff,'Water is cut before traffic');
            select.value='maximum';select.dispatchEvent(new Event('change'));
            assert.equal(api.currentCityGraphics(scene).trafficEnabled,true);
            assert.equal(api.currentCityGraphics(scene).riverEconomy,false);
            select.value='auto';select.dispatchEvent(new Event('change'));
            assert.equal(api.currentCityGraphics(scene).trafficEnabled,true,'manual restart clears the latch');

            const root={querySelector:()=>null,querySelectorAll:()=>[],closest:()=>null,dataset:{}};
            select.value='economy';
            const debugScene={};
            api.installCityGraphics(debugScene,renderer,root);
            assert.equal(api.currentCityGraphics(debugScene).trafficEnabled,true,'debug owns its explicit counts');
            assert.equal(api.currentCityGraphics(debugScene).riverEconomy,false);
        } finally {
            if(oldDoc===undefined) delete global.document;else global.document=oldDoc;
            if(oldStorage===undefined) delete global.localStorage;else global.localStorage=oldStorage;
        }
    });

    it('independently changes debug transport, pedestrians and water in Auto without persistence or reload',async()=>{
        const api=await import(moduleUrl('city-quality'));
        const oldDoc=global.document,oldStorage=global.localStorage;
        try{
            const doc=new EventTarget(); doc.querySelector=()=>null;doc.getElementById=()=>null;global.document=doc;
            global.localStorage={getItem:()=>null,setItem:()=>assert.fail('debug switch persisted')};
            function check(){const input=new EventTarget();input.checked=true;return input;}
            const transport=check(),pedestrians=check(),water=check(),mode=new EventTarget();mode.value='auto';
            const cars={},people={};
            const root={querySelector:s=>({'[data-city-feature="transport"]':transport,'[data-city-feature="pedestrians"]':pedestrians,'[data-city-feature="water"]':water,'[data-city-auto]':mode}[s]??null),querySelectorAll:()=>[],closest:()=>({querySelector:s=>({'#starting-vehicles-count':cars,'#pedestrian-count':people}[s]??null)}),dataset:{}};
            const scene={},renderer={getPixelRatio:()=>1,setPixelRatio:()=>{}};
            const runtime=api.installCityGraphics(scene,renderer,root);
            const read=()=>{const s=api.currentCityGraphics(scene);return [s.transportEnabled,s.pedestriansEnabled,s.riverEconomy,s.trafficEnabled];};
            assert.deepEqual(read(),[true,true,false,true]);
            const toggle=(input,checked)=>{input.checked=checked;input.dispatchEvent(new Event('change'));};
            toggle(transport,false);assert.deepEqual(read(),[false,true,false,true]);assert.equal(cars.disabled,true);assert.equal(people.disabled,false);
            toggle(pedestrians,false);assert.deepEqual(read(),[false,false,false,false]);
            toggle(water,false);assert.deepEqual(read(),[false,false,true,false]);
            toggle(transport,true);assert.deepEqual(read(),[true,false,true,true]);
            for(let now=0;now<65000;now+=100)runtime.update(now);
            assert.deepEqual(read(),[true,false,true,true],'automatic graphics does not override explicit switches');
            toggle(pedestrians,true);toggle(water,true);assert.deepEqual(read(),[true,true,false,true]);
        }finally{if(oldDoc===undefined)delete global.document;else global.document=oldDoc;if(oldStorage===undefined)delete global.localStorage;else global.localStorage=oldStorage;}
    });

    it('removes hidden scooters/walkers from avoidance and defers their separate model paths',async()=>{
        const [T,{StreetCrowd}]=await Promise.all([import('three'),import(moduleUrl('street-crowd'))]);
        const city=new T.Group();const edge=(id,x)=>({id,from:id+'a',to:id+'b',mode:'pedestrian',kind:'sidewalk',widthMetres:2,points:[[x,0,0],[x,0,50]]});
        const crowd=StreetCrowd.create({edges:[edge('west',-5),edge('east',5)],controls:[],signalGroups:[]},city,()=>true,undefined,undefined,undefined,false,city,false);
        crowd.setDebugTrafficKinds(false,true);crowd.setTrafficEnabled(true);
        assert.equal(crowd.riders.length,0);assert.equal(crowd.scheduleScooterModels,undefined);
        let scooterReady=false;void crowd.waitForTraffic('scooter').then(()=>scooterReady=true);await tick();assert.equal(scooterReady,false);
        const source=new T.Group();const make=name=>new T.AnimationClip(name,1,[]);
        crowd.prototypes.push({model:{id:'test',animations:{}},source,walk:make('Walk'),idle:make('Idle'),plantOnStop:false});
        crowd.setPopulation(2);assert.equal(crowd.traffic.agents.filter(a=>a.kind==='walk').length,2);
        crowd.setDebugTrafficKinds(true,false);await tick();assert(scooterReady);assert.equal(crowd.traffic.agents.filter(a=>a.kind==='walk').length,0);
        let walkerReady=false;void crowd.waitForTraffic('walk').then(()=>walkerReady=true);await tick();assert.equal(walkerReady,false);
        // The legacy scooter visuals are only downloaded when explicitly requested; add two mock riders.
        assert.equal(typeof crowd.scheduleScooterModels,'function');crowd.addRider(0);crowd.addRider(1);
        const roots=crowd.riders.map(r=>r.root);assert.equal(roots.length,2);
        crowd.setDebugTrafficKinds(false,true);await tick();assert(walkerReady);assert.equal(crowd.traffic.agents.length,0);assert(roots.every(root=>!root.visible));
        crowd.setPopulation(2);assert.equal(crowd.traffic.agents.filter(a=>a.kind==='walk').length,2);
        crowd.setDebugTrafficKinds(true,false);crowd.advanceTraffic(.01);
        assert.equal(crowd.traffic.agents.filter(a=>a.kind==='scooter').length,2);assert.deepEqual(crowd.riders.map(r=>r.root),roots,'reuse existing scooter roots');
    });

    it('unregisters frozen cars from road occupancy and restores the original lane order',async()=>{
        const {RoadSimulationManager}=await import(moduleUrl('simulation'));
        const a={id:'a',edgeId:'east'},b={id:'b',edgeId:'east'},c={id:'c',edgeId:'west'};
        const lanes={east:[b,a],west:[c]},released=[];
        const manager={SContext:{actors:[a,b,c],network:{getVehiclesByEdgeId:e=>lanes[e],removeVehicleActor:car=>lanes[car.edgeId].splice(lanes[car.edgeId].indexOf(car),1),spawnVehicleActor:(e,car)=>lanes[e].push(car)}},controllers:[{releaseVehicle:car=>released.push(car)}]};
        const toggle=enabled=>RoadSimulationManager.prototype.setDebugVehiclesEnabled.call(manager,enabled);
        toggle(false);toggle(false);assert.deepEqual(lanes,{east:[],west:[]});assert.deepEqual(released,[b,a,c]);assert.deepEqual(manager.SContext.actors,[a,b,c]);
        toggle(true);toggle(true);assert.deepEqual(lanes,{east:[b,a],west:[c]});
    });

    it('steps only the enabled road/crowd systems while keeping the detailed river clock independent',async()=>{
        const {Scene}=await import(moduleUrl('scene'));
        let controls=0,car=0,roads=0,crowdSteps=0,clear=0;
        const instance={roadManager:{updateControllers:()=>controls++,update:()=>roads++},actors:[{update:()=>car++}]};
        const crowd={advanceTraffic:(_step,clearanceOnly)=>{if(clearanceOnly)clear++;else crowdSteps++;}};
        const loop=(enabled,vehicles,water,clearance=false)=>Scene.prototype.loop.call(instance,.1,crowd,undefined,enabled,clearance,vehicles,water);
        assert.equal(loop(true,false,true),.1);assert.deepEqual([controls,car,roads,crowdSteps,clear],[3,0,0,3,0]);
        assert.equal(loop(false,false,true),.1);assert.deepEqual([controls,car,roads,crowdSteps,clear],[3,0,0,3,0]);
        assert.equal(loop(false,false,false),0);assert.equal(loop(false,false,false,true),0);assert.deepEqual([controls,car,roads,crowdSteps,clear],[6,0,0,3,3]);
        assert.equal(loop(true,true,false),.1);assert.deepEqual([controls,car,roads,crowdSteps,clear],[9,3,3,6,3]);
    });

    it('uses hysteresis to recover Auto traffic only after a sustained higher-quality interval', async () => {
        const {CityTrafficGovernor}=await import(moduleUrl('city-quality'));
        const traffic=new CityTrafficGovernor();
        assert.equal(traffic.sample(0,true,10),false);
        assert.equal(traffic.sample(6001,true,10),true);
        assert.equal(traffic.disabled,true);
        assert.equal(traffic.sample(20000,true,60),false,'minimum tier is not recovered');
        assert.equal(traffic.sample(21000,false,30),false);
        assert.equal(traffic.sample(36000,false,30),false);
        assert.equal(traffic.sample(37000,false,30),true);
        assert.equal(traffic.disabled,false);
    });

    it('caches in-flight traffic downloads and preparations without mounting in a suppressed frame',async()=>{
        const {CityDeferredTrafficAsset}=await import(moduleUrl('city-deferred-traffic'));
        let downloadResolve, prepResolve, downloads=0, prepares=0, mounts=0;
        const pipe=new CityDeferredTrafficAsset(
            ()=>{downloads++;return new Promise(resolve=>{downloadResolve=resolve;});},
            value=>{assert.equal(value,5);prepares++;return new Promise(resolve=>{prepResolve=resolve;});},
            value=>{assert.equal(value,9);mounts++;},
            error=>{throw error;});
        for(let i=0;i<10;i++)pipe.update(false);
        await tick();assert.equal(downloads,0);
        for(let i=0;i<10;i++)pipe.update(true);
        await tick();assert.equal(downloads,1);
        pipe.update(false);downloadResolve(5);await tick();
        for(let i=0;i<10;i++)pipe.update(false);
        assert.equal(prepares,0);
        pipe.update(true);await tick();assert.equal(prepares,1);
        pipe.update(false);prepResolve(9);await tick();
        for(let i=0;i<10;i++)pipe.update(false);
        assert.equal(mounts,0);
        for(let i=0;i<10;i++)pipe.update(true);
        await tick();assert.deepEqual([downloads,prepares,mounts],[1,1,1]);
        pipe.update(false);pipe.update(true);
        assert.deepEqual([downloads,prepares,mounts],[1,1,1]);
    });

    it('does not create or simulate scooter/pedestrian traffic in initial Economy; enables once on demand',async()=>{
        const [T,{StreetCrowd},{registerActorMotionPack}]=await Promise.all([
            import('three'),import(moduleUrl('street-crowd')),import(moduleUrl('actor-motion-pack'))]);
        const city=new T.Group(), identity=JSON.parse(fs.readFileSync(
            'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json','utf8'));
        registerActorMotionPack(city,'https://local-model-check.invalid/models',identity);
        const edge=(id,x)=>({id,from:id+'a',to:id+'b',mode:'pedestrian',kind:'sidewalk',
            widthMetres:2,points:[[x,0,0],[x,0,25]]});
        const network={...identity,edges:[edge('west',-5),edge('east',5)],controls:[],signalGroups:[]};
        const crowd=StreetCrowd.create(network,city,()=>true,undefined,undefined,undefined,false,city,false);
        assert.equal(crowd.traffic.agents.length,0);
        assert.equal(crowd.scheduleScooterModels,undefined);
        let trafficSteps=0;crowd.traffic.update=()=>trafficSteps++;
        crowd.setPopulation(6);
        crowd.advanceTraffic(.1);
        crowd.updateVisuals(0,new T.PerspectiveCamera());
        assert.equal(trafficSteps,0);
        assert.equal(crowd.traffic.agents.length,0);
        crowd.setTrafficEnabled(true);
        assert.equal(crowd.riders.length,2);
        assert.equal(typeof crowd.scheduleScooterModels,'function');
        crowd.setTrafficEnabled(false);
        crowd.advanceTraffic(.1);
        assert.equal(trafficSteps,0);
        crowd.advanceTraffic(.1,true);assert.equal(trafficSteps,1,'parcel clearance only');
        crowd.setTrafficEnabled(true);crowd.advanceTraffic(.1);
        assert.equal(trafficSteps,2);
        assert.equal(crowd.riders.length,2,'no duplicate riders on repeated toggles');
    });

    it('keeps reduced mobile invisible rig transforms lazy and fully restores them before a visible frame',async()=>{
        const [T,{CityActorVisualGroup}]=await Promise.all([import('three'),import(moduleUrl('city-actor-visibility'))]);
        const city=new T.Group(),visual=new CityActorVisualGroup(),rig=new T.Group(),bone=new T.Bone();
        city.add(visual);visual.add(rig);rig.add(bone);bone.position.x=2;
        city.updateMatrixWorld(true);
        let updates=0;const original=rig.updateMatrixWorld;
        rig.updateMatrixWorld=function(force){updates++;original.call(this,force)};
        visual.deferHiddenMatrices=true;
        visual.visible=false;visual.position.x=10;city.updateMatrixWorld(true);
        assert.equal(updates,0);assert.equal(visual.matrixWorld.elements[12],10);
        assert.equal(bone.getWorldPosition(new T.Vector3()).x,12,'explicit queries still update hidden bones');
        visual.position.x=20;city.updateMatrixWorld(true);assert.equal(updates,0);
        visual.visible=true;city.updateMatrixWorld(false);assert.equal(updates,1);assert.equal(bone.matrixWorld.elements[12],22);
        visual.visible=false;visual.deferHiddenMatrices=false;city.updateMatrixWorld(true);
        assert.equal(updates,2,'full-quality keeps stock behavior');
    });

    it('suppresses only offscreen actors in the reduced rendering tier, preserving simulated agents',async()=>{
        const [T,{StreetCrowd},{registerActorMotionPack}]=await Promise.all([import('three'),import(moduleUrl('street-crowd')),import(moduleUrl('actor-motion-pack'))]);
        const identity=JSON.parse(fs.readFileSync('content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json','utf8'));
        const edge=(id,x)=>({id,from:id+'a',to:id+'b',mode:'pedestrian',kind:'sidewalk',widthMetres:2,points:[[x,0,0],[x,0,25]]});
        const city=new T.Group();
        registerActorMotionPack(city,'https://local-model-check.invalid/models',identity);
        const crowd=StreetCrowd.create({...identity,edges:[edge('left',-5),edge('right',5)],controls:[],signalGroups:[]},city,()=>true);
        const [near,far]=crowd.riders.map(x=>x.root),agents=[...crowd.traffic.agents];
        const poses=agents.map(a=>crowd.traffic.renderPose(a));
        near.position.set(0,0,-16);far.position.set(40,0,-16);
        const camera=new T.PerspectiveCamera(60,1,.1,1000);camera.updateMatrixWorld(true);
        crowd.cullOutsideViewForEconomy(camera);assert(near.visible&&far.visible);
        crowd.setLowVisualCost(true);crowd.cullOutsideViewForEconomy(camera);
        assert(near.visible);assert(!far.visible);
        assert.deepEqual(crowd.traffic.agents,agents);
        assert.deepEqual(agents.map(a=>crowd.traffic.renderPose(a)),poses);
        // The final camera may turn with no simulation update. Re-evaluate
        // the old camera cull without touching fog- or parcel-hidden roots.
        camera.lookAt(far.position);camera.updateMatrixWorld(true);
        crowd.cullOutsideViewForEconomy(camera);assert(far.visible);
        far.visible=false;crowd.cullOutsideViewForEconomy(camera);assert(!far.visible);
        crowd.setLowVisualCost(false);assert(!far.visible);
        assert.deepEqual(agents.map(a=>crowd.traffic.renderPose(a)),poses);
    });

    it('never advances cars/vehicle spawns or the boat clock when clearing a hidden parcel hatch',async()=>{
        const {advanceCityTraffic}=await import(moduleUrl('simulation-step'));
        let full=0,clear=0;
        const run=(enabled,clearance)=>advanceCityTraffic(.1,enabled,clearance,()=>full++,()=>clear++);
        assert.equal(run(false,false),0);assert.deepEqual([full,clear],[0,0]);
        assert.equal(run(false,true),0);assert.deepEqual([full,clear],[0,3]);
        assert.equal(run(true,true),.1);assert.deepEqual([full,clear],[3,3]);
    });

    it('starts with untessellated basic water, lazily creates detailed water, and swaps back without rebuilding',async()=>{
        const [T,api]=await Promise.all([import('three'),import(moduleUrl('city-river-water'))]);
        const original=new T.BufferGeometry();
        original.setAttribute('position',new T.Float32BufferAttribute([0,0,5,28,0,5,28,0,0,0,0,0],3));
        original.setIndex([0,1,2,0,2,3]);
        const water=new T.Mesh(original,new T.MeshPhysicalMaterial({name:'River / river_water'}));
        const city=new T.Group();city.add(water);
        const camera=new T.PerspectiveCamera(60,1,.1,300);
        api.applyCityRiverWater(city,undefined,true);
        assert.strictEqual(water.geometry,original);
        assert(water.material instanceof T.MeshBasicMaterial);
        assert.equal(water.geometry.index.count,6);
        api.updateCityRiverWater(city,camera,5,5,true);
        api.setCityRiverEconomy(city,false);
        const detailed=water.geometry,shader=water.material;
        assert.notStrictEqual(detailed,original);
        assert(shader instanceof T.ShaderMaterial);
        assert(detailed.index.count>6);
        camera.position.set(14,15,60);camera.lookAt(14,0,0);
        api.updateCityRiverWater(city,camera,7,7,true);
        assert.equal(shader.uniforms.riverTime.value,7);
        camera.lookAt(14,15,200);
        api.updateCityRiverWater(city,camera,15,15,true);
        assert.equal(shader.uniforms.riverTime.value,7,'offscreen river performs no update');
        camera.lookAt(14,0,0);
        api.updateCityRiverWater(city,camera,21,21,true);
        assert.equal(shader.uniforms.riverTime.value,21,'absolute time resumes with no catch-up');
        api.setCityRiverEconomy(city,true);
        assert.strictEqual(water.geometry,original);
        assert(water.material instanceof T.MeshBasicMaterial);
        api.setCityRiverEconomy(city,false);
        assert.strictEqual(water.geometry,detailed);
        assert.strictEqual(water.material,shader);
    });

    it('lets a boat restored from Economy invalidate a mobile static-world snapshot',async()=>{
        const [T,{cacheStaticCityWorld,keepCityTransformLive}]=await Promise.all([
            import('three'),import(moduleUrl('city-static-world'))]);
        const city=new T.Group(), shore=new T.Group(), boat=new T.Group();
        shore.add(boat);city.add(shore);
        cacheStaticCityWorld(city);
        keepCityTransformLive(boat);
        boat.position.x=14;
        city.updateMatrixWorld();
        assert.equal(boat.matrixWorld.elements[12],14);
    });
});