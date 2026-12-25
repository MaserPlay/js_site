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
import { brightenProjectFacades, dimBackgroundBuildings } from './city-building-light.mjs';
import { cityAssetUrl } from './city-asset-url.mjs';
import { CityChunkStream, readCityChunkManifest } from './city-chunks.mjs';
import type { ModelProgress, ModelTransferProgress } from './city-deferred-models.mjs';

// Optional Meshopt transfer for this exact export; the original is still the fallback.
// Developed with ChatGPT assistance.
type CityAssetLoadOptions<Model> = {
    loadDeferredModel?: (url: string, progress?: ModelProgress) => Promise<Model>;
    readJson?: typeof fetchJson;
    loadPaving?: typeof loadCityPavingMaps;
    meshopt?: boolean;
    allowFogPack?: boolean;
    astraStage1?: boolean;
    splitStartup?: boolean;
    deferTraffic?: boolean;
    disableTraffic?: boolean;
    initialAspect?: number;
    deferInteriors?: boolean;
    onBuildingCatalog?: (catalog: BuildingsCatalog) => void;
};

// The cropped GLB is an optional web asset, not a replacement for the authored map.
async function matchesAuditedFogLayout(layout: [unknown, unknown, unknown]): Promise<boolean> {
    if (cityOverviewOrbitLimit !== 50 || cityFullFogDistance !== 138 || !globalThis.crypto?.subtle) return false;
    const data = new TextEncoder().encode(JSON.stringify(layout));
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    return hash === 'd8f8817b30bf4ca7559a526163aa4156c43aa166ebd96ba4f63d6c6b354cff66' && installCityFog();
}

// The bundle is optional and tied to the exact original building in the catalog.
type ProjectSplit = { shell: string; interior: string; detail?: string; facade?: string; preview?: string };

function findProjectSplits(raw: unknown, building: BuildingModel): ProjectSplit[] {
    if (!raw || typeof raw !== 'object') return [];
    const manifest = raw as {
        version?: number;
        facades?: Record<string, { shell?: string; shellSha256?: string; file?: string }>;
        models?: Record<string, Partial<ProjectSplit> & {
            sha256?: string;
            revision?: Partial<ProjectSplit> & { id?: string };
        }>;
    };
    const pair = manifest.version === 1 && manifest.models?.[building.id];
    const stem = /^buildings\/([A-Za-z0-9_-]+)\.glb$/.exec(building.url)?.[1];
    if (!stem || !pair || !/^[0-9a-f]{64}$/.test(building.sha256) || pair.sha256 !== building.sha256 ||
        pair.shell !== stem + '.shell.glb' || pair.interior !== stem + '.interior.glb') return [];
    const detailName = stem + '.detail.glb';
    const preview = pair.preview === stem + '.preview.glb' ? pair.preview : undefined;
    const sign = manifest.facades?.[building.id];
    const facade = (shell: string) => sign && sign.shell === shell && /^[0-9a-f]{64}$/.test(sign.shellSha256 ?? '') &&
        sign.file === stem + '.sign.glb' ? sign.file : undefined;
    const result: ProjectSplit[] = [{ shell: pair.shell, interior: pair.interior,
        detail: pair.detail === detailName ? detailName : undefined, facade: facade(pair.shell), preview }];
    const revision = pair.revision;
    if (revision && typeof revision.id === 'string' && /^[a-z0-9-]{1,24}$/.test(revision.id) &&
        (revision.shell === pair.shell || revision.shell === stem + '.' + revision.id + '.shell.glb') &&
        revision.interior === stem + '.' + revision.id + '.interior.glb') {
        result.unshift({ shell: revision.shell, interior: revision.interior,
            detail: revision.detail === detailName ? detailName : undefined, facade: facade(revision.shell),
            preview: revision.shell === pair.shell ? preview : undefined });
    }
    return result;
}

