const assert = require('node:assert/strict');
const area = '../../../node_modules/.city-tests/content/3dPortfolio/Public/';
describe('City project URL navigation', () => {
    let install, urlFor, slug;
    before(async () => {
        ({ installCityProjectNavigation: install, buildCityNavigationUrl: urlFor,
            projectNavigationSlug: slug } = await import(area+'city-project-navigation.mjs'));
    });
    it('uses stable technical IDs, includes cafe and preserves unrelated URL options', () => {
        assert.equal(slug({ technical_name:'ArcadeGames', modelId:'building.avenue.02' }), 'arcadegames');
        assert.equal(slug({ modelId:'building.avenue.08' }), 'cafe');
        const withProject = urlFor('https://example.com/content/3dPortfolio/?debug=1&lang=ru#top','quickvox');
        assert.equal(withProject.href,'https://example.com/content/3dPortfolio/?debug=1&lang=ru&project=quickvox#top');
        assert.equal(urlFor(withProject.href).href, 'https://example.com/content/3dPortfolio/?debug=1&lang=ru#top');
    });
    it('restores deep links, local titles and history without pushing extra entries', async () => {
        const previous = {window:global.window,location:global.location,history:global.history,document:global.document};
        const writes = [], opens = [];
        const viewer = new EventTarget();
        const location = { href:'https://site.test/content/3dPortfolio/?debug=1&project=QuickVox' };
        const window = new EventTarget();
        const history = { replaceState: (_,__,url)=>{ writes.push(['replace',url.href]);location.href=url.href; },
            pushState: (_,__,url)=>{ writes.push(['push',url.href]); location.href=url.href; } };
        const document={ title:'City - JS MaserPlay\'s Projects', querySelector:()=>({dataset:{title:'Cafe (localized)'}}) };
        Object.assign(global,{window,location,history,document});
        let callback;
        const camera = { navigationRoomId:undefined, canInteractOverview:true, canInteractStreet:false,
            isOverview:true, photoOverlayOpen:false,
            onNavigationChange(listener){callback=listener;},
            leaveForNavigation(){this.navigationRoomId=undefined; this.canInteractOverview=false; callback(undefined,false);}
        };
        const project = (name,id) => ({ technical_name:name, modelId:id, open(){
            opens.push(name); camera.navigationRoomId=id;
            camera.canInteractOverview=false; callback(id,false); return true;
        } });
        const a=project('quickvox','q'), b=project('ArcadeGames','a'), cafe=project(undefined,'building.avenue.08');
        const tick=()=>viewer.dispatchEvent(new Event('beforeRender'));
        const pop=href=>{location.href=href;window.dispatchEvent(new Event('popstate'));};
        try {
            let resolveCatalog;
            const catalog = new Promise(resolve => resolveCatalog=resolve);
            install(viewer,camera,[a,b,cafe],catalog); tick();
            assert.equal(document.title,"QuickVox - JS MaserPlay's Projects");
            assert.deepEqual(opens,['quickvox']);
            assert.equal(new URL(location.href).searchParams.get('project'),'quickvox');
            assert.equal(writes.length,1,'only canonical casing change');
            pop('https://site.test/content/3dPortfolio/?debug=1');
            assert.equal(camera.navigationRoomId,undefined); tick();
            assert.equal(document.title,"City - JS MaserPlay's Projects");
            camera.canInteractOverview=true;
            pop('https://site.test/content/3dPortfolio/?debug=1&project=arcadegames');
            assert.deepEqual(opens,['quickvox','ArcadeGames']);
            assert.equal(document.title,"Arcade Games - JS MaserPlay's Projects");
            resolveCatalog([{technical_name:'ArcadeGames',name:'Localized Arcade'}, {technical_name:'quickvox',name:'QV (official)'}]);
            await catalog; await Promise.resolve();
            assert.equal(document.title,"Localized Arcade - JS MaserPlay's Projects");
            pop('https://site.test/content/3dPortfolio/?debug=1&project=quickvox');
            assert.equal(camera.navigationRoomId,undefined); tick();
            camera.canInteractOverview=true; tick();
            assert.deepEqual(opens,['quickvox','ArcadeGames','quickvox']);
            assert.equal(document.title,"QV (official) - JS MaserPlay's Projects");
            assert.equal(writes.length,1,'back/forward adds no entries');
            // Native UI exit + enter writes ordinary history entries.
            camera.navigationRoomId=undefined; callback(undefined,false);
            assert.equal(writes.at(-1)[0],'push'); assert(!new URL(location.href).searchParams.has('project'));
            a.open(); assert.equal(writes.at(-1)[0],'push');
            callback(undefined,true); assert.equal(writes.at(-1)[0],'replace');
            assert(!new URL(location.href).searchParams.has('project'));
            camera.navigationRoomId=undefined;camera.canInteractOverview=true;
            pop('https://site.test/content/3dPortfolio/?debug=1&project=not-a-project');
            assert(!new URL(location.href).searchParams.has('project'));
            assert.equal(document.title,"City - JS MaserPlay's Projects");
            pop('https://site.test/content/3dPortfolio/?debug=1&project=cafe');
            assert.equal(document.title,"Cafe (localized) - JS MaserPlay's Projects");
        } finally {
            for(const [k,v] of Object.entries(previous)){if(v===undefined) delete global[k]; else global[k]=v;}
        }
    });
});
