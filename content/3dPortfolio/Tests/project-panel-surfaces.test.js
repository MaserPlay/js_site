// Regression: baked offline contain must not be applied twice to an interactive wall.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const area='../../../node_modules/.city-tests/content/3dPortfolio/Public/';
const pack='content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1/';

describe('Project panel texture quality and shape',()=>{
    it('does not resample the native landscape image into a small thumbnail at close range',async()=>{
        const {exhibitTexturePixels,exhibitBody}=await import(area+'project-panel-surfaces.mjs');
        const {fittedImage}=await import(area+'project-exhibits.mjs');
        const frame={width:4.7,height:2.64416};
        assert.deepEqual(exhibitTexturePixels(frame),{width:800,height:450});
        const px=exhibitTexturePixels(frame,{width:1422,height:800},true);
        const areaFit=fittedImage(1422,800,px.width,px.height*exhibitBody);
        assert(px.width>=1422&&px.width<=2048);
        assert(areaFit.w>=1420&&areaFit.h>=799);
        assert(Math.abs(areaFit.w/areaFit.h-1422/800)<1e-8);
        const portrait=exhibitTexturePixels({width:1.15,height:2.96},{width:368,height:818},true);
        assert(portrait.height>800&&portrait.height<=2048&&portrait.width<600);
    });

    it('restores width of actual narrow default photos in QuickVox and FenesyyySupport from the GLBs',async()=>{
        const [{GLTFLoader},{openExhibitFrame}] = await Promise.all([
            import('three/addons/loaders/GLTFLoader.js'),import(area+'project-panel-surfaces.mjs')]);
        const original={self:global.self,createImageBitmap:global.createImageBitmap};
        global.self=global;global.createImageBitmap=async()=>({width:1,height:1,close(){}});
        try {
            for(const [name,axes] of [
                ['QuickVox',[['frame_06_03','z',1.6,.92],['frame_06_06','x',.48,.27004]]],
                ['FenesyyySupport',[['frame_04_03','x',2.8,1.58]]],
            ]) {
                const b=await fs.readFile(pack+name+'.astra-r1.interior.glb');
                const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
                for (const [part,axis,w,h] of axes) {
                    const mesh=scene.getObjectByName(part), scale=mesh.scale[axis];
                    assert(scale<.3,part);
                    const frame=openExhibitFrame(mesh);
                    assert(frame&&Math.abs(frame.width-w)<.001&&Math.abs(frame.height-h)<.001,part);
                    assert.equal(mesh.scale[axis],1);
                    frame.restore();
                    assert.equal(mesh.scale[axis],scale);
                }
            }
        } finally {
            if(original.self===undefined) delete global.self; else global.self=original.self;
            if(original.createImageBitmap===undefined) delete global.createImageBitmap; else global.createImageBitmap=original.createImageBitmap;
        }
    });
});

