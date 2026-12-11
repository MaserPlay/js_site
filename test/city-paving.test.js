// Regression coverage for the exported paving palette, developed with ChatGPT assistance.
const assert = require('node:assert/strict');

describe('City paving colors', () => {
    it('restores the missing Blender colors on project platforms and park paths only', async () => {
        const { Mesh, MeshStandardMaterial, Scene, Texture } = await import('three');
        const { restoreMissingPavingColors } = await import('../node_modules/.city-tests/content/3dPortfolio/city-paving.mjs');
        const scene = new Scene();
        const material = (name, options) => Object.assign(new MeshStandardMaterial(options), { name });
        const project = material('City v09 • pedestrian stone');
        const park = material('Exposition • paving');
        const contact = material('CP • paving');
        const building = material('AppAi • white');
        const marking = material('Cyber Road / Portfolio avenue • reference axes / road_marking');
        const newer = material(project.name, { color: 0xbb9180 });
        const knownTexture = material(project.name, { map: new Texture() });
        const vertexPainted = material(park.name, { vertexColors: true });
        const oldColors = [building, marking, newer, knownTexture, vertexPainted].map(m => m.color.toArray());
        scene.add(new Mesh(undefined, project), new Mesh(undefined, [park, contact, building, marking]),
            new Mesh(undefined, [newer, knownTexture, vertexPainted]));

        restoreMissingPavingColors(scene);
        assert.deepEqual(project.color.toArray(), [0.36, 0.39, 0.40]);
        assert.deepEqual(park.color.toArray(), [0.27, 0.29, 0.29]);
        assert.deepEqual(contact.color.toArray(), [0.25, 0.29, 0.32]);
        assert.deepEqual([building, marking, newer, knownTexture, vertexPainted].map(m => m.color.toArray()), oldColors);
        restoreMissingPavingColors(scene);
        assert.deepEqual(project.color.toArray(), [0.36, 0.39, 0.40]);
    });

    it('applies the palette to the city and project during asset loading', async () => {
        const { Mesh, MeshStandardMaterial, Group } = await import('three');
        const { loadCityAssets } = await import('../node_modules/.city-tests/content/3dPortfolio/city-assets.mjs');
        const loadModel = async () => {
            const scene = new Group();
            const material = new MeshStandardMaterial();
            material.name = 'City v09 • pedestrian stone';
            scene.add(new Mesh(undefined, material));
            return { scene };
        };
        const readJson = async url => url.endsWith('/building-catalog.json')
            ? { models: [{ technical_name: 'Project', url: 'project.glb' }] }
            : {};
        const data = await loadCityAssets('/test', loadModel, readJson);
        const color = ({ scene }) => scene.children[0].material.color.toArray();
        assert.deepEqual(color(data.cityModel), [0.36, 0.39, 0.40]);
        assert.deepEqual(color(data.projectModels[0].model), color(data.cityModel));
        assert.deepEqual(color(data.vehicleModels), [1, 1, 1]);
    });
});
