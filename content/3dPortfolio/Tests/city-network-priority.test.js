const assert=require('node:assert/strict');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const area='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
describe('Foreground city network priorities',()=>{
    let Priority;
    before(async()=>{({CityBackgroundPriority:Priority}=await import(area+'city-network-priority.mjs'));});
    it('blocks background until city/project phase settles, preempts and retries one binary job',async()=>{
        const p=new Priority(),events=[];
        let attempts=0,release;
        const first=p.runAbortable(signal=>new Promise((resolve,reject)=>{
            events.push('binary');attempts++;release=resolve;
            signal.addEventListener('abort',()=>{events.push('abort');reject(signal.reason)},{once:true});
        }));
        const second=p.run(async()=>{events.push('module');return 2;});
        assert.deepEqual(events,[]);
        p.setPermissions(true,false);await tick();assert.deepEqual(events,['binary']);
        p.setPermissions(false,false);await tick();
        assert.deepEqual(events,['binary','abort']);assert.equal(p.profile().queued,2);
        // An explicitly requested room bypasses the optional lane.
        await Promise.resolve().then(()=>events.push('selected room'));
        assert.equal(attempts,1);p.setPermissions(true,false);await tick();assert.equal(attempts,2);
        release(1);assert.equal(await first,1);assert.equal(await second,2);
        assert.deepEqual(events,['binary','abort','selected room','binary','module']);
    });
    it('only starts current near coverage when requested; preempted chunks are reconsidered rather than queued',async()=>{
        const p=new Priority(),events=[];
        assert.equal(p.tryStartChunk(async()=>events.push('distant'),false),false);
        p.setPermissions(false,true);
        assert.equal(p.tryStartChunk(async signal=>{events.push('near');await new Promise(r=>signal.addEventListener('abort',r,{once:true}));events.push('stopped');},true),true);
        await tick();p.setPermissions(false,false);await tick();
        assert.deepEqual(events,['near','stopped']);assert.equal(p.profile().queued,0);
        p.setPermissions(true,true);assert.equal(p.tryStartChunk(async()=>events.push('new current view'),true),true);
        await tick();assert.deepEqual(events,['near','stopped','new current view']);
    });
    it('allows one nonabortable small operation to finish but prevents follow-up until foreground completes',async()=>{
        const p=new Priority(),events=[];let finish;
        p.setPermissions(true,false);
        const a=p.run(()=>new Promise(r=>{events.push(1);finish=r;}));
        const b=p.run(async()=>events.push(2));
        await tick();p.setPermissions(false,false);finish();await a;await tick();
        assert.deepEqual(events,[1]);p.setPermissions(true,false);await b;assert.deepEqual(events,[1,2]);
    });
    it('holds eager fallback facades until essential city assets, and defers all certified lots including cafe',async()=>{
        const fs=require('node:fs'),pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
        const read=file=>JSON.parse(fs.readFileSync(pack+file,'utf8'));
        const [T,{loadCityAssets}]=await Promise.all([import('three'),import(area+'city-assets.mjs')]);
        const events=[],priority=new Priority();let finishCore;
        const model=()=>({scene:new T.Group()});
        const readJson=async url=>url.endsWith('building-catalog.json')?read('building-catalog.json'):
            url.endsWith('building-placements.json')?read('building-placements.json'):
            url.endsWith('shell-bounds.json')?read('project-interiors-v1/shell-bounds.json'):
            url.endsWith('manifest.json')?read('project-interiors-v1/manifest.json'):{};
        const pending=loadCityAssets('pack',async url=>{
            events.push(url);if(url.endsWith('city.glb'))return new Promise(r=>finishCore=()=>r(model()));return model();
        },{priority,deferInteriors:true,emergeProjects:true,deferVisuals:true,deferTraffic:true,readJson});
        await tick();assert.deepEqual(events,['pack/city.glb']);finishCore();
        const loaded=await pending;
        assert.equal(loaded.projectModels.length,8);assert(loaded.projectModels.every(p=>p.loadExterior&&p.localBounds));
        assert.deepEqual(events,['pack/city.glb']);
        const selected=loaded.projectModels.find(p=>p.data.id==='building.avenue.01');
        await selected.loadExterior();assert(events.some(url=>url.endsWith('AppAi.shell.glb')));
        assert(!events.some(url=>url.endsWith('FinalContact.shell.glb')));
        await Promise.all(loaded.projectModels.filter(p=>p!==selected).map(p=>p.loadExterior()));
        assert.equal(events.filter(url=>url.endsWith('.shell.glb')).length,8);
    });
    it('cancels obsolete facade prefetch without marking it failed, and promotes the selected facade without a duplicate',async()=>{
        const [T,{ProjectBuilding}]=await Promise.all([import('three'),import(area+'buildings.mjs')]);
        const model={id:'building.avenue.01',technical_name:'appai'};
        const root=new T.Group(),loads=[];
        const project=new ProjectBuilding(model,root,()=>{},undefined,undefined,undefined,undefined,(_,signal)=>new Promise((resolve,reject)=>{
            loads.push({signal,resolve});signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        }));
        const stale=project.ensureExterior(undefined,true),stopped=assert.rejects(stale,error=>error.name==='AbortError');
        await tick();project.cancelExteriorPrefetch();await stopped;
        assert(project.canPrefetchExterior);assert.equal(project.exteriorSettled,false);
        const prefetch=project.ensureExterior(undefined,true);await tick();assert.equal(loads.length,2);
        const selected=project.ensureExterior();project.cancelExteriorPrefetch();
        assert.equal(loads[1].signal.aborted,false);
        loads[1].resolve({scene:new T.Group()});await Promise.all([prefetch,selected]);
        assert.equal(loads.length,2);assert(project.exteriorSettled);
    });
    it('preempts a loading nearby chunk without marking it permanently failed, then recomputes demand',async()=>{
        const [T,{CityChunkStream,CityChunkNetwork}]=await Promise.all([import('three'),import(area+'city-chunks.mjs')]);
        const chunk={id:'near',file:'near.glb',bytes:1,gzipBytes:1,sha256:'a'.repeat(64),entries:[{bounds:[0,0,0,1,1,1],colliders:[]}]};
        const far={...chunk,id:'far',file:'far.glb',entries:[{bounds:[75,0,75,76,1,76],colliders:[]}]};
        const calls=[];
        const stream=new CityChunkStream({chunks:[chunk,far]},n=>n,async()=>({scene:new T.Group()}),new CityChunkNetwork({downlink:10}),undefined,(url,signal)=>new Promise((resolve,reject)=>{
            calls.push({url,signal,resolve});signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        }));
        const p=new Priority();p.setPermissions(false,true);
        const update=()=>stream.update(0,0,138,()=>{},()=>true,{nearOnly:true,start:(job,urgent)=>p.tryStartChunk(job,urgent)});
        update();await tick();assert.equal(calls[0].url,'near.glb');p.setPermissions(false,false);await tick();
        assert.deepEqual(stream.profile(),{loaded:[],loading:[],failed:[]});
        p.setPermissions(false,true);update();await tick();assert.equal(calls.length,2);calls[1].resolve({scene:new T.Group()});await tick();
        assert.deepEqual(stream.profile().loaded,['near']);update();await tick();assert.equal(calls.length,2,'far chunk remains deferred');
    });

    it('starts only one idle interior, retains selected warm and cancels unrelated warm on navigation',async()=>{
        const p=new Priority(),events=[];let release,signal;
        const warm=async s=>{signal=s;events.push('warm');await new Promise(r=>{release=r;s.addEventListener('abort',r,{once:true});});};
        assert.equal(p.tryStartInterior('a',warm),false);p.setPermissions(true,false);
        assert.equal(p.tryStartInterior('a',warm),true);assert.equal(p.tryStartInterior('b',warm),false);await tick();
        p.setPermissions(false,false,'a');p.pauseInteriors('a');assert.equal(signal.aborted,false);
        p.setPermissions(false,false,'b');assert.equal(signal.aborted,true);await tick();
        p.setPermissions(true,false);assert.equal(p.tryStartInterior('b',warm),true);await tick();release();await tick();
        assert.deepEqual(events,['warm','warm']);
    });
    it('interleaves a waiting idle room after two background jobs, retaining the single transfer lane',async()=>{
        const p=new Priority(),events=[],releases=[];
        const background=i=>p.run(()=>new Promise(resolve=>{events.push('background'+i);releases.push(resolve);}));
        const jobs=[background(1),background(2),background(3)];p.setPermissions(true,false);await tick();
        assert.equal(p.tryStartInterior('a',async()=>events.push('room')),true);
        assert.deepEqual(events,['background1']);releases.shift()();await tick();assert.deepEqual(events,['background1','background2']);
        releases.shift()();await tick();assert.deepEqual(events,['background1','background2','room','background3']);
        releases.shift()();await Promise.all(jobs);
    });});
