const assert = require('node:assert/strict');

describe('City loading screen', () => {
    let cityStartupScreen;
    before(async () => {
        ({ cityStartupScreen } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-startup-screen.mjs'));
    });

    function sample() {
        const node = () => ({ dataset: {state:'loading'}, attrs:{}, setAttribute(k,v){ this.attrs[k]=v; } });
        const overlay = node(), canvas = node();
        const screen = cityStartupScreen({ getElementById: id => id === 'canvas' ? canvas : overlay });
        return { overlay, canvas, screen };
    }

    it('releases the page at once after the first frame and keeps it released', () => {
        const { overlay, canvas, screen } = sample();
        assert.equal(overlay.dataset.state, 'loading');
        screen.reveal();
        assert.equal(overlay.dataset.state, 'ready');
        assert.equal(canvas.attrs['aria-busy'], 'false');
        assert.equal(overlay.attrs['aria-hidden'], 'true');
        screen.fail();
        assert.equal(overlay.dataset.state, 'ready');
    });

    it('keeps the reload option accessible on startup failure', () => {
        const { overlay, canvas, screen } = sample();
        screen.fail();
        assert.equal(overlay.dataset.state, 'error');
        assert.equal(canvas.attrs['aria-busy'], 'false');
        assert.equal(overlay.attrs['aria-hidden'], undefined);
        screen.reveal();
        assert.equal(overlay.dataset.state, 'error');
    });
    it('shows a real completed/total count, clears determinate values on phase changes, and ignores late progress after settle',()=>{
        const meter={hasAttribute(k){return Object.hasOwn(this,k)},removeAttribute(k){delete this[k]}};const copy={textContent:''},count={textContent:''};
        const overlay={dataset:{state:'loading',metadata:'Metadata',models:'Models',prepare:'Prepare'},setAttribute(){},querySelector(s){return s==='progress'?meter:s==='[data-loading-copy]'?copy:count;}};
        const screen=cityStartupScreen({getElementById:id=>id==='city-loading'?overlay:null});
        screen.report({phase:'metadata'});assert.equal(copy.textContent,'Metadata');assert.equal(meter.value,undefined);
        screen.report({phase:'models',completed:2,total:5});assert.equal(meter.value,2);assert.equal(meter.max,5);assert.equal(count.textContent,'2 / 5');
        screen.report({phase:'prepare'});assert.equal(meter.value,undefined);assert.equal(count.textContent,'');assert.equal(copy.textContent,'Prepare');
        screen.reveal();screen.report({phase:'models',completed:0,total:5});assert.equal(copy.textContent,'Prepare');assert.equal(meter.value,undefined);
    });
    it('counts settled project shells, hides while a selected room loads, and resumes without false increments',async()=>{
        const {cityGalleryProgress}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-startup-screen.mjs');
        const meter={hasAttribute(k){return Object.hasOwn(this,k)},removeAttribute(k){delete this[k]}};const count={textContent:''},failed={textContent:''};
        const panel={hidden:true,dataset:{failed:'unavailable'},querySelector(s){return s==='progress'?meter:s==='[data-gallery-count]'?count:failed;}};
        const show=cityGalleryProgress({getElementById:()=>panel});
        show(8,0,false);assert.equal(panel.hidden,false);assert.equal(meter.value,0);assert.equal(count.textContent,'0 / 8');
        show(8,2,false);assert.equal(count.textContent,'2 / 8');show(8,2,true);assert.equal(panel.hidden,true);
        show(8,2,false);assert.equal(panel.hidden,false);assert.equal(meter.value,2);
        show(8,3,false,1);assert.equal(failed.textContent,'1 unavailable');
        show(8,8,false,1);assert.equal(panel.hidden,true);
    });    it('does not write unchanged progress attributes or text again',async()=>{
        const {writeCityProgress}=await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-startup-screen.mjs');
        let max=1,value,details='',writes=0,hasValue=false;
        const meter={get max(){return max},set max(n){max=n;writes++},get value(){return value},set value(n){value=n;hasValue=true;writes++},hasAttribute(){return hasValue},removeAttribute(){hasValue=false;writes++}};
        const label={get textContent(){return details},set textContent(v){details=v;writes++}};
        writeCityProgress(meter,label,2,8);assert.equal(writes,3);
        writeCityProgress(meter,label,2,8);assert.equal(writes,3);
        writeCityProgress(meter,label,3,8);assert.equal(writes,5);
        writeCityProgress(meter,label);assert.equal(writes,7);
        writeCityProgress(meter,label);assert.equal(writes,7);
    });});
