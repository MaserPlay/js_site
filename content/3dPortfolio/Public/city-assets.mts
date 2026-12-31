import type { CityStartupReporter } from './city-startup-screen.mjs';
// Concurrent city asset loading developed with ChatGPT assistance.
import type { CityBackgroundPriority } from './city-network-priority.mjs';
import { compactProjectShell, loadCompactProjectShell } from './project-compact-shells.mjs';
import { readAstraStage1 } from './astra-stage1.mjs';
import { fetchJson } from './utils.mjs';
import { applyCityPavingPalette, loadCityPavingMaps, usesOriginalPavingExport } from './city-paving.mjs';
import { registerActorMotionPack } from './actor-motion-pack.mjs';
import { applyCityRiverWater } from './city-river-water.mjs';
import { applyCityGrass } from './city-grass.mjs';
import { cityFullFogDistance, cityOverviewOrbitLimit, installCityFog } from './city-fog.mjs';
import { Box3,Group,Vector3,TextureLoader,type Object3D } from 'three';
import { prepareAstraSUV } from './vehicle-appearance.mjs';
import { brightenProjectFacades, dimBackgroundBuildings } from './city-building-light.mjs';
import { cityAssetUrl, cityAssetVersionsForPage, type AssetVersions } from './city-asset-url.mjs';
import { CityChunkStream, readCityChunkManifest } from './city-chunks.mjs';
import type { ModelProgress, ModelTransferProgress } from './city-deferred-models.mjs';
import { readCityCollisionManifest, cityV3LosslessCore, cityV3ProceduralLawnCore, cityV3LosslessSourceSha, type CityCollisionManifest } from './city-collision-assets.mjs';

export function readProjectShellBounds(raw:unknown,model:Pick<BuildingModel,'id'|'sha256'>,shell:string):Box3|undefined {
    if(!raw||typeof raw!=='object')return;
    const r=raw as {version?:number;models?:Record<string,{sourceSha256?:string;file?:string;sha256?:string;min?:number[];max?:number[]}>};
    const row=r.version===1&&r.models?.[model.id];
    if(!row||row.sourceSha256!==model.sha256||row.file!==shell||!/^([a-f0-9]{64})$/.test(row.sha256??'')||
        !Array.isArray(row.min)||!Array.isArray(row.max)||row.min.length!==3||row.max.length!==3||!row.min.every((v,i)=>Number.isFinite(v)&&Number.isFinite(row.max![i])&&v<row.max![i]!))return;
    return new Box3(new Vector3().fromArray(row.min),new Vector3().fromArray(row.max));
}

/** Ordinary visitors can use the independently verified compact RGB visual
 * chunks only when the current build advertises candidate bytes. Preserve a
 * debug/explicit rollback and avoid downloading absent experimental files. */
export function wantsCityPaletteChunks(search:string,versions:AssetVersions):boolean {
    const params=new URLSearchParams(search),choice=params.get('city-palette-chunks');
    if(choice==='0')return false;
    if(choice==='1')return true;
    if(params.get('debug')==='1')return false;
    return Object.keys(versions).some(file=>/\/astra-stage1\/chunks-v3\/city-chunk-\d{2}\.palette-v2\.glb$/.test(file));
}

