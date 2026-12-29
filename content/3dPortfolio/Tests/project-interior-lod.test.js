// ChatGPT-assisted: check actual exported bytes and the lazy entry lifecycle.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {join} = require('node:path');
const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles';
const sidecar = 'project-interiors-v1/';
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';

function glb(bytes) {
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    const length = bytes.readUInt32LE(12);
    return JSON.parse(bytes.toString('utf8', 20, 20 + length));
}
async function fromDisk(path) { return fs.readFile(join(pack, path)); }

describe('Project interior streaming', function () {
    this.timeout(15000);
    const sha = 'a'.repeat(64);
    const lava = {id:'building.avenue.03', technical_name:'lava', url:'buildings/EscapeFromLava.glb', sha256:sha};
    const pair = {sha256:sha, shell:'EscapeFromLava.shell.glb', interior:'EscapeFromLava.interior.glb'};
    async function setup(testPair, throwOnShell = false, model = lava, facade) {
        const { loadCityAssets } = await import(area + 'city-assets.mjs');
        const urls = [];
        const loaded = await loadCityAssets('pack', async url => {
            urls.push(url);
            if ((throwOnShell === true && url.endsWith('.shell.glb')) ||
                (typeof throwOnShell === 'string' && url.endsWith(throwOnShell))) throw Error('missing shell');
            const {Group} = await import('three');
            const scene = new Group();
            scene.name = url;
            return {url,scene};
        }, { deferInteriors:true, readJson: async url => url.endsWith('building-catalog.json')
            ? {models:[model]} : url.endsWith('manifest.json') ? {version:1,models:{[model.id]:testPair},facades:{[model.id]:facade}} : {} });
        return {building:loaded.projectModels[0], urls};
    }
    it('does not fetch an interior until it is explicitly requested', async () => {
        const {building, urls} = await setup(pair);
        assert.equal(building.model.url, 'pack/' + sidecar + pair.shell);
        assert(!urls.some(url => url.endsWith('.interior.glb') || url.endsWith('/' + lava.url)));
        assert.equal((await building.loadInterior()).url, 'pack/' + sidecar + pair.interior);
        assert.equal(urls.filter(url => url.endsWith('.interior.glb')).length, 1);
    });
    it('loads the approved distant preview without loading the room', async () => {
        const preview = 'EscapeFromLava.preview.glb';
        const { building, urls } = await setup({...pair, preview});
        assert.equal(building.model.scene.userData.windowPreview.name, 'pack/' + sidecar + preview);
        assert(!urls.some(url => url.endsWith('.interior.glb')));
        const missing = await setup({...pair, preview}, preview);
        assert.equal(missing.building.model.scene.userData.windowPreview, undefined);
        assert.equal(missing.building.model.url, 'pack/' + sidecar + pair.shell);
        const malformed = await setup({...pair, preview:'../bad.glb'});
        assert(!malformed.urls.some(url => url.endsWith('bad.glb')));
    });
    it('uses the original model for an absent, mismatched or untrusted sidecar', async () => {
        for (const bad of [undefined, {...pair,sha256:'b'.repeat(64)}, {...pair,shell:'../erased.glb'}]) {
            const {building, urls} = await setup(bad);
            assert.equal(building.model.url, 'pack/' + lava.url);
            assert.equal(building.loadInterior, undefined);
            assert(!urls.some(url => url.endsWith('.shell.glb')));
        }
    });
    it('prefers a vetted revision, keeps the full room lazy and falls back without mixing revisions', async () => {
        const revision = {id:'astra-r1',shell:'EscapeFromLava.astra-r1.shell.glb',interior:'EscapeFromLava.astra-r1.interior.glb'};
        const current = await setup({...pair,revision});
        assert.equal(current.building.model.url,'pack/'+sidecar+revision.shell);
        assert(!current.urls.some(url=>url.endsWith('interior.glb')));
        assert.equal((await current.building.loadInterior()).url,'pack/'+sidecar+revision.interior);
        const fallback = await setup({...pair,revision},revision.shell);
        assert.equal(fallback.building.model.url,'pack/'+sidecar+pair.shell);
        assert.equal((await fallback.building.loadInterior()).url,'pack/'+sidecar+pair.interior);
        const invalid = await setup({...pair,revision:{...revision,interior:'../wrong.glb'}});
        assert.equal(invalid.building.model.url,'pack/'+sidecar+pair.shell);
    });
    it('requests approved decor on entry only and skips it when the shell falls back', async () => {
        const revision = {id:'astra-r1',shell:'EscapeFromLava.astra-r1.shell.glb',
            interior:'EscapeFromLava.astra-r1.interior.glb',detail:'EscapeFromLava.detail.glb'};
        const current = await setup({...pair,revision});
        assert(!current.urls.some(url=>url.endsWith('interior.glb') || url.endsWith('detail.glb')));
        const interior = await current.building.loadInterior();
        assert.equal(interior.scene.children.length,1);
        assert.equal(interior.scene.children[0].name, 'pack/'+sidecar+revision.detail);
        assert.equal(interior.scene.children[0].userData.cityInteriorDetail,true);
        const fallback = await setup({...pair,revision},revision.shell);
        assert.equal((await fallback.building.loadInterior()).scene.children.length,0);
        const malformed = await setup({...pair,revision:{...revision,detail:'../fake.glb'}});
        assert.equal((await malformed.building.loadInterior()).scene.children.length,0);
        const missing = await setup({...pair,revision},revision.detail);
        assert.equal((await missing.building.loadInterior()).scene.children.length,0);
    });

    it('defers signs and only gives their loader to the matching shell', async () => {
        const revision = {id:'astra-r1',shell:'EscapeFromLava.astra-r1.shell.glb',interior:'EscapeFromLava.astra-r1.interior.glb'};
        const facade = {shell:revision.shell,shellSha256:'c'.repeat(64),file:'EscapeFromLava.sign.glb'};
        const current = await setup({...pair,revision},false,lava,facade);
        assert.equal(current.urls.filter(url=>url.endsWith('.sign.glb')).length,0);
        const sign = await current.building.loadFacade();
        assert.equal(sign.url,'pack/'+sidecar+facade.file);
        assert.equal((await setup({...pair,revision},revision.shell,lava,facade)).building.loadFacade,undefined);
        for (const bad of [{...facade,file:'../bad.glb'},{...facade,shellSha256:'wrong'},{...facade,shell:'some-other.glb'}]) {
            assert.equal((await setup({...pair,revision},false,lava,bad)).building.loadFacade,undefined);
        }
    });
    it('ships six audited overlays without introducing lights or replacing the shells', async function () {
        const { createHash } = require('node:crypto');
        const manifest = JSON.parse((await fromDisk(sidecar+'manifest.json')).toString());
        assert.equal(Object.keys(manifest.facades).length,6);
        for (const [id,sign] of Object.entries(manifest.facades)) {
            assert.equal(sign.shell,manifest.models[id].revision.shell);
            const shell = await fromDisk(sidecar+sign.shell);
            if (shell.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
            assert.equal(createHash('sha256').update(shell).digest('hex'),sign.shellSha256);
            const data = glb(await fromDisk(sidecar+sign.file));
            assert.ok(data.nodes.some(node=>node.extras?.stream_layer === 'facade-sign'));
            assert.ok(!data.extensions?.KHR_lights_punctual);
        }
    });
    it('never expands the picking and camera bounds when an overlay is mounted or repositioned', async () => {
        const [{ ProjectBuilding },T]=await Promise.all([import(area+'buildings.mjs'),import('three')]);
        const model=new T.Group();
        model.add(new T.Mesh(new T.BoxGeometry(2,2,2),new T.MeshBasicMaterial()));
        const art=new T.Group();
        const mesh=new T.Mesh(new T.BoxGeometry(4,4,4),new T.MeshBasicMaterial());
        mesh.position.z=20;
        mesh.castShadow=mesh.receiveShadow=true;
        art.add(mesh);
        let loads=0;
        const b=new ProjectBuilding(lava, model,()=>undefined,undefined,undefined,async()=>{loads++;return {scene:art};});
        const placement={position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1]};
        b.showProjectAt(placement);
        assert.deepEqual(b.boudingBox.max.toArray(),[1,1,1]);
        await b.addFacadeArtwork(()=>{});
        assert.equal(art.parent,model);
        assert.equal(mesh.castShadow,false);
        assert.equal(mesh.receiveShadow,false);
        b.showProjectAt({...placement,position:[4,0,1]});
        assert.deepEqual(b.boudingBox.max.toArray(),[5,1,2]);
        await b.addFacadeArtwork(()=>{});
        assert.equal(loads,1);
    });
    it('streams the final café without requiring a projects API identifier', async () => {
        const cafe = {...lava,id:'building.avenue.08',technical_name:null,url:'buildings/FinalContact.glb'};
        const split = {sha256:sha,shell:'FinalContact.shell.glb',interior:'FinalContact.interior.glb',detail:'FinalContact.detail.glb'};
        const current = await setup(split,false,cafe);
        assert.equal(current.building.model.url,'pack/'+sidecar+split.shell);
        assert(!current.urls.some(url=>url.endsWith('interior.glb') || url.endsWith('detail.glb')));
        assert.equal((await current.building.loadInterior()).scene.children.length,1);
        const absent = await setup(undefined,false,cafe);
        assert.equal(absent.building,undefined);
    });
    it('ships the Lava diorama and real screenshots only in its room, without invented reviews', async function () {
        const catalog = JSON.parse((await fromDisk('building-catalog.json')).toString());
        const manifest = JSON.parse((await fromDisk(sidecar+'manifest.json')).toString());
        const row = manifest.models[lava.id];
        const src = await fromDisk(catalog.models.find(x=>x.id===lava.id).url);
        if(src.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
        const shell = await fromDisk(sidecar+row.revision.shell), room = await fromDisk(sidecar+row.revision.interior);
        const outside = glb(shell), inside = glb(room);
        assert(shell.length < (await fromDisk(sidecar+row.shell)).length + 10000);
        assert(room.length < (await fromDisk(sidecar+row.interior)).length * .5);
        assert(!outside.images?.length && !outside.nodes.some(n=>n.extras?.media_for || n.name==='EFL_SunGate'));
        assert(inside.nodes.some(n=>n.name==='EFL_SunGate'));
        assert.equal(inside.nodes.filter(n=>n.extras?.media_for).length,6);
        assert.equal(inside.nodes.filter(n=>n.name?.startsWith('walk.03.')).length,3);
        assert.equal(inside.images.length,2);
        const image = (raw,json,n) => {
            const view = json.bufferViews[n.bufferView], start = 28+raw.readUInt32LE(12)+(view.byteOffset??0);
            return raw.subarray(start,start+view.byteLength);
        };
        const before = glb(src);
        for (const [i,n] of inside.images.entries()) {
            assert.equal(n.name,'actual_project_screenshot_'+(i+1));
            const input = before.images.find(entry=>entry.name==='screenshot_'+i+'.webp.002');
            assert.deepEqual(image(room,inside,n),image(src,before,input));
        }
        assert(inside.materials.filter(m=>m.name.startsWith('Display_review_03_')).every(m=>!m.pbrMetallicRoughness.baseColorTexture));
        assert(outside.meshes.every(m=>!m.name.includes('Sun gate')));
    });
    it('preserves the original export geometry except for audited QuickVox repairs and removed cafe plaques', async function () {
        const [{GLTFLoader}, three] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three')]);
        const original = { self:global.self, createImageBitmap:global.createImageBitmap };
        const split = JSON.parse((await fromDisk(sidecar+'manifest.json')).toString());
        const catalog = JSON.parse((await fromDisk('building-catalog.json')).toString());
        assert.equal(Object.keys(split.models).length,8);
        let fullBytes=0, shellBytes=0;
        try {
            global.self=global; global.createImageBitmap=async () => ({width:1,height:1,close(){}});
            const loader = new GLTFLoader();
            const parse = bytes => loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
            for (const row of catalog.models) {
                const marked = split.models[row.id]; assert.equal(marked.sha256,row.sha256);
                const full = await fromDisk(row.url);
                if (full.toString('utf8', 0, 40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
                const shell = await fromDisk(sidecar+marked.shell), room = await fromDisk(sidecar+marked.interior);
                const a=glb(full), b=glb(shell), c=glb(room);
                const signature = (doc,p) => [p.extras.sourceNode,doc.materials[p.material].name,
                    doc.accessors[p.attributes.POSITION].count,doc.accessors[p.indices].count].join('|');
                const signatures = doc => doc.meshes[0].primitives.map(p=>signature(doc,p));
                const actual = [...signatures(b),...signatures(c)];
                const expected = signatures(a);
                if (row.id === 'building.avenue.06') {
                    // The hanging foliage and heads were replaced; the rest still matches the source.
                    const removed = expected.filter(s => /faceted foliage\.(?:01[4-9]|0[2-3]\d|04[0-7])\|/.test(s));
                    assert.equal(removed.length, 34);
                    assert(removed.every(s => !actual.includes(s)));
                    const added = actual.filter(s => !expected.includes(s)).map(s => s.split('|')[0]);
                    assert.deepEqual(added.sort(), ['glazing reveals', 'indoor QV', 'indoor QV', 'indoor QV', 'indoor QV', 'planter bases']
                        .map((name, i) => i > 0 && i < 5 ? name + ' • ' + ['hair','leaf','leaflight','skin'][i - 1] : name)
                        .map(name => 'QV • ' + name).sort());
                    assert.deepEqual(actual.filter(s => expected.includes(s)).sort(), expected.filter(s => !removed.includes(s)).sort());
                    const preview = await fromDisk(sidecar+marked.preview);
                    assert(!glb(preview).extensions?.KHR_lights_punctual);
                    assert(!(new three.Box3().setFromObject((await parse(preview)).scene)).isEmpty());
                } else if (row.id === 'building.avenue.08') {
                    // Remove only the three former exterior contact plaques, including their trim.
                    const plaque = /^CP • (label |link_)(api|email|github)\|/;
                    assert.equal(expected.filter(s => plaque.test(s)).length, 12);
                    assert.deepEqual(actual.sort(),expected.filter(s => !plaque.test(s)).sort(),row.id);
                } else assert.deepEqual(actual.sort(),expected.sort(),row.id);
                assert(!b.nodes.some(n => n.extras?.city_kind === 'content_surface'));
                assert(c.nodes.some(n => n.extras?.city_role === 'entrance_in'));
                const [outside,inside]=await Promise.all([parse(shell),parse(room)]);
                const bounds=new three.Box3().setFromObject(outside.scene);
                assert(!bounds.isEmpty() && !new three.Box3().setFromObject(inside.scene).isEmpty(),row.id);
                assert(!b.images?.some(image => /screen|lava_crust/i.test(image.name ?? '')),row.id+' leaked an interior image');
                fullBytes+=full.length; shellBytes+=shell.length;
            }
        } finally {
            for(const [key,value] of Object.entries(original)) {
                if(value === undefined) delete global[key]; else global[key]=value;
            }
        }
        assert(shellBytes < fullBytes*.78);
    });
    it('ships eight independent decoration assets with the original project content untouched', async function () {
        const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
        const manifest = JSON.parse((await fromDisk(sidecar+'manifest.json')).toString());
        const catalog = JSON.parse((await fromDisk('building-catalog.json')).toString());
        const loader = new GLTFLoader();
        for (const [id,row] of Object.entries(manifest.models)) {
            const stem = catalog.models.find(model=>model.id===id).url.split('/').at(-1).slice(0,-4);
            const bytes = await fromDisk(sidecar+(row.revision?.detail??row.detail));
            if (bytes.toString('utf8',0,40).startsWith('version https://git-lfs.github.com/spec')) this.skip();
            const doc=glb(bytes);
            assert(!doc.images?.length && !doc.animations?.length,id);
            for (const mesh of doc.meshes) for (const primitive of mesh.primitives) {
                if (id === "building.avenue.08" && mesh.name === "CafeCaseGlass") {
                    assert.equal(doc.materials[primitive.material].alphaMode, "BLEND");
                } else if (id === "building.avenue.08" && doc.nodes.some(node =>
                    node.extras?.web_role === "final-contact-links" && doc.nodes.some(surface =>
                        surface.name === node.extras.surface_name && doc.meshes[surface.mesh] === mesh))) {
                    assert(Number.isInteger(primitive.attributes.TEXCOORD_0), "Live contact panel needs its own UVs");
                } else assert(Number.isInteger(primitive.attributes.COLOR_0), id + " " + mesh.name);
            }
            const asset=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
            const nodes=asset.scene.children.filter(o=>o.userData.web_role==='interior-detail');
            assert.equal(nodes.length, id.endsWith('.04')||id.endsWith('.06')?2:1, stem);
            assert(nodes.every(o=>o.userData.building_id===id && o.userData.collision===false &&
                o.position.lengthSq()===0 && o.scale.x===1 && o.scale.y===1 && o.scale.z===1),stem);
            asset.scene.traverse(o=>assert(!o.userData.media_for && !o.isLight,stem));
        }
    });
    it('layers the window preview over the incoming detail without replacing materials or facade', async () => {
        const [T,{prepareInteriorHandoff,interiorApproachBlend}]=await Promise.all([
            import('three'), import(area+'project-interior-handoff.mjs'),
        ]);
        const facade=new T.Group(), preview=new T.Group(), room=new T.Group();
        facade.add(preview,room);
        const proxy=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
        const solid=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());
        const glass=new T.Mesh(new T.BoxGeometry(),new T.MeshPhysicalMaterial({transparent:true,opacity:.45}));
        solid.castShadow=true;
        preview.add(proxy); room.add(solid,glass);
        const handoff=prepareInteriorHandoff(room,preview);
        handoff.update(0);
        assert.equal(room.visible,false);
        assert.equal(proxy.material.opacity,1);
        assert.equal(solid.material.alphaHash,true);
        assert.equal(solid.material.transparent,false);
        assert.equal(glass.material.alphaHash,false);
        const blend=interiorApproachBlend(60,55,.8);
        assert(blend > 0 && blend < 1);
        handoff.update(blend);
        assert(room.visible && preview.visible && facade.visible);
        assert(solid.material.opacity > 0 && solid.material.opacity < 1);
        assert(proxy.material.opacity < 1 && proxy.material.opacity > 0);
        assert(glass.material.opacity > 0 && glass.material.opacity < .45);
        assert.equal(solid.castShadow,false);
        handoff.update(interiorApproachBlend(60,55,.93));
        assert(room.visible && !preview.visible);
        assert.equal(solid.castShadow,true);
        assert.equal(glass.material.opacity,.45);
        handoff.update(0);
        handoff.restorePreview();
        assert(!room.visible && preview.visible);
        assert.equal(proxy.material.opacity,1);
    });
    it('loads entirely before a single flight; cancels cleanly and reverses the blend', async () => {
        const [T,{CityCameraController}]=await Promise.all([import('three'),import(area+'camera.mjs')]);
        const original=global.window; global.window=new EventTarget();
        const canvas=Object.assign(new EventTarget(),{style:{}});
        const back=Object.assign(new EventTarget(),{hidden:true});
        const cam=new T.PerspectiveCamera();
        const orbit=Object.assign(new EventTarget(),{target:new T.Vector3(),object:cam.clone(),enabled:true,update(){}});
        const controller=new CityCameraController(cam,orbit,canvas,back);
        const waiting=()=>new Promise(resolve=>setImmediate(resolve));
        const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
        const points=[new T.Vector3(0,0,-1),new T.Vector3(0,0,-3),new T.Vector3(0,0,-5)];
        const pointer=(type,x=0,y=0)=>Object.assign(new Event(type),{pointerId:9,clientX:x,clientY:y,pointerType:'mouse'});
        const nav=[];
        controller.onNavigationChange((id,failed)=>nav.push({id,failed}));
        const blend=[], released=[];
        const prepare=name=>({update:value=>blend.push(value),release:()=>released.push(name)});
        try {
            cam.position.z=orbit.object.position.z=60;
            const slow=deferred();
            let signal, attempts=0;
            assert(controller.enterBuildingWhenReady(...points,s=>{signal=s;attempts++;return slow.promise;},assert.fail,lava.id));
            assert(controller.enterBuildingWhenReady(...points,()=>{assert.fail('duplicate request must not prepare again');},assert.fail,lava.id));
            await waiting();
            assert.equal(attempts,1);
            assert.equal(controller.navigationRoomId,lava.id);
            assert(!back.hidden && orbit.enabled && controller.canInteractOverview);
            for (let i=0;i<4;i++) {
                controller.update(20);
                assert.equal(cam.position.z,60,'no approach (or reverse flight) while downloading');
            }
            assert.deepEqual(blend,[]);
            back.dispatchEvent(new Event('click'));
            assert(signal.aborted);
            assert(back.hidden && controller.canInteractOverview);
            slow.resolve(prepare('cancelled'));await waiting();
            controller.update(20);
            assert.equal(cam.position.z,60);
            assert.deepEqual(released,['cancelled']);
            assert.equal(controller.navigationRoomId,undefined);

            // A long, ready visit flies straight in, exactly once, from the
            // currently displayed camera pose.
            const ready=deferred();
            assert(controller.enterBuildingWhenReady(...points,()=>ready.promise,assert.fail,lava.id));
            await waiting();
            canvas.dispatchEvent(pointer('pointerdown'));
            ready.resolve(prepare('long'));await waiting();
            controller.update(.2);
            assert.equal(cam.position.z,60,'ready room must not interrupt an active pointer');
            global.window.dispatchEvent(pointer('pointerup'));
            controller.update(0);
            let previous=cam.position.z;
            for(let i=0;i<25;i++){
                controller.update(.1);
                assert(cam.position.z<=previous+1e-6,'flight never retreats after readiness');
                previous=cam.position.z;
            }
            assert.equal(controller.interiorBuildingId,lava.id);
            assert.equal(blend.at(-1),1);
            controller.leaveForNavigation();controller.update(20);
            assert(controller.isOverview && orbit.enabled);
            assert.equal(blend.at(-1),0);
            assert.deepEqual(released,['cancelled','long']);

            // Explicit interruption of a real, ready approach still reverses the
            // existing material blend smoothly.
            cam.position.z=orbit.object.position.z=0;
            assert(controller.enterBuildingWhenReady(...points,async()=>prepare('partial'),assert.fail,lava.id));
            await waiting();
            controller.update(.3);
            const partial=blend.at(-1);
            assert(partial>0 && partial<1);
            back.dispatchEvent(new Event('click'));
            controller.update(0);
            assert.equal(blend.at(-1),partial,'reversal has no visual jump');
            controller.update(2);
            assert(controller.isOverview);
            assert.equal(blend.at(-1),0);
            assert.deepEqual(released,['cancelled','long','partial']);

            // A deliberate camera drag while waiting means the visitor wants
            // to browse, not get whisked into a previously selected room.
            cam.position.z=orbit.object.position.z=60;
            const drag=deferred();
            let dragSignal;
            assert(controller.enterBuildingWhenReady(...points,s=>{dragSignal=s;return drag.promise;},assert.fail,lava.id));
            await waiting();
            canvas.dispatchEvent(pointer('pointerdown'));
            drag.resolve(prepare('dragged'));await waiting();
            canvas.dispatchEvent(pointer('pointermove',40,0));
            orbit.object.position.z=75;
            global.window.dispatchEvent(pointer('pointerup',40,0));
            controller.update(.1);controller.update(20);
            assert(dragSignal.aborted);
            assert.equal(controller.navigationRoomId,undefined);
            assert.equal(cam.position.z,75);
            assert.deepEqual(released,['cancelled','long','partial','dragged']);

            // Selecting another building while the first is downloading must
            // abort the older ticket and discard late resources, never callbacks.
            const old=deferred();
            let oldSignal, oldReady=0;
            const another='building.avenue.04';
            assert(controller.enterBuildingWhenReady(...points,s=>{
                oldSignal=s;controller.onRoomReady(lava.id,()=>oldReady++,s);return old.promise;
            },assert.fail,lava.id));
            await waiting();
            assert(controller.enterBuildingWhenReady(...points,async()=>prepare('new'),assert.fail,another));
            assert(oldSignal.aborted);
            await waiting();controller.update(20);
            assert.equal(controller.interiorBuildingId,another);
            old.resolve(prepare('stale'));await waiting();
            assert.equal(oldReady,0);
            assert.equal(controller.interiorBuildingId,another);
            assert(released.includes('stale'));
            controller.leaveForNavigation();controller.update(20);
            assert(released.includes('new'));

            // Scrolling or a stale surveyed route cancels without moving.
            const zoom=deferred();
            assert(controller.enterBuildingWhenReady(...points,()=>zoom.promise,assert.fail,lava.id));
            await waiting();canvas.dispatchEvent(new Event('wheel'));
            zoom.resolve(prepare('zoom'));await waiting();
            controller.update(20);
            assert(controller.canInteractOverview&&!controller.navigationRoomId);
            assert(released.includes('zoom'));
            assert(controller.enterBuildingWhenReady(...points,async()=>prepare('outdated'),assert.fail,lava.id,()=>false));
            await waiting();controller.update(20);
            assert(controller.canInteractOverview&&!controller.navigationRoomId);
            assert(released.includes('outdated'));
            assert(nav.some(event=>event.id===undefined&&event.failed),'stale route clears navigation');

            const offline=deferred();
            let failed=0;
            assert(controller.enterBuildingWhenReady(...points,()=>offline.promise,()=>failed++,lava.id));
            await waiting();
            const startZ=cam.position.z;
            offline.reject(Error('offline'));await waiting();
            controller.update(20);
            assert.equal(failed,1);
            assert.equal(cam.position.z,startZ);
            assert(controller.canInteractOverview&&!controller.navigationRoomId);

            // A later fresh selection works normally after cancellation/failure.
            assert(controller.enterBuildingWhenReady(...points,async()=>prepare('last'),assert.fail,lava.id));
            await waiting();controller.update(20);
            assert.equal(controller.interiorBuildingId,lava.id);
        } finally { if(original===undefined) delete global.window; else global.window=original; }
    });
});
