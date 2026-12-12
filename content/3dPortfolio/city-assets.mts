// Concurrent city asset loading developed with ChatGPT assistance.
import { fetchJson } from './utils.mjs';
import { applyCityPavingPalette } from './city-paving.mjs';
import { registerActorMotionPack } from './actor-motion-pack.mjs';
import type { Object3D } from 'three';

export async function loadCityAssets<Model extends { scene: Object3D }>(
    base: string,
    loadModel: (url: string) => Promise<Model>,
    readJson: <T>(url: string) => Promise<T> = fetchJson,
) {
    const path = (file: string) => `${base}/${file}`;
    const loadWithPaving = async (url: string) => {
        const model = await loadModel(url);
        if (model.scene) applyCityPavingPalette(model.scene);
        return model;
    };
    const city = loadModel(path('city.glb'));
    const vehicles = loadModel(path('vehicles.glb'));
    const catalog = readJson<BuildingsCatalog>(path('building-catalog.json'));

    // Only the catalog is needed to start fetching the project buildings.
    const projects = catalog.then(({ models }) => Promise.all(models
        .filter(data => data.technical_name)
        .map(async data => ({ data, model: await loadWithPaving(path(data.url)) }))));

    const [vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels] = await Promise.all([
        readJson<VehicleCatalog>(path('vehicle-catalog.json')),
        readJson<RoadNetworkData>(path('road-network.json')),
        readJson<SimulationZonesData>(path('simulation-zones.json')),
        catalog,
        readJson<BuildingPlacementsData>(path('building-placements.json')),
        city, vehicles, projects,
    ]);

    if (cityModel.scene) {
        applyCityPavingPalette(cityModel.scene, roadNetwork.citySha256);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
    }
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels };
}
