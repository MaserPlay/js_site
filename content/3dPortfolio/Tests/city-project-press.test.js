const assert = require('node:assert/strict');

describe('Pressing a project in the city overview', () => {
    let install;
    before(async () => {
        ({ installCityProjectPress:install } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-project-press.mjs'));
    });

    function sample() {
        const canvas = Object.assign(new EventTarget(), {ownerDocument:{defaultView:new EventTarget()}});
        let opened=0, clicked=0;
        install(canvas, event=>event.clientX<100 ? ()=>{opened++;return true;} : undefined);
        canvas.addEventListener('click',()=>clicked++);
        const send=(type,props={})=>canvas.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),
            {pointerId:1,isPrimary:true,button:0,buttons:1,clientX:40,clientY:40,pointerType:'touch'},props));
        return {send,opened:()=>opened,clicked:()=>clicked};
    }

    it('selects on press and commits a stable tap once, even after a long hold', async () => {
        const {send,opened,clicked}=sample();
        send('pointerdown',{pointerType:'mouse'});
        await new Promise(resolve=>setTimeout(resolve,260));
        assert.equal(opened(),0);
        send('pointerup');
        send('click');
        assert.equal(opened(),1);
        assert.equal(clicked(),0);
    });

    it('allows small sideways touch movement and quick taps', () => {
        const {send,opened}=sample();
        send('pointerdown');
        send('pointermove',{clientX:48,clientY:45});
        send('pointermove',{clientX:34});
        send('pointerup',{clientX:44});
        assert.equal(opened(),1);
    });

    it('does not open a project after a drag back, multi-touch, cancellation or pressing outside', async () => {
        const {send,opened}=sample();
        send('pointerdown');
        await new Promise(resolve=>setTimeout(resolve,300));
        send('pointermove',{clientX:65});
        send('pointerup');
        send('pointerdown');
        send('pointerdown',{pointerId:2,isPrimary:false});
        send('pointerup',{pointerId:2,isPrimary:false});
        send('pointerup');
        send('pointerdown');
        send('pointercancel');
        send('pointerdown',{clientX:120});
        send('pointerup');
        assert.equal(opened(),0);
    });
});
