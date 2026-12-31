// CPU-only comparison using the real audited meshopt GLBs and Three.js loader.
// Run after: npx tsc -p tsconfig.json --outDir node_modules/.city-tests
// Usage: node content/3dPortfolio/Tools/profile-city-geometry.mjs [desktop|mobile|all]
// No window, network, real texture decode or GPU rendering. These are geometry
// traversal/culling, transfer size and candidate draw measurements, not FPS.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
const rootDir=fileURLToPath(new URL('../../../',import.meta.url));
const moduleDir=new URL('../../../node_modules/.city-tests/content/3dPortfolio/Public/',import.meta.url);
const mod=name=>import(new URL(name+'.mjs',moduleDir).href);
const [{StaticCityBatches},{cityInitialChunks},{cityPaletteAlternates},{dimBackgroundBuildings},{applyCityGrass},
       {CityFogCulling},{setCityFogCenter},{CityFoliageLOD}]=await Promise.all([
  mod('static-city-batches'),mod('city-chunks'),mod('city-palette-chunks'),mod('city-building-light'),
  mod('city-grass'),mod('city-fog-culling'),mod('city-fog'),mod('city-foliage-lod')
]);
const dir=join(rootDir,'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/astra-stage1/chunks-v3');
const manifest=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8')),alternates=cityPaletteAlternates(manifest,async()=>{});
// GLTFLoader still decodes all real mesh data; the image dimensions are stubs
// because the visibility pass does not sample textures.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{constructor(type,init){Object.assign(this,init);this.type=type}};
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function load(file,sha){
  const bytes=await readFile(join(dir,file));
  if(sha&&createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('Unexpected asset bytes: '+file);
  return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')).scene;
}
function prepare(root,mobile,optimized,totals){
  dimBackgroundBuildings(root);applyCityGrass(root);
  const {stats}=new StaticCityBatches(root,mobile,mobile?48:24,optimized);
  for(const key of Object.keys(stats))totals[key]+=stats[key];
}
function count(root,frustum){
  let visits=0,draws=0,triangles=0;
  function walk(o){
    visits++;if(!o.visible)return;
    if(o.isMesh&&(!o.frustumCulled||o.intersectsFrustum(frustum))){
      draws++;
      triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
    }
    for(const child of o.children)walk(child);
  }
  walk(root);return {visits,draws,triangles};
}
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const requested=process.argv[2]??'all';
if(!['desktop','mobile','all'].includes(requested))throw Error('Use desktop, mobile or all');
const results=[];
for(const mode of ['desktop','mobile']){
  if(requested!=='all'&&requested!==mode)continue;
  const mobile=mode==='mobile',aspect=mobile?390/844:16/9,far=mobile?124:138;
  const initial=cityInitialChunks(manifest,aspect,75),full=cityInitialChunks(manifest,aspect,far);
  const camera=new T.PerspectiveCamera(75,aspect,.1,1000),focus=new T.Vector3(0,2,-20);
  camera.position.set(0,22,12);camera.lookAt(focus);camera.updateMatrixWorld(true);
  setCityFogCenter(camera,focus);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const optimized of [false,true]){
    const totals={sources:0,instances:0,prunedGroups:0,skippedChildren:0};
    const core=await load('city-core.lawn.glb');let gzip=0;
    const fileFor=chunk=>optimized&&alternates.has(chunk.id)?alternates.get(chunk.id).file:chunk;
    for(const chunk of initial){
      const file=fileFor(chunk);gzip+=file.gzipBytes;
      const model=await load(file.file,file.sha256);core.add(...model.children.slice());
    }
    prepare(core,mobile,optimized,totals);
    for(const chunk of full.filter(c=>!initial.includes(c))){
      const file=fileFor(chunk);gzip+=file.gzipBytes;
      const model=await load(file.file,file.sha256);prepare(model,mobile,optimized,totals);core.add(model);
    }
    core.updateMatrixWorld(true);const culling=new CityFogCulling();culling.trackStatic(core);culling.setView(camera,far);
    let result;const times=[];
    for(let sample=0;sample<8;sample++){
      const start=performance.now();
      for(let run=0;run<1000;run++)result=count(core,frustum);
      if(sample>0)times.push((performance.now()-start)/1000);
    }
    const measurement={mode,optimized,initialChunks:initial.length,residentChunks:full.length,
      chunkGzipBytes:gzip,batches:totals,...result,traversalMedianMs:median(times),traversalSamplesMs:times};
    if(mobile&&optimized){
      const lod=new CityFoliageLOD(async()=>{});lod.track(core);await lod.pending;await Promise.resolve();
      measurement.foliage=[];
      for(const [height,fog] of [[760,124],[549,87],[422,71]]){
        culling.setView(camera,fog);lod.update(camera,height,false,0);const before=count(core,frustum);
        lod.update(camera,height,true,1);const after=count(core,frustum);
        measurement.foliage.push({height,fog,before:before.triangles,after:after.triangles,...lod.profile()});
      }
    }
    results.push(measurement);console.log(JSON.stringify(measurement));
  }
}