// Validate the real certified leaf geometry and viewport threshold without a GPU.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const modules='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
describe('Optional distant foliage geometry',()=>{
    it('uses a conservative physical pixel threshold, hysteresis, and never LODs nearby leaves',async()=>{
        const {foregroundLeafLOD:f}=await import(modules+'city-foliage-lod.mjs');
        assert.equal(f(20,.05,400,false),false);
        assert.equal(f(60,.05,400,false),true);
        assert.equal(f(35,.05,400,false),false);
        assert.equal(f(35,.05,400,true),true);
        assert.equal(f(60,.05,1000,true),false);
    });
    it('matches a real source mesh, preserves original attributes, and restores full geometry',async()=>{
        const T=await import('three'),{MeshoptDecoder}=await import('meshoptimizer');
        await MeshoptDecoder.ready;
        const {CityFoliageLOD,foliageGeometryHash}=await import(modules+'city-foliage-lod.mjs'),{foliageLodData}=await import(modules+'city-foliage-lod-data.mjs');
        const keys=new Set(foliageLodData.map(x=>x.hash)),dir=path.resolve(__dirname,'../Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3');
        let chosen;
        for(const file of ['city-core.lawn.glb',...fs.readdirSync(dir).filter(x=>/^city-chunk-\d+\.glb$/.test(x))]){
            const b=fs.readFileSync(path.join(dir,file)),n=b.readUInt32LE(12),g=JSON.parse(b.toString('utf8',20,20+n)),bin=b.subarray(28+n),cache=new Map();
            const read=(id)=>{const a=g.accessors[id],v=g.bufferViews[a.bufferView],e=v.extensions?.EXT_meshopt_compression;let raw=cache.get(a.bufferView);
                if(!raw){if(e){raw=Buffer.alloc(e.count*e.byteStride);MeshoptDecoder.decodeGltfBuffer(raw,e.count,e.byteStride,bin.subarray(e.byteOffset??0,(e.byteOffset??0)+e.byteLength),e.mode,e.filter??'NONE')}else raw=bin.subarray(v.byteOffset??0,(v.byteOffset??0)+v.byteLength);cache.set(a.bufferView,raw)}
                const n=a.type==='VEC3'?3:1,size={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[a.componentType],s=v.byteStride??e?.byteStride??(n*size),z=a.byteOffset??0;
                const values=a.type==='SCALAR'?new Uint32Array(a.count):new Float32Array(a.count*n);
                for(let i=0;i<a.count;i++)for(let j=0;j<n;j++){const off=z+i*s+j*size;values[i*n+j]=a.componentType===5126?raw.readFloatLE(off):a.componentType===5120?Math.max(-1,raw.readInt8(off)/127):a.componentType===5122?Math.max(-1,raw.readInt16LE(off)/32767):a.componentType===5123?raw.readUInt16LE(off):a.componentType===5125?raw.readUInt32LE(off):raw.readUInt8(off)}
                return values;
            };
            for(const m of g.meshes)for(const p of m.primitives){
                const mat=g.materials[p.material];if(!/\/\s*(?:road_leaf_\d+|river_leaf_\d+)$/i.test(mat?.name??'')||p.indices===undefined||!p.attributes.NORMAL)continue;
                const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(read(p.attributes.POSITION),3));
                geo.setAttribute('normal',new T.BufferAttribute(read(p.attributes.NORMAL),3));geo.setIndex(new T.BufferAttribute(read(p.indices),1));
                const hash=await foliageGeometryHash(geo);
                if(keys.has(hash)){chosen={geo,mat};break}
            }
            if(chosen)break;
        }
        assert(chosen,'actual certified source geometry found');
        const material=new T.MeshStandardMaterial();material.name=chosen.mat.name;
        const mesh=new T.InstancedMesh(chosen.geo,material,1);mesh.name='Leaf (tile instances)';mesh.setMatrixAt(0,new T.Matrix4());
        const root=new T.Group();root.add(mesh);const lod=new CityFoliageLOD(async()=>{});lod.track(root);
        await lod.pending;await Promise.resolve();
        assert.equal(lod.profile().eligible,1);
        const camera=new T.PerspectiveCamera(75,1,.1,1000);camera.position.set(0,0,1000);
        lod.update(camera,650,true,0);
        assert.notEqual(mesh.geometry,chosen.geo);
        assert.equal(mesh.geometry.getAttribute('position'),chosen.geo.getAttribute('position'));
        assert.equal(mesh.geometry.getAttribute('normal'),chosen.geo.getAttribute('normal'));
        assert(mesh.geometry.index.count<chosen.geo.index.count);
        camera.position.set(0,0,2);lod.update(camera,650,true,10);
        assert.equal(mesh.geometry,chosen.geo);
        camera.position.set(0,0,1000);lod.update(camera,650,true,20);
        assert.notEqual(mesh.geometry,chosen.geo);
        camera.lookAt(0,0,2000);lod.update(camera,650,true,21);
        assert.equal(mesh.geometry,chosen.geo,'camera rotation must invalidate a projected-depth decision');
        camera.lookAt(0,0,0);lod.update(camera,650,true,22);
        assert.notEqual(mesh.geometry,chosen.geo);
        lod.update(camera,650,false,23);assert.equal(mesh.geometry,chosen.geo);
    });
});