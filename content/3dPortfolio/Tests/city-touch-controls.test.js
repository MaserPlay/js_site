const assert=require('node:assert/strict');
describe('Mobile city camera modes',()=>{
  let install,TOUCH;
  before(async()=>{({installCityTouchControls:install}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-touch-controls.mjs'));({TOUCH}=await import('three'));});
  const sample=()=>{
    const media=Object.assign(new EventTarget(),{matches:true}),controller={canInteractOverview:true};
    const button=mode=>Object.assign(new EventTarget(),{dataset:{touchMode:mode},attrs:{},setAttribute(key,value){this.attrs[key]=value;},getBoundingClientRect:()=>({left:0,top:0,right:160,bottom:56})});
    const switcher=button('rotate'),bar={hidden:true,querySelector:()=>switcher};
    const loading={dataset:{state:'loading'}},orbit={enabled:true,rotateSpeed:1,touches:{},mouseButtons:{unchanged:true}};
    let dialog=false,frame;
    const win=Object.assign(new EventTarget(),{matchMedia:()=>media,innerWidth:390,innerHeight:844});
    const doc={getElementById:id=>id==='city-touch-controls'?bar:loading,defaultView:win,querySelector:()=>dialog?{}:null};
    install(orbit,controller,doc,callback=>frame=callback);
    return {win,media,controller,switcher,bar,loading,orbit,frame:()=>frame(),dialog:value=>dialog=value};
  };
  it('defaults to one-finger orbit; optional pan stays single-finger and pinch never changes',()=>{
    const x=sample();assert.equal(x.orbit.touches.ONE,TOUCH.ROTATE);assert.equal(x.orbit.touches.TWO,TOUCH.DOLLY_PAN);
    assert.equal(x.switcher.dataset.touchMode,'rotate');assert.equal(x.switcher.attrs['aria-pressed'],'false');
    x.switcher.dispatchEvent(new Event('click'));assert.equal(x.orbit.touches.ONE,TOUCH.PAN);assert.equal(x.switcher.dataset.touchMode,'pan');assert.equal(x.switcher.attrs['aria-pressed'],'true');
    x.switcher.dispatchEvent(new Event('click'));assert.equal(x.orbit.touches.ONE,TOUCH.ROTATE);assert.equal(x.switcher.dataset.touchMode,'rotate');assert.equal(x.switcher.attrs['aria-pressed'],'false');assert(x.orbit.mouseButtons.unchanged);
  });
  it('switches on the first touch release, ignores the compatibility click and preserves keyboard activation',()=>{
    const x=sample();x.loading.dataset.state='ready';x.frame();
    const pointer=(type,props={})=>Object.assign(new Event(type),{pointerType:'touch',pointerId:1,isPrimary:true,button:0,clientX:50,clientY:25,...props});
    const click=detail=>Object.assign(new Event('click'),{detail});
    x.switcher.dispatchEvent(pointer('pointerdown'));
    x.switcher.dispatchEvent(pointer('pointerup'));
    assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
    x.switcher.dispatchEvent(click(1));assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
    x.switcher.dispatchEvent(pointer('pointerdown'));
    x.switcher.dispatchEvent(pointer('pointerup'));
    assert.equal(x.orbit.touches.ONE,TOUCH.ROTATE);
    x.switcher.dispatchEvent(click(1));assert.equal(x.orbit.touches.ONE,TOUCH.ROTATE);
    x.switcher.dispatchEvent(click(0));assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
    x.switcher.dispatchEvent(pointer('pointerdown'));
    x.switcher.dispatchEvent(pointer('pointermove',{clientX:90}));
    x.switcher.dispatchEvent(pointer('pointerup',{clientX:90}));
    x.switcher.dispatchEvent(click(1));assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
    x.switcher.dispatchEvent(pointer('pointerdown'));
    x.switcher.dispatchEvent(pointer('pointercancel'));
    x.switcher.dispatchEvent(click(1));assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
  });
  it('normalizes landscape rotation and retains desktop sensitivity',()=>{
    const x=sample();assert.equal(x.orbit.rotateSpeed,1);x.win.innerWidth=844;x.win.innerHeight=390;x.win.dispatchEvent(new Event('resize'));assert.equal(x.orbit.rotateSpeed,390/844);
    x.media.matches=false;x.media.dispatchEvent(new Event('change'));assert.equal(x.orbit.rotateSpeed,1);
  });
  it('hides during boot, interior, dialog and desktop, restores selected mode',()=>{
    const x=sample();assert(x.bar.hidden);x.loading.dataset.state='ready';x.frame();assert(!x.bar.hidden);
    x.switcher.dispatchEvent(new Event('click'));x.controller.canInteractOverview=false;x.frame();assert(x.bar.hidden);
    x.controller.canInteractOverview=true;x.dialog(true);x.frame();assert(x.bar.hidden);x.dialog(false);x.frame();assert(!x.bar.hidden);
    x.media.matches=false;x.media.dispatchEvent(new Event('change'));assert(x.bar.hidden);assert.equal(x.orbit.touches.ONE,TOUCH.ROTATE);
    x.media.matches=true;x.media.dispatchEvent(new Event('change'));assert(!x.bar.hidden);assert.equal(x.orbit.touches.ONE,TOUCH.PAN);
  });
});

describe('Collapsible camera and street guide',()=>{
  it('makes both hints keyboard-accessible and independently remembers state',()=>{
    const fs=require('node:fs'),vm=require('node:vm');
    const html=fs.readFileSync('content/3dPortfolio/index.ejs','utf8');
    const css=fs.readFileSync('content/3dPortfolio/Public/city.css','utf8');
    assert.equal((html.match(/<button[^>]+data-touch-mode=/g)||[]).length,1);
    assert.match(html,/<button[^>]+data-touch-mode="rotate"[^>]*>\s*<span class="city-touch-finger">/);
    assert.match(css,/#city-touch-controls button > \* \{ pointer-events: none; \}/);
    assert.match(css,/#city-camera-guide:not\(\[data-collapsed="true"\]\) #city-camera-guide-toggle\s*\{\s*inset:\s*0; width:\s*100%; height:\s*100%/);
    assert(/<button[^>]+id="city-walk-guide-toggle"[\s\S]*?<span id="city-walk-instructions"[\s\S]*?<\/span>[\s\S]*?<\/button>/.test(html));
    const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(x=>x[1].includes("const bindGuide ="))[1];
    const store=new Map(),nodes=new Map();
    for(const id of ['city-camera-guide','city-walk-hud'])nodes.set(id,{dataset:{}});
    for(const id of ['city-camera-guide-toggle','city-walk-guide-toggle'])nodes.set(id,Object.assign(new EventTarget(),{dataset:{openLabel:'Show',closeLabel:'Hide'},attrs:{},setAttribute(k,v){this.attrs[k]=v;}}));
    vm.runInNewContext(script,{document:{getElementById:id=>nodes.get(id)},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},matchMedia:()=>({matches:true})});
    const camera=nodes.get('city-camera-guide'),walk=nodes.get('city-walk-hud'),ct=nodes.get('city-camera-guide-toggle'),wt=nodes.get('city-walk-guide-toggle');
    assert.equal(camera.dataset.collapsed,'true');assert.equal(walk.dataset.collapsed,'true');
    ct.dispatchEvent(new Event('click'));assert.equal(camera.dataset.collapsed,'false');assert.equal(walk.dataset.collapsed,'true');assert.equal(ct.attrs['aria-expanded'],'true');
    wt.dispatchEvent(new Event('click'));assert.equal(walk.dataset.collapsed,'false');assert.equal(store.get('city-walk-guide-collapsed'),'false');
    ct.dispatchEvent(new Event('click'));assert.equal(camera.dataset.collapsed,'true');assert.equal(walk.dataset.collapsed,'false');
  });
});
