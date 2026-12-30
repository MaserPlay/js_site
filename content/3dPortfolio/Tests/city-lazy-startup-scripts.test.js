const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ts = require('typescript');

const dir = path.resolve('node_modules', process.env.CITY_TEST_BUILD ?? '.city-tests', 'content/3dPortfolio/Public');
const moduleUrl = name => pathToFileURL(path.join(dir,name + '.mjs')).href;
function graph(roots) {
    const visited = new Set();
    function walk(name) {
        if (visited.has(name)) return;
        visited.add(name);
        const source = ts.createSourceFile(name, fs.readFileSync(path.join(dir,name),'utf8'),
            ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
        source.forEachChild(node => {
            if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
                node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) &&
                node.moduleSpecifier.text.startsWith('./')) {
                walk(node.moduleSpecifier.text.substring(2));
            }
        });
    }
    roots.forEach(walk);
    return visited;
}

describe('City startup module graph', () => {
    it('does not put debug, optional street controls, late billboards or legacy scooter repairs on the ordinary startup path', () => {
        // scene.mjs is imported dynamically but awaited before the first complete frame.
        const startup = graph(['index.mjs','scene.mjs','city-early-load.mjs']);
        for (const optional of [
            'debug','scene-diagnostics','city-street-walk-input','city-billboards','city-billboard-view',
            'scooter-models','scooter-fit','scooter-rider-pose',
            'scooter-arm-geometry','scooter-leg-geometry','scooter-wheel-geometry',
            'project-exhibits','project-info','project-panel-surfaces','project-exhibit-paths','final-contact-links',
        ]) assert(!startup.has(optional+'.mjs'), optional+' was loaded eagerly');
        assert(startup.has('city-project-shell-data.mjs'));
        assert(graph(['project-exhibits.mjs']).has('project-panel-surfaces.mjs'));
        assert(startup.has('street-crowd.mjs'));
        assert(startup.has('scooter-prepared.mjs'));
        const deferred = graph(['scooter-models.mjs']);
        for (const optional of ['scooter-arm-geometry','scooter-leg-geometry','scooter-wheel-geometry']) {
            assert(deferred.has(optional+'.mjs'), 'legacy fallback lost '+optional);
        }
    });

    it('validates already authored Blender scooter models without runtime geometry repair', async () => {
        const [T, { preparedScooterPrototype }] = await Promise.all([
            import('three'), import(moduleUrl('scooter-prepared')),
        ]);
        const scene = new T.Group(), model = new T.Group();
        model.userData.web_id = 'scooter.6';
        model.userData.web_forward_axis = '+Z';
        for (const name of ['Vehicle','Person']) {
            const branch = new T.Group();
            branch.name = name;
            branch.add(new T.Mesh(new T.BoxGeometry()));
            model.add(branch);
        }
        scene.add(model);
        assert.strictEqual(preparedScooterPrototype(scene,6),model);
        assert.throws(() => preparedScooterPrototype(scene,7), /Incomplete Blender scooter/);
        model.children[1].clear();
        assert.throws(() => preparedScooterPrototype(scene,6), /Incomplete Blender scooter/);
    });

    it('defers legacy scooter creation until visuals are requested, preserving the old model fallback', async () => {
        const [T, { StreetCrowd }] = await Promise.all([import('three'),import(moduleUrl('street-crowd'))]);
        const city = new T.Group();
        for (const name of ['vehicle','person','helmet']) {
            const part = new T.Group();
            part.name = 'RIDER_v15_\u2022_scooter_6_\u2022_'+name;
            city.add(part);
        }
        const edge = { id:'west', from:'from', to:'to', mode:'pedestrian',kind:'sidewalk',
            widthMetres:2,points:[[0,0,0],[0,0,25]] };
        const network = { edges:[edge], controls:[],signalGroups:[] };
        const crowd = StreetCrowd.create(network,city,()=>true);
        assert.equal(crowd.riders.length,0);
        assert.equal(typeof crowd.scheduleScooterModels,'function');
        await crowd.scheduleScooterModels();
        assert.equal(crowd.riders.length,1);
        assert.equal(crowd.pendingScooterVisuals.size,1);
        assert.equal(crowd.riders[0].root.children.length,0,'late models may not pop into camera view');
        assert.equal([...crowd.pendingScooterVisuals.values()][0].children.length,3);
    });
});