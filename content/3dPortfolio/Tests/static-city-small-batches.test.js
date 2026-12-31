const assert=require('node:assert/strict');
const url='../../../node_modules/.city-tests/content/3dPortfolio/Public/static-city-small-batches.mjs';
describe('Exact tiny city infrastructure batches',()=>{
    let T,mergeSmallCityBatches,smallCityBatchesEnabled;
    before(async()=>{T=await import('three');({mergeSmallCityBatches,smallCityBatchesEnabled}=await import(url));});
    it('requires a certified collision proxy and leaves a diagnostic rollback',()=>{
        for(const [query,mobile,proxy,expected] of [['',true,true,true],['',false,true,false],['',true,false,false],
            ['city-small-batches=0',true,true,false],['city-small-batches=1',false,true,true],['city-small-batches=1',true,false,false]])
            assert.equal(smallCityBatchesEnabled(query,mobile,proxy),expected);
    });
    it('preserves UVs, triangle winding and world positions/normals with original nodes retained',()=>{
        const city=new T.Group();city.position.set(12,2,-4);city.rotation.y=.31;city.scale.set(1.2,1.1,.9);
        const parent=new T.Group();parent.position.set(1,0,2);parent.rotation.y=-.3;city.add(parent);
        const material=new T.MeshStandardMaterial({name:'Mobility / apron / road_sidewalk',map:new T.Texture()});
        const originals=Array.from({length:4},(_,i)=>{
            const geometry=new T.BoxGeometry(1,1,1);geometry.clearGroups();const m=new T.Mesh(geometry,material);
            m.position.set(2+i*2,1,2);m.rotation.set(.1,.2*i,.1);m.scale.set(1+i*.05,.8,1.2);
            parent.add(m);return m;
        });
        city.updateWorldMatrix(true,true);
        const oldMatrices=originals.map(x=>x.matrixWorld.clone());
        const result=mergeSmallCityBatches(city);
        assert.deepEqual(result,{sources:4,batches:1,vertices:96,indices:144});
        const merged=city.getObjectByName('Static tiny infrastructure batches').children[0];
        city.updateWorldMatrix(true,true);
        assert.equal(merged.material,material);
        const combined=merged.geometry,mp=combined.attributes.position,mn=combined.attributes.normal,uv=combined.attributes.uv;
        const v=new T.Vector3(),w=new T.Vector3(),normalOriginal=new T.Matrix3(),normalMerged=new T.Matrix3().getNormalMatrix(merged.matrixWorld);
        let offset=0,indexOffset=0;
        for(let k=0;k<originals.length;k++){
            const source=originals[k],g=source.geometry;
            assert.equal(source.visible,false);assert.equal(source.parent,parent);
            assert(source.matrixWorld.equals(oldMatrices[k]));
            normalOriginal.getNormalMatrix(source.matrixWorld);
            for(let i=0;i<g.attributes.position.count;i++){
                v.fromBufferAttribute(g.attributes.position,i).applyMatrix4(source.matrixWorld);
                w.fromBufferAttribute(mp,offset+i).applyMatrix4(merged.matrixWorld);
                assert(v.distanceTo(w)<1e-5);
                v.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(normalOriginal);
                w.fromBufferAttribute(mn,offset+i).applyNormalMatrix(normalMerged);
                assert(v.distanceTo(w)<1e-5);
                assert.equal(g.attributes.uv.getX(i),uv.getX(offset+i));
                assert.equal(g.attributes.uv.getY(i),uv.getY(offset+i));
            }
            for(let i=0;i<g.index.count;i++)assert.equal(combined.index.getX(indexOffset+i),g.index.getX(i)+offset);
            offset+=g.attributes.position.count;indexOffset+=g.index.count;
        }
        // The authored surfaces remain raycastable after the visual merge.
        const ray=new T.Raycaster(originals[0].getWorldPosition(new T.Vector3()).add(new T.Vector3(0,5,0)),new T.Vector3(0,-1,0));
        assert(ray.intersectObject(originals[0],false).length>0);
    });
    it('does not touch signal lenses, lift machinery, hidden or animated/custom materials, or distinct material identity',()=>{
        const city=new T.Group();
        const geometry=new T.BoxGeometry(1,1,1);geometry.clearGroups();
        const same=new T.MeshStandardMaterial({name:'Y55 / housing'});
        const matching=[new T.Mesh(geometry,same),new T.Mesh(geometry,same)];
        const lens=new T.Mesh(geometry,new T.MeshStandardMaterial({name:'Y55 / lens',emissive:0xff0000}));
        const lift=new T.Mesh(geometry,new T.MeshStandardMaterial({name:'v18 / brushed lift steel'}));
        const distinct=new T.Mesh(geometry,same.clone());
        const custom=new T.Mesh(geometry,same.clone());custom.material.onBeforeCompile=()=>{};
        const negative=new T.Mesh(geometry,same);negative.scale.x=-1;
        const hidden=new T.Mesh(geometry,same);hidden.visible=false;
        const hooked=new T.Mesh(geometry,same);hooked.onBeforeRender=()=>{};
        city.add(...matching,lens,lift,distinct,custom,negative,hidden,hooked);
        const stats=mergeSmallCityBatches(city);
        assert.equal(stats.sources,2);assert.equal(stats.batches,1);
        assert(matching.every(m=>!m.visible));
        assert([lens,lift,distinct,custom,negative,hooked].every(m=>m.visible));
        assert.equal(hidden.visible,false);
    });
});
