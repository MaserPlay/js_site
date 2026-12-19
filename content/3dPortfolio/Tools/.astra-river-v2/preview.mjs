import * as T from 'three';
import {GLTFLoader} from '/loaders/GLTFLoader.js';
import {NightLighting} from '/base/lighting.mjs';
import * as original from '/base/city-river-water.mjs';
const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,1,.04,500);
const renderer=new T.WebGLRenderer({antialias:true});
document.body.append(renderer.domElement);
const city=(await new GLTFLoader().loadAsync('/sample.glb')).scene;
scene.add(city);
const template=new T.Group(), lawns=[];
city.updateMatrixWorld(true);
city.traverse(o=>{
 if(o.isMesh&&o.material.userData.city_v20_grass)lawns.push([o,o.material]);
 if(o.isMesh&&o.material.name.endsWith('/ river_water')||/^River[ _]v23.*(Катер|яхта)$/.test(o.name)){
   const part=o.clone();o.matrixWorld.decompose(part.position,part.quaternion,part.scale);
   template.add(part);o.visible=false;
 }
});
if(!lawns.length||!template.children.length)throw Error('Не найдены материалы');
const lights=new NightLighting(scene,city,[]);
function river(api){
 const root=template.clone(),wave={lift:api.riverVertexLift};
 api.applyCityRiverWater(root,wave.lift?(...args)=>wave.lift(...args):undefined);
 const mesh=root.children.find(x=>x.material?.isShaderMaterial);
 if(!mesh?.geometry.attributes.riverBankCoordinate)throw Error('Нет сетки волн');
 return {root,mesh,api,wave};
}
const base=river(original);
let failed=-1,metrics='';
let next=base,grass=new Map(),mode=1,view=0,time=12,playing=false,version=0,keys=[],failure='',frame=0;
const buttons=[...document.querySelectorAll('button')],slider=document.querySelector('input'),label=document.querySelector('pre');
const angles=[
 [[-76,.43,23.9],[-72,-.52,0]],
 [[-72,34,17],[-72,0,17]],
 [[-27.4,1.03,-213.3],[-27.1,0,-215.2]],
 [[-25,10,-215.9],[-25,0,-216]]
];
renderer.debug.onShaderError=(gl,p,v,f)=>{failure=[gl.getProgramInfoLog(p),gl.getShaderInfoLog(v),gl.getShaderInfoLog(f)].join('\n')};
function draw(){
 const [eye,target]=angles[view];
 camera.up.set(0,view===1?0:1,view===1?-1:0);camera.position.set(...eye);camera.lookAt(...target);
 const w=mode?next:base;
 if(w.root.parent!==scene){scene.remove(base.root,next.root);scene.add(w.root)}
 for(const [o,m] of lawns)o.material=grass.has(m)?grass.get(m):m;
 w.api.updateCityRiverWater(w.root,camera,time,time);
 lights.update(new T.Vector3(...target),true);
 renderer.render(scene,camera);frame++;
 metrics='Вода  '+Math.min(w.mesh.geometry.drawRange.count,w.mesh.geometry.index.count)/3+' / '+w.mesh.geometry.index.count/3+' треуг.   ·   Газоны  '+lawns.length;
 if(!label.className)label.textContent='GLSL ✓   v'+version+'   ·   '+metrics;
 slider.value=time;document.querySelector('output').value=time.toFixed(2)+' с';
 buttons.forEach((b,i)=>b.classList.toggle('active',i===view||i===4+mode));
 buttons[6].textContent=playing?'Пауза':'Пуск';
}
function resize(){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);draw()}
onresize=resize;resize();
buttons.forEach((b,i)=>b.onclick=()=>{if(i<4)view=i;else if(i<6)mode=i-4;else playing=!playing;draw()});
slider.oninput=()=>{time=+slider.value;playing=false;draw()};
let stamp=performance.now();
function animate(now){if(playing){time=(time+(now-stamp)*.001)%180;draw()}stamp=now;requestAnimationFrame(animate)}
requestAnimationFrame(animate);
function dispose(w){
 if(w===base)return;
 w.mesh.geometry.dispose();w.mesh.material.dispose();
 w.root.children.filter(o=>o.isMesh&&o!==w.mesh&&!template.children.some(c=>c.geometry===o.geometry)).forEach(o=>{o.geometry.dispose();o.material.dispose()});
}
async function poll(){
 try{
 const s=await (await fetch('/state')).json();
 if(s.error)throw Error(s.error);
 if(s.rev===version||s.rev===failed)return;
 failed=s.rev;
 const q='?v='+s.rev,changed=i=>keys[i]!==s.keys[i];
 const rebuild=next===base||changed(2);
 const w=rebuild?river(await import('/water/city-river-water.mjs'+q)):next;
 const styles=changed(4)?new Map():grass;
 if(changed(4)){
   const {grassMaterial}=await import('/grass/city-grass.mjs'+q);
   for(const [,m] of lawns)if(!styles.has(m))styles.set(m,grassMaterial(m));
 }
 const prev=next,oldGrass=grass,oldMat=w.mesh.material,oldMode=mode,oldView=view;
 const oldLift=w.wave.lift;
 if(!rebuild&&[0,1,3].some(changed)){
   const updated=await import('/water/city-river-water.mjs'+q);
   const mat=oldMat.clone();mat.uniforms=oldMat.uniforms;mat.onBeforeRender=oldMat.onBeforeRender;
   mat.vertexShader=updated.vertexShader;mat.fragmentShader=updated.fragmentShader;
   w.wave.lift=updated.riverVertexLift;
   w.mesh.material=mat;
 }
 scene.remove(prev.root);next=w;grass=styles;mode=1;failure='';
 try{
   for(const i of [0,2]){view=i;draw();if(failure)throw Error(failure)}
 }catch(e){
   w.wave.lift=oldLift;scene.remove(w.root);next=prev;grass=oldGrass;
   if(w!==prev)dispose(w);
   if(w.mesh.material!==oldMat){w.mesh.material.dispose();w.mesh.material=oldMat}
   if(styles!==oldGrass)styles.forEach(m=>m.dispose());
   throw e;
 }finally{mode=oldMode;view=oldView;draw()}
 if(prev!==w)dispose(prev);
 if(w.mesh.material!==oldMat)oldMat.dispose();
 if(styles!==oldGrass)oldGrass.forEach(m=>m.dispose());
 keys=s.keys;version=s.rev;
 label.className='';label.textContent='GLSL ✓   v'+version+'   ·   '+metrics;
 }catch(e){label.className='bad';label.textContent='Сохранён рабочий вариант v'+version+'\n'+e}
 finally{setTimeout(poll,500)}
}
window.lab={draw,async measure(){
 view=1;mode=1;playing=false;
 for(let i=0;i<8;i++){await new Promise(requestAnimationFrame);time+=.016;draw()}
 const dt=[];let last=await new Promise(requestAnimationFrame);
 for(let i=0;i<40;i++){time+=.016;draw();const now=await new Promise(requestAnimationFrame);dt.push(now-last);last=now}
 dt.sort((a,b)=>a-b);
 return {msMedian:(dt[19]+dt[20])/2,msP95:dt[37],frames:dt.length,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,metrics,error:renderer.getContext().getError()};
},get info(){return {frame,version,time,mode,view,boats:next.root.children.map(o=>o.name),error:renderer.getContext().getError(),id:next.mesh.geometry.uuid}}};
poll();
