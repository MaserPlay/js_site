// Checks the actual city shell bytes, not a fixture with idealized window geometry.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/project-interiors-v1';
const documented = {
    AppAi: ['01', [-4.3,.26,-3.40],[4.3,3.35,3.45]],
    ArcadeGames: ['02', [-3.9,.20,-3.40],[3.9,3.40,3.42]],
    FenesyyySupport: ['04', [-7.95,.10,-12.95],[7.95,7.75,-.10]],
    GamesM2023: ['05', [-4.6,.26,-3.5],[4.6,3.39,3.5]],
    QuickVox: ['06', [-6.65,.05,-10.65],[6.65,6.35,-.32]],
    FinalContact: ['08', [-6,.06,-6.5],[6,3.2,-.01]],
    TelegramBot: ['07', [-4.2,.26,-3.55],[4.2,3.49,3.65]],
};
describe('Low-detail interiors seen through windows', function () {
    this.timeout(15000);
    it('uses one untextured, non-shadowing silhouette batch per real surveyed window shell', async function () {
        const [T,{GLTFLoader},{makeProjectWindowPreview}] = await Promise.all([
            import('three'),import('three/addons/loaders/GLTFLoader.js'),
            import('../../../node_modules/.city-tests/content/3dPortfolio/Public/project-window-preview.mjs'),
        ]);
        const oldSelf=global.self, oldBitmap=global.createImageBitmap;
        global.self=global; global.createImageBitmap=async()=>({width:1,height:1,close(){}});
        const loader=new GLTFLoader();
        try {
            for(const [name,[id,min,max]] of Object.entries(documented)) {
                const bytes=await fs.readFile(join(pack,name+'.shell.glb'));
                if(bytes.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
                const model=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
                const preview=makeProjectWindowPreview('building.avenue.'+id,model.scene);
                assert(preview,name);
                const [mesh]=preview.children;
                assert.equal(preview.children.length,1);
                assert(mesh.isInstancedMesh);
                assert(mesh.material.isMeshBasicMaterial);
                assert(!mesh.material.map && !mesh.castShadow && !mesh.receiveShadow);
                assert(mesh.count <= 30, name+' is not a cheap batch');
                const colors=Array.from({length:mesh.count}, (_,i)=>{
                    const color=new T.Color();
                    mesh.getColorAt(i,color);
                    return color;
                });
                const luma=c=>.2126*c.r+.7152*c.g+.0722*c.b;
                const brightest=colors.reduce((max,color)=>luma(color)>luma(max)?color:max);
                if (name==='FenesyyySupport') {
                    assert(luma(brightest) < .16, 'cool window accents should stay dim at night');
                    assert(brightest.b > brightest.r && colors.every(c=>luma(c)<=.16));
                } else {
                    assert(luma(brightest)>.55 && brightest.r>brightest.b,'other facades retain warm accents');
                }
                const tight=new T.Box3(new T.Vector3(...min),new T.Vector3(...max));
                const matrix=new T.Matrix4(), bounds=new T.Box3();
                mesh.geometry.computeBoundingBox();
                for(let i=0;i<mesh.count;i++) {
                    mesh.getMatrixAt(i,matrix);
                    bounds.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
                    assert(tight.clone().expandByScalar(.001).containsBox(bounds), name+' can protrude outside its room');
                }
                assert.equal(makeProjectWindowPreview('building.avenue.03',model.scene),undefined);
            }
            assert.equal(makeProjectWindowPreview('building.avenue.04',new T.Group()),undefined);
        } finally {
            if(oldSelf===undefined) delete global.self; else global.self=oldSelf;
            if(oldBitmap===undefined) delete global.createImageBitmap; else global.createImageBitmap=oldBitmap;
        }
    });
});
