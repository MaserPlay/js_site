// Regression coverage for the exported paving palette, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const originalCityNetwork = () => JSON.parse(fs.readFileSync(
    'content/3dPortfolio/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));

describe('City paving colors', () => {
    it('restores the missing Blender colors on project platforms and park paths only', async () => {
        const { Mesh, MeshStandardMaterial, Scene, Texture } = await import('three');
        const { applyCityPavingPalette } = await import('../node_modules/.city-tests/content/3dPortfolio/city-paving.mjs');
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

        applyCityPavingPalette(scene);
        assert.deepEqual(project.color.toArray(), [0.36, 0.39, 0.40]);
        assert.deepEqual(park.color.toArray(), [0.27, 0.29, 0.29]);
        assert.deepEqual(contact.color.toArray(), [0.25, 0.29, 0.32]);
        assert.deepEqual([building, marking, newer, knownTexture, vertexPainted].map(m => m.color.toArray()), oldColors);
        applyCityPavingPalette(scene);
        assert.deepEqual(project.color.toArray(), [0.36, 0.39, 0.40]);
    });

    it('matches the exported parking and entrance to the road while leaving both sets of markings alone', async () => {
        const { Mesh, MeshStandardMaterial, Scene, Texture } = await import('three');
        const { applyCityPavingPalette } = await import('../node_modules/.city-tests/content/3dPortfolio/city-paving.mjs');
        const city = new Scene();
        const parking = new MeshStandardMaterial({ roughness: 0.87, metalness: 0 });
        parking.color.setRGB(0.052, 0.058, 0.063);
        parking.userData.web_material_id = 'material.mobility.apron.asphalt';
        const entrance = parking.clone();
        const future = parking.clone();
        const roadMap = new Texture();
        const road = new MeshStandardMaterial({ map: roadMap });
        const parkingPaint = new MeshStandardMaterial({ color: 0xe9ebec });
        const before = [road.color.getHex(), parkingPaint.color.getHex()];
        city.add(new Mesh(undefined, [parking, entrance, parkingPaint, road]));
        const futureCity = new Scene();
        futureCity.add(new Mesh(undefined, future));

        applyCityPavingPalette(futureCity, 'other-export');
        assert.deepEqual(future.color.toArray(), [0.052, 0.058, 0.063]);
        applyCityPavingPalette(city, originalCityNetwork().citySha256);
        assert.equal(parking.color.getHex(), 0x0d0f10);
        assert.equal(entrance.color.getHex(), parking.color.getHex());
        assert.equal(parking.roughness, 0.87);
        assert.equal(parking.metalness, 0);
        assert.deepEqual([road.color.getHex(), parkingPaint.color.getHex()], before);
        assert.strictEqual(road.map, roadMap);
    });

    it('applies the palette to the city and project during asset loading', async () => {
        const { Mesh, MeshStandardMaterial, Group } = await import('three');
        const { loadCityAssets } = await import('../node_modules/.city-tests/content/3dPortfolio/city-assets.mjs');
        const loadModel = async () => {
            const scene = new Group();
            const material = new MeshStandardMaterial();
            material.name = 'City v09 • pedestrian stone';
            const parking = new MeshStandardMaterial();
            parking.color.setRGB(0.052, 0.058, 0.063);
            parking.userData.web_material_id = 'material.mobility.apron.asphalt';
            scene.add(new Mesh(undefined, material), new Mesh(undefined, parking));
            return { scene };
        };
        const readJson = async url => url.endsWith('/building-catalog.json')
            ? { models: [{ technical_name: 'Project', url: 'project.glb' }] }
            : url.endsWith('/road-network.json') ? originalCityNetwork() : {};
        const data = await loadCityAssets('/test', loadModel, readJson);
        const color = ({ scene }) => scene.children[0].material.color.toArray();
        assert.deepEqual(color(data.cityModel), [0.36, 0.39, 0.40]);
        assert.deepEqual(color(data.projectModels[0].model), color(data.cityModel));
        assert.deepEqual(color(data.vehicleModels), [1, 1, 1]);
        assert.equal(data.cityModel.scene.children[1].material.color.getHex(), 0x0d0f10);
        assert.deepEqual(data.projectModels[0].model.scene.children[1].material.color.toArray(), [0.052, 0.058, 0.063]);
    });
});
