const assert=require('node:assert/strict');
describe('Visible sorting busy state',()=>{
    it('preserves the authored fallback notice after startup and does not auto-reorder',async()=>{
        const old={document:global.document,location:global.location,window:global.window};
        class El extends EventTarget{constructor(){super();this.disabled=false;this.dataset={};this.textContent='';this.valueAsNumber=0;}setAttribute(){}querySelector(){return null;}}
        const slider=new El(),direction=new El(),status=new El(),label=new El(),steps={options:[{label:'Created'}]};
        const elements={'#city-project-sort':slider,'#city-project-sort-direction':direction,'#city-project-sort-status':status,'#city-project-sort-label':label,'#city-project-sort-steps':steps};
        global.document={documentElement:{lang:'en'},querySelector:s=>elements[s]??null,getElementById:()=>null};
        global.location={search:''};global.window={matchMedia:()=>({matches:false})};
        const viewer=new EventTarget();viewer.getContext=()=>({cameraController:{canInteractOverview:true}});
        let planned=0,loads=0;
        const swap={active:false,startupActive:true,plan(){planned++;return false;},start(){throw Error('not requested');},advance(){return false;}};
        try{
            const {installProjectParcelSwap}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-swap.mjs');
            installProjectParcelSwap(viewer,swap,()=>{},()=>true,()=>{},false,async()=>{loads++;return[]},'authored');
            assert(slider.disabled);
            swap.startupActive=false;viewer.dispatchEvent(Object.assign(new Event('loop'),{realDelta:.15}));
            assert.match(status.textContent,/authored order/);
            assert.equal(planned,0);assert.equal(loads,0);assert(!slider.disabled);
        }finally{Object.assign(global,old);}
    });
    it('locks during catalogue loading, pedestrians and motion, ignores rapid input, and unlocks on settle or timeout',async()=>{
        const previous={document:global.document,location:global.location,window:global.window,fetch:global.fetch};
        class El extends EventTarget {
            constructor(){super();this.disabled=false;this.dataset={};this.textContent='';this.valueAsNumber=0;this.attrs={};}
            setAttribute(k,v){this.attrs[k]=v;}
            querySelector(){return null;}
        }
        const slider=new El(),direction=new El(),status=new El(),label=new El(),steps={options:[{label:'Created'},{label:'Updated'},{label:'Name'}]};
        const elements={'#city-project-sort':slider,'#city-project-sort-direction':direction,'#city-project-sort-status':status,'#city-project-sort-label':label,'#city-project-sort-steps':steps};
        global.document={documentElement:{lang:'en'},querySelector:s=>elements[s]??null,getElementById:()=>null};
        global.location={search:''};
        global.window={matchMedia:()=>({matches:false})};
        let resolver,fetches=0,cleared=false,finish=false,cancels=0,settled=0;
        let cached;const loadCatalog=()=>cached??(cached=new Promise(r=>{fetches++;resolver=r;}));
        const viewer=new EventTarget();viewer.getContext=()=>({cameraController:{canInteractOverview:true}});
        const orders=[];
        const swap={active:false,startupActive:true,plan(order){orders.push(order);return true;},start(){this.active=true;return true;},advance(){if(this.active&&finish){this.active=false;finish=false;return true;}return false;}};
        const tick=(n=1)=>{for(let i=0;i<n;i++)viewer.dispatchEvent(Object.assign(new Event('loop'),{realDelta:.15}));};
        const click=()=>direction.dispatchEvent(new Event('click'));
        const flush=()=>new Promise(r=>setImmediate(r));
        try{
            const {installProjectParcelSwap}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-parcel-swap.mjs');
            installProjectParcelSwap(viewer,swap,()=>settled++,()=>cleared,()=>cancels++,true,loadCatalog);
            assert(slider.disabled&&direction.disabled);
            assert.match(status.textContent,/Preparing project/);
            swap.startupActive=false;tick();assert(!direction.disabled);assert.equal(status.textContent,'');
            click();await flush();
            assert(slider.disabled&&direction.disabled);
            assert.match(status.textContent,/Loading project catalogue/);
            click();slider.valueAsNumber=2;slider.dispatchEvent(new Event('change'));
            assert.equal(fetches,1);
            assert.equal(direction.attrs['aria-pressed'],'false');
            slider.valueAsNumber=0;
            resolver([{technical_name:'new',name:'New',created:'2026-01-01'},{technical_name:'old',name:'Old',created:'2025-01-01'}]);
            await flush();await flush();
            assert(slider.disabled&&direction.disabled);
            assert.match(status.textContent,/Waiting for pedestrians/);
            assert.deepEqual(orders,[['old','new']]);
            click();assert.equal(direction.attrs['aria-pressed'],'false');
            cleared=true;tick();assert(swap.active&&direction.disabled);
            assert.match(status.textContent,/Rearranging the city/);
            click();finish=true;tick();assert(!direction.disabled&&!slider.disabled);
            assert.equal(settled,1);assert.equal(status.textContent,'');
            click();await flush();await flush();assert(swap.active&&direction.disabled);
            assert.deepEqual(orders,[['old','new'],['new','old']]);assert.equal(fetches,1);
            finish=true;tick();assert(!direction.disabled);
            cleared=false;click();await flush();await flush();
            assert(direction.disabled);tick(150);assert(!direction.disabled);
            assert.match(status.textContent,/walkway is busy/);
            assert(cancels>0);
        }finally{Object.assign(global,previous);}
    });
});
