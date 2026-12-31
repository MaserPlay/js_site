const assert=require('node:assert/strict');
describe('Static project zero-weight morph geometry',()=>{
    it('keeps original morph buffers and reactivates them before any nonzero pose',async()=>{
        const T=await import('three'),{ProjectZeroMorphGeometry}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-zero-morph.mjs');
        const full=new T.BoxGeometry();
        const target=new T.Float32BufferAttribute(Array.from({length:full.attributes.position.array.length},()=>.1),3);
        full.morphAttributes.position=[target];
        full.morphAttributes.normal=[target.clone()];full.morphTargetsRelative=true;
        const material=new T.MeshStandardMaterial({name:'QV / metal'}),mesh=new T.Mesh(full,material);
        mesh.morphTargetInfluences[0]=0;const root=new T.Group();root.add(mesh);
        const cache=new ProjectZeroMorphGeometry();cache.track(root);
        assert.notEqual(mesh.geometry,full);
        const plain=mesh.geometry;
        assert.equal(plain.attributes.position,full.attributes.position);
        assert.equal(plain.index,full.index);
        assert.deepEqual(plain.groups,full.groups);
        assert(plain.boundingBox.equals(full.boundingBox));assert(plain.boundingSphere.equals(full.boundingSphere));
        assert.equal(plain.morphAttributes.position,undefined);
        assert.equal(full.morphAttributes.position[0],target);
        assert.equal(cache.stats.estimatedTextureBytes,full.attributes.position.count*32);
        mesh.morphTargetInfluences[0]=.3;cache.update();assert.equal(mesh.geometry,full);
        mesh.morphTargetInfluences[0]=0;cache.update();assert.equal(mesh.geometry,plain);
    });
    it('excludes currently active morphs and late paving materials',async()=>{
        const T=await import('three'),{ProjectZeroMorphGeometry}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-zero-morph.mjs');
        const g=new T.BoxGeometry();g.morphAttributes.position=[g.attributes.position.clone()];
        const active=new T.Mesh(g,new T.MeshStandardMaterial());active.morphTargetInfluences[0]=.2;
        const paving=new T.Mesh(g,new T.MeshStandardMaterial({name:'City v09 / paving'}));
        const root=new T.Group();root.add(active,paving);const cache=new ProjectZeroMorphGeometry();cache.track(root);
        assert.equal(cache.stats.meshes,0);assert.equal(active.geometry,g);assert.equal(paving.geometry,g);
    });
});
