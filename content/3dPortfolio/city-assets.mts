// Concurrent city asset loading developed with ChatGPT assistance.
import { fetchJson } from './utils.mjs';
import { applyCityPavingPalette, loadCityPavingMaps, usesOriginalPavingExport } from './city-paving.mjs';
import { registerActorMotionPack } from './actor-motion-pack.mjs';
import { applyCityRiverWater } from './city-river-water.mjs';
import type { Object3D } from 'three';
import { prepareAstraSUV } from './vehicle-appearance.mjs';

// Optional Meshopt transfer for this exact export; the original is still the fallback.
// Developed with ChatGPT assistance.
type CityAssetLoadOptions = {
    readJson?: typeof fetchJson;
    loadPaving?: typeof loadCityPavingMaps;
    meshopt?: boolean;
};

export async function loadCityAssets<Model extends { scene: Object3D }>(
    base: string,
    loadModel: (url: string) => Promise<Model>,
    { readJson = fetchJson, loadPaving = loadCityPavingMaps, meshopt = false }: CityAssetLoadOptions = {},
) {
    const path = (file: string) => `${base}/${file}`;
    const network = readJson<RoadNetworkData>(path('road-network.json'));
    const original = () => loadModel(path('city.glb'));
    const city = meshopt ? network.then(async data => {
        if (data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data)) {
            try {
                return await loadModel(path('city.meshopt.glb'));
            } catch (error) {
                console.warn("The packed city could not load; using the original GLB:", error);
            }
        }
        return original();
    }) : original();
    const vehicles = loadModel(path('vehicles.glb'));
    const catalog = readJson<BuildingsCatalog>(path('building-catalog.json'));
    const paving = network.then(data => usesOriginalPavingExport(data) && typeof document !== 'undefined'
        ? loadPaving(base) : undefined);

    // Optional Astra layers for the audited v13 world. A missing layer must not block startup.
    const astraPack = network.then(data =>
        data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data));
    const optionalAstra = <T,>(label: string, load: () => Promise<T>) => astraPack.then(enabled => enabled
        ? load().catch(error => { console.warn(label + ' could not load:', error); return undefined; })
        : undefined);
    const gardens = optionalAstra('North gardens', () => loadModel(path('north-gardens-v1/north-gardens.glb')));
    const arrival = optionalAstra('Arrival landscaping', () => loadModel(path('arrival-v1/arrival.glb')));
    const suvAppearance = optionalAstra('Astra SUV', async () => {
        const [suv, roof] = await Promise.all([
            loadModel(path('north-gardens-v1/suv.glb')),
            loadModel(path('north-gardens-v1/roof-accessories.glb')),
        ]);
        return prepareAstraSUV(suv.scene, roof.scene);
    });

    // Only the catalog is needed to start fetching the project buildings.
    const projects = catalog.then(({ models }) => Promise.all(models
        .filter(data => data.technical_name)
        .map(async data => ({ data, model: await loadModel(path(data.url)) }))));

    const [vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, maps, gardenModel, vehicleAppearance, arrivalModel] = await Promise.all([
        readJson<VehicleCatalog>(path('vehicle-catalog.json')),
        network,
        readJson<SimulationZonesData>(path('simulation-zones.json')),
        catalog,
        readJson<BuildingPlacementsData>(path('building-placements.json')),
        city, vehicles, projects, paving, gardens, suvAppearance, arrival,
    ]);

    if (cityModel.scene) {
        if (gardenModel?.scene) cityModel.scene.add(gardenModel.scene);
        applyCityPavingPalette(cityModel.scene, roadNetwork.citySha256, maps);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
        applyCityRiverWater(cityModel.scene);
    }
    const placements = new Map((buildPlacements.buildings ?? []).map(p => [p.modelId, p]));
    for (const { data, model } of projectModels) {
        if (model.scene) applyCityPavingPalette(model.scene, undefined, maps, placements.get(data.id));
    }
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, vehicleAppearance,
        // Keep the render-only layer out of the city tree used for routing and collision.
        arrivalOverlay: gardenModel?.scene ? arrivalModel?.scene : undefined };
}
