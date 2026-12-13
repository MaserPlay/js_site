// Concurrent city asset loading developed with ChatGPT assistance.
import { readAstraStage1 } from './astra-stage1.mjs';
import { fetchJson } from './utils.mjs';
import { applyCityPavingPalette, loadCityPavingMaps, usesOriginalPavingExport } from './city-paving.mjs';
import { registerActorMotionPack } from './actor-motion-pack.mjs';
import { applyCityRiverWater } from './city-river-water.mjs';
import { applyCityGrass } from './city-grass.mjs';
import { cityFullFogDistance, cityOverviewOrbitLimit, installCityFog } from './city-fog.mjs';
import type { Object3D } from 'three';
import { prepareAstraSUV } from './vehicle-appearance.mjs';

// Optional Meshopt transfer for this exact export; the original is still the fallback.
// Developed with ChatGPT assistance.
type CityAssetLoadOptions = {
    readJson?: typeof fetchJson;
    loadPaving?: typeof loadCityPavingMaps;
    meshopt?: boolean;
    allowFogPack?: boolean;
    astraStage1?: boolean;
};

// The cropped GLB is an optional web asset, not a replacement for the authored map.
async function matchesAuditedFogLayout(layout: [unknown, unknown, unknown]): Promise<boolean> {
    if (cityOverviewOrbitLimit !== 50 || cityFullFogDistance !== 138 || !globalThis.crypto?.subtle) return false;
    const data = new TextEncoder().encode(JSON.stringify(layout));
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    return hash === 'd8f8817b30bf4ca7559a526163aa4156c43aa166ebd96ba4f63d6c6b354cff66' && installCityFog();
}

// The ordinary city URL uses the approved stage; retain a deliberate rollback switch.
export function usesAstraStage1(search: string): boolean {
    return new URLSearchParams(search).get('astra-stage1') !== '0';
}

export async function loadCityAssets<Model extends { scene: Object3D }>(
    base: string,
    loadModel: (url: string) => Promise<Model>,
    { readJson = fetchJson, loadPaving = loadCityPavingMaps, meshopt = false,
        allowFogPack = typeof document !== 'undefined', astraStage1 = false }: CityAssetLoadOptions = {},
) {
    const staged = new Set(['road-network.json','simulation-zones.json','city.glb','city.meshopt.glb','city.fog.meshopt.glb',
        'arrival-v1/arrival.glb','priority-approaches.json']);
    const path = (file: string) => `${base}/${astraStage1 && staged.has(file) ? 'astra-stage1/' : ''}${file}`;
    const network = readJson<RoadNetworkData>(path('road-network.json'));
    const stage = astraStage1 ? Promise.all([network, readJson<unknown>(path('priority-approaches.json'))])
        .then(([roads, priorities]) => {
            const validated = readAstraStage1(roads, priorities);
            if (!validated) throw new Error('Incompatible Astra stage1 road network and priority approaches');
            return validated;
        }) : undefined;
    const catalog = readJson<BuildingsCatalog>(path('building-catalog.json'));
    const placementData = readJson<BuildingPlacementsData>(path('building-placements.json'));
    const fogLayout = meshopt && allowFogPack
        ? Promise.all([readJson<unknown>(path('camera-area.json')), placementData, catalog])
            .then(matchesAuditedFogLayout).catch(() => false)
        : false;
    const original = () => loadModel(path('city.glb'));
    const city = meshopt ? network.then(async data => {
        if (data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data)) {
            if (await fogLayout) {
                try {
                    return await loadModel(path('city.fog.meshopt.glb'));
                } catch (error) {
                    console.warn("The lean fog city could not load; using the full packed GLB:", error);
                }
            }
            try {
                return await loadModel(path('city.meshopt.glb'));
            } catch (error) {
                console.warn("The packed city could not load; using the original GLB:", error);
            }
        }
        return original();
    }) : original();
    const vehicles = loadModel(path('vehicles.glb'));
    const paving = network.then(data => usesOriginalPavingExport(data) && typeof document !== 'undefined'
        ? loadPaving(base) : undefined);

    // Optional Astra layers for the audited v13 world. A missing layer must not block startup.
    const astraPack = network.then(data =>
        data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data));
    const optionalAstra = <T,>(label: string, load: () => Promise<T>) => astraPack.then(enabled => enabled
        ? load().catch(error => { console.warn(label + ' could not load:', error); return undefined; })
        : undefined);
    const gardens = optionalAstra('North gardens', () => loadModel(path('north-gardens-v1/north-gardens.glb')));
    const arrival = astraStage1 ? loadModel(path('arrival-v1/arrival.glb'))
        : optionalAstra('Arrival landscaping', () => loadModel(path('arrival-v1/arrival.glb')));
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
        cityModel, vehicleModels, projectModels, maps, gardenModel, vehicleAppearance, arrivalModel, stageProfile] = await Promise.all([
        readJson<VehicleCatalog>(path('vehicle-catalog.json')),
        network,
        readJson<SimulationZonesData>(path('simulation-zones.json')),
        catalog,
        placementData,
        city, vehicles, projects, paving, gardens, suvAppearance, arrival, stage,
    ]);

    if (cityModel.scene) {
        if (gardenModel?.scene) cityModel.scene.add(gardenModel.scene);
        applyCityPavingPalette(cityModel.scene, roadNetwork.citySha256, maps);
        applyCityGrass(cityModel.scene);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
        applyCityRiverWater(cityModel.scene);
    }
    const placements = new Map((buildPlacements.buildings ?? []).map(p => [p.modelId, p]));
    for (const { data, model } of projectModels) {
        if (model.scene) applyCityPavingPalette(model.scene, undefined, maps, placements.get(data.id));
    }
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, vehicleAppearance, astraStage1: stageProfile,
        // Keep the render-only layer out of the city tree used for routing and collision.
        arrivalOverlay: astraStage1 || gardenModel?.scene ? arrivalModel?.scene : undefined };
}