// The ordinary city URL uses the approved stage; retain a deliberate rollback switch.
export { usesAstraStage1 } from './city-early-load.mjs';

// The exact stage-1 export from split-city-startup.mjs groups these decorative actors
// well away from the initial avenue. Load them only if a visitor approaches.
const sceneryAreas = [
    [-40, 104, -218, -202], [114, 115, -190, -21], [31, 96, 62, 122],
    [260, 317, 205, 218], [180, 230, 175, 236],
];

export function nearCityScenery(x: number, z: number): boolean {
    return sceneryAreas.some(([x0, x1, z0, z1]) =>
        Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, z0 - z, z - z1)) < 48);
}

export async function loadCityAssets<Model extends { scene: Object3D }>(
    base: string,
    loadModel: (url: string) => Promise<Model>,
    { readJson = fetchJson, loadPaving = loadCityPavingMaps, meshopt = false,
        allowFogPack = typeof document !== 'undefined', astraStage1 = false, splitStartup = false,
        deferInteriors = false, deferTraffic = false, disableTraffic = false, initialAspect = 16/9, onBuildingCatalog, loadDeferredModel = loadModel }: CityAssetLoadOptions<Model> = {},
) {
    const staged = new Set(['road-network.json','simulation-zones.json','city.glb','city.meshopt.glb','city.fog.meshopt.glb',
        'city.startup.meshopt.glb', 'city.actors.meshopt.glb', 'arrival-v1/arrival.glb','priority-approaches.json']);
    const path = (file: string) => cityAssetUrl(`${base}/${astraStage1 && (staged.has(file) || file.startsWith('chunks-v2/')) ? 'astra-stage1/' : ''}${file}`);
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
    let loadSceneryActors: (() => Promise<Object3D>) | undefined;
    let chunkStream: CityChunkStream<Model> | undefined;
    const original = () => loadModel(path('city.glb'));
    const city = meshopt ? network.then(async data => {
        if (data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data)) {
            if (await fogLayout) {
                if (astraStage1 && splitStartup) {
                    {
                        try {
                            const manifest = readCityChunkManifest(await readJson<unknown>(path('chunks-v2/manifest.json')));
                            if (!manifest) throw Error('Invalid city chunk manifest');
                            const streamed = new CityChunkStream(manifest, file => path('chunks-v2/' + file), loadModel);
                            const model = await streamed.loadInitial(initialAspect);
                            chunkStream = streamed;
                            let scenery: Promise<Object3D> | undefined;
                            if (!disableTraffic) loadSceneryActors = () => scenery ??= loadModel(path('city.actors.meshopt.glb')).then(asset => asset.scene);
                            return model;
                        } catch(error) {
                            console.warn('City chunks unavailable; using the intact emergency startup pack:', error);
                        }
                    }
                    try {
                        const model = await loadModel(path('city.startup.meshopt.glb'));
                        let scenery: Promise<Object3D> | undefined;
                        if (!disableTraffic) loadSceneryActors = () => scenery ??= loadModel(path('city.actors.meshopt.glb')).then(asset => asset.scene);
                        return model;
                    } catch (error) {
                        console.warn('Split city could not load; using the intact fog pack:', error);
                    }
                }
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
    const vehicles = deferTraffic || disableTraffic ? undefined : loadModel(path('vehicles.glb'));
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
    const loadSUV = () => optionalAstra('Astra SUV', async () => {
        const [suv, roof] = await Promise.all([
            loadModel(path('north-gardens-v1/suv.glb')),
            loadModel(path('north-gardens-v1/roof-accessories.glb')),
        ]);
        return prepareAstraSUV(suv.scene, roof.scene);
    });
    const suvAppearance = deferTraffic || disableTraffic ? undefined : loadSUV();
    let deferredTraffic: Promise<{vehicles:Model;appearance:Awaited<ReturnType<typeof loadSUV>>}>|undefined;
    const loadTrafficModels = deferTraffic&&!disableTraffic ? () => deferredTraffic ??=
        Promise.all([loadModel(path('vehicles.glb')),loadSUV()]).then(([vehicles,appearance])=>({vehicles,appearance})) : undefined;

    const splitDirectory = 'project-interiors-v1/';
    const splits = deferInteriors ? readJson<unknown>(path(splitDirectory + 'manifest.json')).catch(() => undefined) : undefined;
    // The light shells still start while the city is loading. Do not fetch any interior here.
    const projects = catalog.then(async buildingCatalog => {
        onBuildingCatalog?.(buildingCatalog);
        const { models } = buildingCatalog;
        const manifest = splits && await splits;
        const loadProject = async (data: BuildingModel, pairs: ProjectSplit[]): Promise<{
            data: BuildingModel; model: Model; loadInterior?: (progress?: ModelProgress) => Promise<Model>; loadFacade?: () => Promise<Model>;
        }> => {
            for (const pair of pairs) {
                try {
                    const model = await loadModel(path(splitDirectory + pair.shell));
                    if (pair.preview) {
                        try {
                            model.scene.userData.windowPreview = (await loadModel(path(splitDirectory + pair.preview))).scene;
                        } catch (error) {
                            console.warn('Project window preview unavailable; using the lightweight fallback:', error);
                        }
                    }
                    const loadInterior = async (progress?: ModelProgress) => {
                        const parts: ModelTransferProgress[] = Array.from({length:pair.detail ? 2 : 1},()=>({loaded:0}));
                        const update = (i:number) => (value:ModelTransferProgress) => {
                            parts[i]=value;
                            const loaded=parts.reduce((sum,p)=>sum+p.loaded,0);
                            const total=parts.every(p=>p.total!==undefined) ? parts.reduce((sum,p)=>sum+p.total!,0) : undefined;
                            progress?.({loaded,total,done:parts.every(p=>p.done)});
                        };
                        const room = loadDeferredModel(path(splitDirectory + pair.interior), update(0));
                        if (!pair.detail) return room;
                        const decoration = loadDeferredModel(path(splitDirectory + pair.detail), update(1)).catch(() => {
                            update(1)({loaded:parts[1]!.loaded,total:parts[1]!.loaded,done:true});
                            return undefined;
                        });
                        const [inside, details] = await Promise.all([room, decoration]);
                        if (details) {
                            details.scene.traverse(node => { node.userData.cityInteriorDetail = true; });
                            inside.scene.add(details.scene);
                        }
                        return inside;
                    };
                    const sign = pair.facade;
                    const loadFacade = sign ? () => loadModel(path(splitDirectory + sign)) : undefined;
                    return { data, model, loadInterior, loadFacade };
                } catch (error) {
                    console.warn('Project shell unavailable; trying a fallback:', error);
                }
            }
            return { data, model: await loadModel(path(data.url)) };
        };
        return Promise.all(models.flatMap(data => {
            const pairs = findProjectSplits(manifest, data);
            // FinalContact is a room with an epilogue, not an API project.
            return data.technical_name || pairs.length ? [loadProject(data, pairs)] : [];
        }));
    });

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
        dimBackgroundBuildings(cityModel.scene);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
        applyCityRiverWater(cityModel.scene,undefined,disableTraffic);
    }
    const placements = new Map((buildPlacements.buildings ?? []).map(p => [p.modelId, p]));
    for (const { data, model } of projectModels) {
        if (model.scene) applyCityPavingPalette(model.scene, undefined, maps, placements.get(data.id));
    }
    brightenProjectFacades(projectModels.flatMap(({ data, model }) => data.technical_name && model.scene ? [model.scene] : []));
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, vehicleAppearance, astraStage1: stageProfile, loadSceneryActors, chunkStream, loadTrafficModels,
        // Keep the render-only layer out of the city tree used for routing and collision.
        arrivalOverlay: astraStage1 || gardenModel?.scene ? arrivalModel?.scene : undefined };
}
