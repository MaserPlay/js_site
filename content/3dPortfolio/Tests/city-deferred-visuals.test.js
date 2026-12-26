const assert=require('node:assert/strict');
const fs=require('node:fs');
const area='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/';
const read=file=>JSON.parse(fs.readFileSync(pack+file,'utf8'));
const catalog=read('building-catalog.json'), placements=read('building-placements.json');
const split=read('project-interiors-v1/manifest.json');
describe('Deferred city visual layers',function(){
    this.timeout(15000);
    it('retains all project shells before first frame but defers optional scenery and paving',async()=>{
        const [T,{loadCityAssets}]=await Promise.all([import('three'),import(area+'city-assets.mjs')]);
        const urls=[];let paving=0;
        const load=async url=>{urls.push(url);return {scene:new T.Group()};};
        const result=await loadCityAssets('pack',load,{deferInteriors:true,deferVisuals:true,disableTraffic:true,
            readJson:async url=>url.endsWith('building-catalog.json')?catalog:url.endsWith('building-placements.json')?placements:
                url.endsWith('manifest.json')?split:url.endsWith('road-network.json')?read('road-network.json'):{},
            loadPaving:async()=>{paving++;return new Map();}});
        assert(urls.includes('pack/city.glb'));assert.equal(paving,0);
        assert.equal(result.projectModels.length,8);
        assert.equal(urls.filter(p=>p.endsWith('.shell.glb')).length,8);
        assert(urls.some(p=>p.endsWith('QuickVox.preview.glb')));
        assert(!urls.some(p=>p.endsWith('north-gardens.glb')||p.endsWith('arrival.glb')));
        assert(!urls.some(p=>p.endsWith('.interior.glb')));
        const saved=global.document;global.document={};
        try{
            let gardens=0,arrival=0;
            result.loadOptionalVisuals({gardens:()=>gardens++,arrival:()=>arrival++,maps:()=>{}});
            result.loadOptionalVisuals({gardens:()=>gardens++,arrival:()=>arrival++,maps:()=>{}});
            await new Promise(resolve=>setImmediate(resolve));
            assert.equal(gardens,1);assert.equal(arrival,1);assert.equal(paving,1);
        }finally{if(saved===undefined)delete global.document;else global.document=saved;}
    });
    it('streams surveyed project shells only when lift emergence is enabled, retaining the cafe',async()=>{
        const [T,{loadCityAssets},{ProjectBuilding}]=await Promise.all([import('three'),import(area+'city-assets.mjs'),import(area+'buildings.mjs')]);
        const metadata=read('project-interiors-v1/shell-bounds.json'),urls=[];
        const load=async url=>{urls.push(url);return {scene:new T.Group()};};
        const result=await loadCityAssets('pack',load,{deferInteriors:true,emergeProjects:true,disableTraffic:true,
            readJson:async url=>url.endsWith('building-catalog.json')?catalog:url.endsWith('building-placements.json')?placements:
                url.endsWith('shell-bounds.json')?metadata:url.endsWith('manifest.json')?split:{}});
        assert.deepEqual(urls.filter(p=>p.endsWith('.shell.glb')),['pack/project-interiors-v1/FinalContact.shell.glb']);
        const first=result.projectModels.find(p=>p.data.technical_name),placement=placements.buildings.find(p=>p.modelId===first.data.id);
        const project=new ProjectBuilding(first.data,first.model.scene,()=>{},first.loadInterior,undefined,first.loadFacade,first.localBounds,first.loadExterior);
        project.showProjectAt(placement);const final=project.boudingBox.clone();
        let settle;project.onExteriorMount(()=>new Promise(r=>settle=r));
        assert.equal(project.exteriorSettled,false);
        let resolved=false;const loading=project.ensureExterior().then(()=>resolved=true);const same=project.ensureExterior();
        await new Promise(r=>setImmediate(r));assert.equal(resolved,false);assert.equal(urls.filter(p=>p.endsWith('.shell.glb')).length,2);
        project.setEmergenceOffset(-12);assert(project.boudingBox.equals(final));assert.equal(project.exteriorRoot.position.y,placement.position[1]);
        project.setEmergenceOffset(0);settle();await Promise.all([loading,same]);assert(resolved);assert.equal(project.exteriorRoot.children.length,1);
        assert.equal(project.exteriorSettled,true);
        const failed=new ProjectBuilding(first.data,new T.Group(),()=>{},undefined,undefined,undefined,first.localBounds,async()=>{throw Error('offline')});
        assert.equal(failed.exteriorSettled,false);
        await assert.rejects(failed.ensureExterior(),/offline/);
        assert.equal(failed.exteriorSettled,true,'a failed facade cannot block all optional traffic');
        assert.equal(failed.canPrefetchExterior,false);
    });
    it('upgrades flat paving after first frame without dropping a lift shader hook',async()=>{
        const [T,{applyCityPavingPalette}]=await Promise.all([import('three'),import(area+'city-paving.mjs')]);
        const root=new T.Group(), material=new T.MeshStandardMaterial();material.name='City v09 \u2022 pedestrian stone';
        const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material);root.add(mesh);
        applyCityPavingPalette(root);assert.equal(material.userData.cityFlatPaving,true);
        material.onBeforeCompile=()=>{};material.customProgramCacheKey=()=> 'lift';
        const map=new T.Texture();applyCityPavingPalette(root,undefined,new Map([[material.name,map]]));
        assert.equal(mesh.material.map,map);assert.equal(mesh.material.customProgramCacheKey(),'lift');
        assert.equal(mesh.material.onBeforeCompile,material.onBeforeCompile);assert(mesh.geometry.hasAttribute('uv3'));
    });
});