// Optional Meshopt transfer for this exact export; the original is still the fallback.
// Developed with ChatGPT assistance.
type CityAssetLoadOptions<Model> = {
    priority?:CityBackgroundPriority;
    reportStartup?:CityStartupReporter;
    loadDeferredModel?: ((url: string, progress?: ModelProgress, signal?:AbortSignal) => Promise<Model>) & {prefetch?:(url:string,signal?:AbortSignal)=>Promise<void>};
    loadCollisionModel?: (url:string, sha256:string)=>Promise<Model>;
    loadLosslessCore?: (url:string, sha256:string)=>Promise<Model>;
    loadPaletteModel?: (url:string, sha256:string)=>Promise<Model>;
    useLosslessCore?: boolean | Promise<boolean>;
    proceduralLawn?: boolean;
    usePaletteChunks?: boolean;
    readJson?: typeof fetchJson;
    loadPaving?: typeof loadCityPavingMaps;
    meshopt?: boolean;
    allowFogPack?: boolean;
    astraStage1?: boolean;
    splitStartup?: boolean;
    deferTraffic?: boolean;
    deferVisuals?: boolean;
    emergeProjects?:boolean;
    loadVisualModel?: (url:string,progress?:ModelProgress,signal?:AbortSignal)=>Promise<Model>;
    compactMorphShell?:boolean;
    loadVerifiedVisualModel?: (url:string,sha:string,progress?:ModelProgress,signal?:AbortSignal)=>Promise<Model>;
    disableTraffic?: boolean;
    startRiverEconomy?: boolean;
    initialAspect?: number;
    initialFog?: number;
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
    { priority,reportStartup, readJson = fetchJson, loadPaving = loadCityPavingMaps, meshopt = false,
        allowFogPack = typeof document !== 'undefined', astraStage1 = false, splitStartup = false,
        deferInteriors = false, deferTraffic = false, deferVisuals = false, emergeProjects = false, disableTraffic = false, startRiverEconomy = disableTraffic, initialAspect = 16/9, initialFog, onBuildingCatalog, loadDeferredModel = loadModel, loadCollisionModel = loadModel, loadLosslessCore, loadPaletteModel, useLosslessCore = false, proceduralLawn = false, usePaletteChunks = typeof location!=='undefined' && wantsCityPaletteChunks(location.search,cityAssetVersionsForPage()), loadVisualModel=loadModel, compactMorphShell=false, loadVerifiedVisualModel }: CityAssetLoadOptions<Model> = {},
) {
    const staged = new Set(['road-network.json','simulation-zones.json','city.glb','city.meshopt.glb','city.fog.meshopt.glb',
        'city.startup.meshopt.glb', 'city.actors.meshopt.glb', 'arrival-v1/arrival.glb','priority-approaches.json']);
    const path = (file: string) => cityAssetUrl(`${base}/${astraStage1 && (staged.has(file) || /^chunks-v[23]\//.test(file)) ? 'astra-stage1/' : ''}${file}`);
    // These small catalog/route inputs are needed to validate the core itself.
    // Optional transfers below are explicitly queued, not started by Promise.all.
    const background=<T,>(job:()=>Promise<T>)=>priority?priority.run(job):job();
    const optionalModel=(file:string)=>priority?priority.runAbortable(signal=>loadVisualModel(path(file),undefined,signal)):loadModel(path(file));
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
    // The v3 metadata audit is independent of the road/layout audit. Begin both
    // together; the actual collision and visual assets remain gated by verification.
    const candidateV3 = meshopt && allowFogPack && astraStage1 && splitStartup
        ? Promise.all([readJson<unknown>(path('chunks-v3/manifest.json')),readJson<unknown>(path('chunks-v3/collision.json'))])
            .then(async ([raw,collisionRaw])=>{
                const manifest=readCityChunkManifest(raw);
                const collision=manifest&&await readCityCollisionManifest(collisionRaw,manifest);
                return manifest&&collision ? {manifest,collision} : undefined;
            }).catch(()=>undefined)
        : undefined;
    const palettePack=usePaletteChunks ? import("./city-palette-chunks.mjs").catch(()=>undefined) : undefined;
    let loadSceneryActors: (() => Promise<Object3D>) | undefined;
    let chunkStream: CityChunkStream<Model> | undefined;
    let collisionProxy:{ root:Object3D; manifest:CityCollisionManifest }|undefined;
    const original = () => loadModel(path('city.glb'));
    const city = meshopt ? network.then(async data => {
        if (data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data)) {
            if (await fogLayout) {
                if (astraStage1 && splitStartup) {
                    for(const version of ['chunks-v3','chunks-v2']) {
                        try {
                            const candidate=version==='chunks-v3' ? await candidateV3 : undefined;
                            const manifest=version==='chunks-v3' ? candidate?.manifest : readCityChunkManifest(await readJson<unknown>(path(version+'/manifest.json')));
                            if (!manifest) throw Error('Invalid or unverified city chunk manifest');
                            let proxy:typeof collisionProxy;
                            if(version==='chunks-v3') {
                                const collision=candidate!.collision;
                                const model=await loadCollisionModel(path(version+'/'+collision.walkable.file),collision.walkable.sha256);
                                if(!model.scene)throw Error('Missing collision proxy scene');
                                proxy={root:model.scene,manifest:collision};
                            }
                            const palette=version==='chunks-v3'&&proxy&&palettePack&&loadPaletteModel ? (await palettePack)?.cityPaletteAlternates(manifest,(url,sha,signal)=>signal&&loadVerifiedVisualModel?loadVerifiedVisualModel(url,sha,undefined,signal):loadPaletteModel(url,sha),(file,sha)=>{
                                // Local tests need no page manifest. The built web app
                                // only asks for an alternative present in its version map.
                                if(typeof document==='undefined')return true;
                                const url=path(version+'/'+file);
                                return new URL(url,document.baseURI).searchParams.get('v')===sha;
                            }) : undefined;
                            const streamed = new CityChunkStream(manifest, file => path(version+'/'+file), loadModel,undefined,palette,priority?(url,signal)=>loadVisualModel(url,undefined,signal):undefined);
                            const alternate=version==='chunks-v3'&&proxy&&loadLosslessCore&&await useLosslessCore&&
                                manifest.core.sha256===cityV3LosslessSourceSha?{file:proceduralLawn?cityV3ProceduralLawnCore:cityV3LosslessCore,load:loadLosslessCore}:undefined;
                            const model = await streamed.loadInitial(initialAspect, initialFog, alternate,(completed,total)=>reportStartup?.({phase:"models",completed,total}));
                            chunkStream = streamed;
                            collisionProxy=proxy;
                            let scenery: Promise<Object3D> | undefined;
                            if (!disableTraffic) loadSceneryActors = () => scenery ??= optionalModel('city.actors.meshopt.glb').then(asset => asset.scene);
                            return model;
                        } catch(error) {
                            console.warn('City pack unavailable; trying the audited fallback:',version,error);
                        }
                    }
                    try {
                        const model = await loadModel(path('city.startup.meshopt.glb'));
                        let scenery: Promise<Object3D> | undefined;
                        if (!disableTraffic) loadSceneryActors = () => scenery ??= optionalModel('city.actors.meshopt.glb').then(asset => asset.scene);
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
    const loadMaps = (deferred=false) => network.then(data => usesOriginalPavingExport(data) && typeof document !== 'undefined'
        ? loadPaving(base,deferred&&priority?url=>background(()=>new TextureLoader().loadAsync(cityAssetUrl(url))):undefined) : undefined);
    const paving = deferVisuals ? undefined : loadMaps();

    // Optional Astra layers for the audited v13 world. A missing layer must not block startup.
    const astraPack = network.then(data =>
        data.exportId === 'actors-runtime-candidate-v13-native-vehicles' && usesOriginalPavingExport(data));
    const optionalAstra = <T,>(label: string, load: () => Promise<T>) => astraPack.then(enabled => enabled
        ? load().catch(error => { console.warn(label + ' could not load:', error); return undefined; })
        : undefined);
    const loadGardens = (deferred=false) => optionalAstra('North gardens', () => deferred?optionalModel('north-gardens-v1/north-gardens.glb'):loadModel(path('north-gardens-v1/north-gardens.glb')));
    const loadArrival = (deferred=false) => optionalAstra('Arrival landscaping', () => deferred?optionalModel('arrival-v1/arrival.glb'):loadModel(path('arrival-v1/arrival.glb')));
    const gardens = deferVisuals ? undefined : loadGardens();
    const arrival = deferVisuals ? undefined : astraStage1 ? loadModel(path('arrival-v1/arrival.glb')) : loadArrival();
    let lateMaps: Awaited<ReturnType<typeof loadMaps>>;
    let optionalStarted=false;
    const loadOptionalVisuals = deferVisuals ? (consume: {
        gardens:(model:Model)=>void; arrival:(model:Model)=>void; maps:(maps:NonNullable<typeof lateMaps>)=>void;
    }) => {
        if(optionalStarted)return;
        optionalStarted=true;
        void loadGardens(true).then(model=>{if(model)consume.gardens(model);});
        void loadArrival(true).then(model=>{if(model)consume.arrival(model);});
        void loadMaps(true).then(maps=>{lateMaps=maps;if(maps)consume.maps(maps);}).catch(()=>{});
    } : undefined;
    const loadSUV = (deferred=false) => optionalAstra('Astra SUV', async () => {
        const [suv, roof] = await Promise.all([
            deferred?optionalModel('north-gardens-v1/suv.glb'):loadModel(path('north-gardens-v1/suv.glb')),
            deferred?optionalModel('north-gardens-v1/roof-accessories.glb'):loadModel(path('north-gardens-v1/roof-accessories.glb')),
        ]);
        return prepareAstraSUV(suv.scene, roof.scene);
    });
    const suvAppearance = deferTraffic || disableTraffic ? undefined : loadSUV();
    let deferredTraffic: Promise<{vehicles:Model;appearance:Awaited<ReturnType<typeof loadSUV>>}>|undefined;
    const loadTrafficModels = deferTraffic&&!disableTraffic ? () => deferredTraffic ??=
        Promise.all([optionalModel('vehicles.glb'),loadSUV(true)]).then(([vehicles,appearance])=>({vehicles,appearance})) : undefined;

    const splitDirectory = 'project-interiors-v1/';
    const splits = deferInteriors ? readJson<unknown>(path(splitDirectory + 'manifest.json')).catch(() => undefined) : undefined;
    const shellBounds=emergeProjects&&deferInteriors?readJson<unknown>(path(splitDirectory+'shell-bounds.json')).catch(()=>undefined):undefined;
    // Only surveyed shells can be deferred. The cafe has certified bounds;
    // in priority mode it is streamed too, without an animated lift.
    const projects = catalog.then(async buildingCatalog => {
        onBuildingCatalog?.(buildingCatalog);
        const { models } = buildingCatalog;
        const manifest = splits && await splits;
        const proxyManifest=shellBounds&&await shellBounds;
        const loadProject = async (data: BuildingModel, pairs: ProjectSplit[]): Promise<{
            data: BuildingModel; model: Model | {scene:Group}; localBounds?:Box3; loadExterior?: (progress?:ModelProgress,signal?:AbortSignal)=>Promise<Model>; loadInterior?: (progress?: ModelProgress,signal?:AbortSignal) => Promise<Model>; loadFacade?: () => Promise<Model>; prefetchInterior?: (signal:AbortSignal)=>Promise<void>;
        }> => {
            const loadShell=async(pair:ProjectSplit,late=false,progress?:ModelProgress,signal?:AbortSignal)=>{
                const original=()=>late?loadVisualModel(path(splitDirectory+pair.shell),progress,signal):loadModel(path(splitDirectory+pair.shell));
                const alternate=meshopt&&loadVerifiedVisualModel&&typeof location!=='undefined'
                    ?compactProjectShell(pair.shell,file=>path(splitDirectory+file),location.search,compactMorphShell):undefined;
                const model=await loadCompactProjectShell(alternate,original,async(url,sha)=>{
                    const loaded=await loadVerifiedVisualModel!(url,sha,progress,signal);
                    if(pair.shell==='QuickVox.shell.glb')loaded.scene.userData.cityCertifiedCompactMorph=true;
                    return loaded;
                });
                if(signal?.aborted)throw signal.reason;
                if(pair.preview)try{model.scene.userData.windowPreview=(await (late?loadVisualModel(path(splitDirectory+pair.preview),undefined,signal):loadModel(path(splitDirectory+pair.preview)))).scene;}catch(error){if(signal?.aborted)throw error;}
                if(signal?.aborted)throw signal.reason;
                return model;
            };
            const roomLoader=(pair:ProjectSplit)=>{
                    const loadInterior = async (progress?: ModelProgress,signal?:AbortSignal) => {
                        const parts: ModelTransferProgress[] = Array.from({length:pair.detail ? 2 : 1},()=>({loaded:0}));
                        const update = (i:number) => (value:ModelTransferProgress) => {
                            parts[i]=value;
                            const loaded=parts.reduce((sum,p)=>sum+p.loaded,0);
                            const total=parts.every(p=>p.total!==undefined) ? parts.reduce((sum,p)=>sum+p.total!,0) : undefined;
                            progress?.({loaded,total,done:parts.every(p=>p.done)});
                        };
                        const room = loadDeferredModel(path(splitDirectory + pair.interior), update(0),signal);
                        if (!pair.detail) return room;
                        const decoration = loadDeferredModel(path(splitDirectory + pair.detail), update(1),signal).catch((error) => {
                            if(signal?.aborted)throw error;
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
                return loadInterior;
            };
            const roomPrefetch=(pair:ProjectSplit)=>loadDeferredModel.prefetch?async(signal:AbortSignal)=>{
                await loadDeferredModel.prefetch!(path(splitDirectory+pair.interior),signal);
                if(pair.detail)await loadDeferredModel.prefetch!(path(splitDirectory+pair.detail),signal);
            }:undefined;
            const facadeLoader=(pair:ProjectSplit)=>pair.facade?()=>optionalModel(splitDirectory+pair.facade!):undefined;
            for(const pair of pairs){
                const localBounds=data.technical_name||priority?readProjectShellBounds(proxyManifest,data,pair.shell):undefined;
                if(localBounds){
                    const loadExterior=async(progress?:ModelProgress,signal?:AbortSignal)=>{
                        const model=await loadShell(pair,true,progress,signal);
                        applyCityPavingPalette(model.scene,undefined,lateMaps,(await placementData).buildings.find(p=>p.modelId===data.id));
                        brightenProjectFacades([model.scene]);return model;
                    };
                    return {data,model:{scene:new Group()},localBounds,loadExterior,loadInterior:roomLoader(pair),loadFacade:facadeLoader(pair),prefetchInterior:roomPrefetch(pair)};
                }
                // Unverified/eager fallbacks still cannot race the city core.
                try{if(priority)await city;return {data,model:await loadShell(pair),loadInterior:roomLoader(pair),loadFacade:facadeLoader(pair),prefetchInterior:roomPrefetch(pair)};}
                catch(error){console.warn('Project shell unavailable; trying a fallback:',error);}
            }
            if(priority)await city;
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

    reportStartup?.({phase:"prepare"});
    if (cityModel.scene) {
        if (gardenModel?.scene) cityModel.scene.add(gardenModel.scene);
        applyCityPavingPalette(cityModel.scene, roadNetwork.citySha256, maps);
        applyCityGrass(cityModel.scene);
        dimBackgroundBuildings(cityModel.scene);
        registerActorMotionPack(cityModel.scene, base, roadNetwork);
        applyCityRiverWater(cityModel.scene,undefined,startRiverEconomy);
    }
    const placements = new Map((buildPlacements.buildings ?? []).map(p => [p.modelId, p]));
    for (const { data, model } of projectModels) {
        if (model.scene) applyCityPavingPalette(model.scene, undefined, maps, placements.get(data.id));
    }
    brightenProjectFacades(projectModels.flatMap(({ data, model }) => data.technical_name && model.scene ? [model.scene] : []));
    return { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
        cityModel, vehicleModels, projectModels, vehicleAppearance, astraStage1: stageProfile, loadSceneryActors, chunkStream, loadTrafficModels, loadOptionalVisuals, collisionProxy,
        // Keep the render-only layer out of the city tree used for routing and collision.
        arrivalOverlay: astraStage1 || gardenModel?.scene ? arrivalModel?.scene : undefined };
}
