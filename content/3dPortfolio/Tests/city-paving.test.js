// Regression coverage for the exported paving palette, developed with ChatGPT assistance.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const originalCityNetwork = () => JSON.parse(fs.readFileSync(
    'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles/road-network.json', 'utf8'));

describe('City paving colors', () => {
    it('restores the missing Blender colors on project platforms and park paths only', async () => {
        const { Mesh, MeshStandardMaterial, Scene, Texture } = await import('three');
        const { applyCityPavingPalette } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-paving.mjs');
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
        const { applyCityPavingPalette } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-paving.mjs');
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
        const { loadCityAssets } = await import('../../../node_modules/.city-tests/content/3dPortfolio/Public/city-assets.mjs');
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
        const data = await loadCityAssets('/test', loadModel, { readJson });
        const color = ({ scene }) => scene.children[0].material.color.toArray();
        assert.deepEqual(color(data.cityModel), [0.36, 0.39, 0.40]);
        assert.deepEqual(color(data.projectModels[0].model), color(data.cityModel));
        assert.deepEqual(color(data.vehicleModels), [1, 1, 1]);
        assert.equal(data.cityModel.scene.children[1].material.color.getHex(), 0x0d0f10);
        assert.deepEqual(data.projectModels[0].model.scene.children[1].material.color.toArray(), [0.052, 0.058, 0.063]);
    });
});

// Keep the Blender tile seams aligned even when the project GLB is rotated and translated.
describe('Baked city paving', () => {
    const mod = '../../../node_modules/.city-tests/content/3dPortfolio/Public/city-paving.mjs';
    const pack = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles';
    function glb(path) {
        const fd = fs.openSync(path, 'r');
        try {
            const header = Buffer.alloc(20);
            fs.readSync(fd, header, 0, header.length, 0);
            assert.equal(header.toString('ascii', 0, 4), 'glTF');
            const json = Buffer.alloc(header.readUInt32LE(12));
            fs.readSync(fd, json, 0, json.length, 20);
            return JSON.parse(json.toString());
        } finally {
            fs.closeSync(fd);
        }
    }

    it('loads the three small baked maps, shares texture settings, and fails soft', async () => {
        const { Texture, SRGBColorSpace, RepeatWrapping } = await import('three');
        const { loadCityPavingMaps } = await import(mod);
        const requests = [];
        const maps = await loadCityPavingMaps(pack, async path => {
            requests.push(path);
            const bytes = fs.readFileSync(path);
            assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
            assert.ok(bytes.length < 20 * 1024);
            if (path.endsWith('/contact-paving.webp')) throw new Error('offline');
            return new Texture();
        });
        assert.equal(requests.length, 3);
        assert.equal(maps.size, 2);
        assert.equal(maps.has('CP • paving'), false);
        const stone = maps.get('City v09 • pedestrian stone');
        assert.equal(stone.colorSpace, SRGBColorSpace);
        assert.equal(stone.wrapS, RepeatWrapping);
        assert.equal(stone.wrapT, RepeatWrapping);
        assert.equal(stone.channel, 3);
        assert.equal(stone.repeat.x, 1 / 2.8);
        assert.equal(stone.repeat.y, 1 / 2.8);
    });

    it('covers the actual school, park and project materials exported without a color or map', async () => {
        const { Scene, Mesh, MeshStandardMaterial, BoxGeometry, Texture } = await import('three');
        const { applyCityPavingPalette } = await import(mod);
        const city = glb(pack + '/city.glb');
        const project = glb(pack + '/buildings/EscapeFromLava.glb');
        const scene = new Scene();
        const use = (data, select) => {
            const used = new Set(data.meshes.flatMap(mesh => mesh.primitives.map(p => p.material)));
            const original = data.materials.find(({ name, pbrMetallicRoughness: pbr }, index) =>
                used.has(index) && select(name) && pbr && !pbr.baseColorTexture);
            assert.ok(original);
            assert.equal(original.pbrMetallicRoughness.baseColorFactor, undefined);
            assert.equal(original.pbrMetallicRoughness.baseColorTexture, undefined);
            const surface = Object.assign(new MeshStandardMaterial(), { name: original.name });
            const mesh = new Mesh(new BoxGeometry(), surface);
            scene.add(mesh);
            return mesh;
        };
        const schools = ['Н-корпус', 'П-корпус'].map(which => use(city, name =>
            name.includes('Школа') && name.includes(which) && name.includes(' / civic_paving')));
        const park = use(city, name => name === 'Exposition • paving');
        const front = use(project, name => name === 'City v09 • pedestrian stone');
        const tile = new Texture();
        applyCityPavingPalette(scene, originalCityNetwork().citySha256, new Map([[front.material.name, tile]]));
        assert.deepEqual(schools.map(({material}) => material.color.toArray()), [[.28,.30,.29], [.28,.30,.29]]);
        assert.deepEqual(park.material.color.toArray(), [.27,.29,.29]);
        assert.equal(front.material.map, tile);
        assert.equal(front.material.color.getHex(), 0xffffff);
    });

    it('projects rotated project and city geometry onto the same world-space tile grid', async () => {
        const { Mesh, MeshStandardMaterial, Group, Texture, PlaneGeometry, Quaternion, Vector3 } = await import('three');
        const { applyCityPavingPalette } = await import(mod);
        const shared = new MeshStandardMaterial({name: 'City v09 • pedestrian stone'});
        const plain = new MeshStandardMaterial({color: 0x6699ff});
        const texture = new Texture();
        const maps = new Map([[shared.name, texture]]);
        const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
        const untouched = plane.getAttribute('uv');
        const model = new Group();
        const building = new Mesh(plane, [plain, shared]);
        const sibling = new Mesh(plane, shared);
        sibling.position.x = 3;
        model.add(building, sibling);
        building.position.y = 0.8;
        const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI/2);
        applyCityPavingPalette(model, undefined, maps, {
            position: [10, 0, -12], quaternion: rotation.toArray(), scale: [1, 1, 1],
        });
        assert.equal(building.material[0], plain);
        assert.equal(building.material[1], sibling.material);
        assert.equal(sibling.material.map, texture);
        assert.equal(plane.hasAttribute('uv3'), false);
        assert.deepEqual(Array.from(building.geometry.getAttribute('uv').array), Array.from(untouched.array));
        const vertex = building.geometry.getAttribute('position');
        const uv = building.geometry.getAttribute('uv3');
        const across = sibling.geometry.getAttribute('uv3');
        for (let i = 0; i < vertex.count; i++) {
            assert.ok(Math.abs(uv.getX(i) - (10 + vertex.getZ(i))) < 1e-6);
            assert.ok(Math.abs(uv.getY(i) - (12 + vertex.getX(i))) < 1e-6);
            assert.ok(Math.abs(across.getY(i) - (15 + vertex.getX(i))) < 1e-6);
        }
    });
});
