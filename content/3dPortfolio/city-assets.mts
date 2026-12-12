// Concurrent city asset loading developed with ChatGPT assistance.
import { fetchJson } from './utils.mjs';
import { applyCityPavingPalette, loadCityPavingMaps, usesOriginalPavingExport } from './city-paving.mjs';
import { registerActorMotionPack } from './actor-motion-pack.mjs';
import type { Object3D } from 'three';

export async function loadCityAssets<Model extends { scene: Object3D }>(
    base: string,
    loadModel: (url: string) => Promise<Model>,
    readJson: <T>(url: string) => Promise<T> = fetchJson,
    loadPaving = loadCityPavingMaps,
) {
    const path = (file: string) => `${base}/${file}`;
    const city = loadModel(path('city.glb'));
    const vehicles = loadModel(path('vehicles.glb'));
    const catalog = readJson<BuildingsCatalog>(path('building-catalog.json'));
    const network = readJson<RoadNetworkData>(path('road-network.json'));
    const paving = network.then(data => usesOriginalPavingExport(data) && typeof document !== 'undefined'
        ? loadPaving(base) : undefined);

    // Only the catalog is needed to start fetching the project buildings.
    const projects = catalog.then(({ models }) => Promise.all(models
        .filter(data => data.technical_name)
        .map(async data => ({ data, model: await loadModel(path(data.url)) }))));

    const [vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, maps] = await Promise.all([
        readJson<VehicleCatalog>(path('vehicle-catalog.json')),
        network,
        readJson<SimulationZonesData>(path('simulation-zones.json')),
        catalog,
        readJson<BuildingPlacementsData>(path('building-placements.json')),
        city, vehicles, projects, paving,
    ]);

    if (cityModel.scene) {
        applyCityPavingPalette(cityModel.scene, roadNetwork.citySha256, maps);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
    }
    const placements = new Map((buildPlacements.buildings ?? []).map(p => [p.modelId, p]));
    for (const { data, model } of projectModels) {
        if (model.scene) applyCityPavingPalette(model.scene, undefined, maps, placements.get(data.id));
    }
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels };
}
