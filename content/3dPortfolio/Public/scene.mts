import { cityGalleryProgress, type CityStartupReporter } from './city-startup-screen.mjs';
import { Viewer } from "./index.mjs";
import * as NOTIFICATIONS from "./notification.mjs"
import { RoadNetwork } from "./road_network.mjs";
import { RoadSimulationManager } from "./simulation.mjs";

import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VehicleActor, VehicleSetupData } from "./vehicle.mjs";
import type { AstraStage1 } from './astra-stage1.mjs';
import { loadCityAssets, usesAstraStage1, nearCityScenery } from './city-assets.mjs';
import { markCityShadowMeshes } from './city-shadows.mjs';
import { CityProjectContactShadows } from './city-project-contact-shadows.mjs';
import { updateCityRiverWater, setCityRiverEconomy } from './city-river-water.mjs';
import { ProjectBuilding, ProjectsManager } from "./buildings.mjs";
import { NightLighting } from './lighting.mjs';
import { OverviewCollision } from './overview-collision.mjs';
import { StaticCityBatches, cityStaticBatchTile } from './static-city-batches.mjs';
import { ProjectZeroMorphGeometry } from './project-zero-morph.mjs';
import { mergeSmallCityBatches, smallCityBatchesEnabled } from './static-city-small-batches.mjs';
import { cityUsesMobileGraphics, currentCityGraphics, observeCityGraphics } from './city-quality.mjs';
import { cacheStaticCityWorld, cacheStaticCityBranch, cityStaticCacheEnabled } from './city-static-world.mjs';
import { CityFogCulling } from './city-fog-culling.mjs';
import { installProjectParcelSwap, ProjectParcelSwap } from './project-parcel-swap.mjs';
import { ParcelSwapAccess } from './project-parcel-access.mjs';
import { CityParcelLift } from './city-parcel-lift.mjs';
import { loadCityProjectCatalog, resolveCityStartupOrder, type CityStartupOrder } from './city-project-shell-data.mjs';
import { cityFullFogDistance, CityFogAnchor, cityFogCenter, setCityFogCenter, cityOverviewOrbitLimit } from './city-fog.mjs';
import { StreetCrowd } from './street-crowd.mjs';
import { advanceCityTraffic } from './simulation-step.mjs';
import { CityDeferredTrafficAsset } from './city-deferred-traffic.mjs';
import { installProjectLabels } from './city-project-label-preview.mjs';
import { CityBackgroundPriority, cityNetworkPriorityEnabled } from './city-network-priority.mjs';
import { installCityProjectNavigation, projectNavigationSlug } from './city-project-navigation.mjs';
import { createDeferredCityModelLoader } from './city-deferred-models.mjs';
import { cityChunkViewportDistance, CityChunkCoverage, extremeCityConnection, cityProgressiveStartupFog, type CityChunk, type CityChunkStream } from './city-chunks.mjs';
import { citySha256, supportsCityLosslessWebP, wantsCityLosslessCore, cityLawnMode, cityV3ProceduralLawnCore, type CityCollisionManifest } from './city-collision-assets.mjs';
import { dimBackgroundBuildings } from './city-building-light.mjs';
import { applyCityGrass, isCityLawn } from './city-grass.mjs';
import { applyCityPavingPalette, type PavingMaps } from './city-paving.mjs';
import { cityDebugEnabled } from './debug-controls.mjs';
import { astraSUVId, type VehicleAppearancePart, type VehicleInstanceStyle } from './vehicle-appearance.mjs';

export class Scene {
    readonly vehiclesModelsPoses = new Map<THREE.InstancedMesh, THREE.Object3D[]>();
    private readonly vehicleInstanceStyles = new Map<THREE.InstancedMesh, VehicleInstanceStyle>();
    readonly actors: VehicleActor[] = [];
    readonly network: RoadNetwork;
    readonly roadManager: RoadSimulationManager;
    readonly projectsManager: ProjectsManager;
    readonly projectBuildings: ProjectBuilding[];

    constructor(
        vehicleCatalog: VehicleCatalog,
        roadNetwork: RoadNetworkData,
        simulationZones: SimulationZonesData,
        buildCatalog: BuildingsCatalog,
        buildPlacements: BuildingPlacementsData,
        gltf: GLTF,
        vehiclesLibrary: GLTF | undefined,
        projectBuildings: ProjectBuilding[],
        rContext: RenderContext,
        setup:ViewerSetupData,
        viewer:Viewer,
        suvAppearance?: readonly VehicleAppearancePart[],
        arrivalOverlay?: THREE.Object3D,
        astraStage1?: AstraStage1,
        initialProjectOrder?: readonly string[],
        loadSceneryActors?: () => Promise<THREE.Object3D>,
        chunkStream?: CityChunkStream<GLTF>,
        loadTrafficModels?: () => Promise<{vehicles:GLTF;appearance?:readonly VehicleAppearancePart[]}>,
        disableTraffic = false,
        loadOptionalVisuals?: (consume:{gardens:(model:GLTF)=>void;arrival:(model:GLTF)=>void;maps:(maps:PavingMaps)=>void})=>void,
        collisionProxy?:{root:THREE.Object3D;manifest:CityCollisionManifest},
        progressiveChunks = false,
        initialOrderSource:CityStartupOrder['source']='fresh',
        priority?:CityBackgroundPriority,
    ) {
        if (vehiclesLibrary) this.buildVehicleModels(vehiclesLibrary,suvAppearance);
        this.network = new RoadNetwork(roadNetwork)
        this.roadManager = new RoadSimulationManager(
                simulationZones, this,
                rContext,
                () => vehicleCatalog.models
                    .filter(v=>!!this.findVehicaleInstanceByName(v.id))
                    .map((v) => ({ id: v.id, ...vehicleSettings[v.id] ?? {}, ...defaultVehicleSetting }))
            )
        this.projectBuildings = projectBuildings
        this.projectsManager = new ProjectsManager(buildPlacements, this)

        const vehiclesGroup = new THREE.Group()
        vehiclesGroup.name = "vehiclesGroup"
        rContext.scene.add(vehiclesGroup)

        this.vehiclesModelsPoses.forEach((_, instMesh) => vehiclesGroup.add(instMesh))
        
        const projectsGroup = new THREE.Group()
        projectsGroup.name = "projectsGroup"
        rContext.scene.add(projectsGroup)
        this.projectBuildings.forEach(v => {
            viewer.addMouseInteractible(v)
            v.hideProject()
            v.addTo(projectsGroup)
        })

        rContext.scene.add(gltf.scene);
        // Separate Astra artwork: no layout, path, collision or additional lamp discovery.
        if (arrivalOverlay) rContext.scene.add(arrivalOverlay);
        this.projectsManager.setup()
        this.roadManager.setup(setup, gltf.scene, astraStage1?.byJunction)

        const swap = typeof location === 'undefined' ? undefined
            : ProjectParcelSwap.create(location.search, this.projectBuildings, buildPlacements.buildings);
        const lift = swap || typeof document === 'undefined' ? undefined
            : CityParcelLift.create(this.projectBuildings, buildPlacements.buildings, gltf.scene);
        // Place before lighting, camera collision, pedestrians and the first rendered frame.
        const initialSortApplied = lift?.placeInitial(initialProjectOrder) ?? false;
        installProjectLabels(viewer, rContext, this.projectBuildings);
        const lighting = new NightLighting(rContext.scene, gltf.scene, this.projectBuildings);
        const deferredProjects=this.projectBuildings.filter(project=>project.hasDeferredExterior);
        const prioritizeProjectTransfers=chunkStream?.network.prioritizeProjectTransfers;
        // Failed shells settle too: optional traffic must not starve if an exterior
        // is unavailable. Direct interior navigation keeps priority over scenery.
        const activeProject=()=>{
            const cameraId=rContext.cameraController.navigationRoomId;
            if(cameraId)return cameraId;
            if(typeof location==='undefined')return;
            const requested=new URLSearchParams(location.search).get('project')?.toLowerCase();
            return this.projectBuildings.find(project=>projectNavigationSlug(project)===requested)?.modelId;
        };
        const galleryReady=()=>deferredProjects.every(project=>project.exteriorSettled);
        if(typeof document!=='undefined'){
            const showGallery=cityGalleryProgress(document);let visibleFrame=false;
            const updateGallery=()=>{
                if(!visibleFrame){visibleFrame=true;return;}
                let settled=0,failed=0;
                for(const project of this.projectBuildings){if(project.exteriorSettled)settled++;if(project.exteriorFailed)failed++;}
                const total=this.projectBuildings.length;
                if(settled>=total){
                    showGallery(total,settled,false,failed);
                    viewer.removeEventListener('beforeRender',updateGallery);
                    return;
                }
                showGallery(total,settled,!!activeProject()||rContext.cameraController.isInsideBuilding,failed);
            };
            viewer.addEventListener('beforeRender',updateGallery);
        }
        const allowActorDownloads=()=>priority?priority.backgroundAllowed:(!prioritizeProjectTransfers||galleryReady());
        const background=<T,>(job:()=>Promise<T>)=>priority?priority.run(job):job();
        let priorityFrame=false;
        const initialFocus=new THREE.Vector3(0,2,-20),initialEye=new THREE.Vector3(0,22,12);
        const warmedRooms=new Set<string>();
        const idleCamera=new THREE.Vector3(),idleTarget=new THREE.Vector3();
        let idleSince=performance.now(),nextWarmCheck=0;
        const roomWarmAllowed=typeof location!=='undefined'&&typeof navigator!=='undefined'&&!extremeCityConnection()&&
            ((navigator as Navigator&{deviceMemory?:number}).deviceMemory??4)>2&&
            new URLSearchParams(location.search).get('city-interior-prefetch')!=='0';
        if(priority){
            // Before any optional-lane callbacks, reserve bandwidth for the
            // direct URL destination/current entry. No stale queued chunk jobs.
            viewer.addEventListener('beforeRender',()=>{
                if(!priorityFrame){priorityFrame=true;return;}
                const selected=activeProject(),inside=rContext.cameraController.isInsideBuilding;
                if(selected)for(const project of deferredProjects)if(project.modelId!==selected)project.cancelExteriorPrefetch();
                const backgroundAllowed=!selected&&!inside&&galleryReady();
                const moved=rContext.cameraController.isWalkingStreet||initialFocus.distanceToSquared(rContext.controls.target)>36||
                    rContext.camera.position.distanceToSquared(initialEye)>144;
                priority.setPermissions(backgroundAllowed,!selected&&!inside&&moved,selected);
                const now=performance.now(),camera=rContext.camera,target=rContext.controls.target;
                if(!backgroundAllowed||rContext.cameraController.isWalkingStreet||idleCamera.distanceToSquared(camera.position)>.01||idleTarget.distanceToSquared(target)>.01){
                    priority.pauseInteriors(selected);idleSince=now;idleCamera.copy(camera.position);idleTarget.copy(target);
                }
                if(!roomWarmAllowed||!backgroundAllowed||now-idleSince<1000||now<nextWarmCheck)return;
                nextWarmCheck=now+300;
                camera.updateMatrixWorld();
                const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
                const next=this.projectBuildings.filter(p=>p.prefetchInterior&&!warmedRooms.has(p.modelId))
                    .map(p=>({p,visible:frustum.intersectsBox(p.boudingBox),distance:p.boudingBox.distanceToPoint(camera.position)}))
                    .sort((a,b)=>Number(b.visible)-Number(a.visible)||a.distance-b.distance)[0]?.p;
                if(next)priority.tryStartInterior(next.modelId,async signal=>{
                    try{await next.prefetchInterior!(signal);warmedRooms.add(next.modelId);}
                    catch(error){if(!signal.aborted)warmedRooms.add(next.modelId);}
                });
            });
        }
        if(typeof location!=='undefined'&&new URLSearchParams(location.search).get('city-perf-profile')==='1')
            rContext.scene.userData.cityTransferProfile=()=>({...priority?.profile(),selected:activeProject(),galleryReady:galleryReady(),warmedRooms:[...warmedRooms],inside:rContext.cameraController.isInsideBuilding});
        let outdoorFog = cityFullFogDistance;
        const streamFog = progressiveChunks && !!chunkStream && lighting.usesHorizontalFog;
        let coveredFog = streamFog ? cityProgressiveStartupFog : cityFullFogDistance;
        // Begin in the same fog bank used during streaming, even before the first camera update.
        if(streamFog && rContext.scene.fog instanceof THREE.Fog){
            rContext.scene.fog.far=coveredFog;
            rContext.scene.fog.near=Math.min(84,coveredFog*.66);
        }
        const fogAnchor=new CityFogAnchor(), coverage=new CityChunkCoverage();
        let visualDelta=0;
        // CameraController has already applied the final camera pose before this event.
        viewer.addEventListener('beforeRender',()=>{
            if(lighting.usesHorizontalFog)setCityFogCenter(rContext.camera,
                fogAnchor.update(rContext.camera.position,rContext.controls.target,
                    rContext.cameraController.isOverview,performance.now()));
        });
        let trafficSuppressed = disableTraffic;
        let transportSuppressed = disableTraffic, pedestriansSuppressed = disableTraffic;
        let debugKinds = false, detailedWater = !disableTraffic;
        let activeCrowd: StreetCrowd | undefined, lowActorVisuals=false;
        const lowActorsAllowed=typeof location==='undefined'||new URLSearchParams(location.search).get('city-low-actor-visuals')!=='0';
        let sceneryRoot: THREE.Object3D | undefined, sceneryVisible = true;
        observeCityGraphics(rContext.scene, settings => {
            outdoorFog = settings.fogDistance ?? cityFullFogDistance;
            trafficSuppressed = disableTraffic || settings.trafficEnabled === false;
            debugKinds = settings.transportEnabled !== undefined || settings.pedestriansEnabled !== undefined;
            transportSuppressed = disableTraffic || (settings.transportEnabled ?? settings.trafficEnabled) === false;
            pedestriansSuppressed = disableTraffic || (settings.pedestriansEnabled ?? settings.trafficEnabled) === false;
            if(debugKinds){
                activeCrowd?.setDebugTrafficKinds(!transportSuppressed,!pedestriansSuppressed);
                this.roadManager.setDebugVehiclesEnabled(!transportSuppressed);
            }
            activeCrowd?.setTrafficEnabled(!trafficSuppressed);
            lowActorVisuals=lowActorsAllowed&&cityUsesMobileGraphics()&&settings.simpleGlass===true&&(!settings.shadows||settings.shadowStrength<=0);
            activeCrowd?.setLowVisualCost(lowActorVisuals);
            detailedWater = !disableTraffic && settings.riverEconomy !== true;
            setCityRiverEconomy(gltf.scene,!detailedWater);
        });
        rContext.cameraController.setOverviewCollision(new OverviewCollision(collisionProxy?.root??gltf.scene, this.projectBuildings, (swap ?? lift)?.projects, collisionProxy?.manifest.coords.flatMap(entry=>entry.colliders)??chunkStream?.deferredBounds()),
            () => !!(swap ?? lift)?.active,
            (x,y,z,from) => !transportSuppressed && this.actors.some(actor => actor.blocksStreetFoot(x,y,z,from)));
        // Scene-wide render-only fog culling integrated with ChatGPT assistance.
        const mobileBatches=cityUsesMobileGraphics();
        const foliageMode=typeof location==='undefined'?null:new URLSearchParams(location.search).get('city-foliage-lod');
        const foliageCanvas=typeof document==='undefined'?undefined:document.querySelector<HTMLCanvasElement>(setup.canvasSelector);
        let foliage:import('./city-foliage-lod.mjs').CityFoliageLOD|undefined,foliageLoading=false;
        // Distant, subpixel geometry is only simplified in the mobile adaptive
        // and economy tiers (or an explicit diagnostic). Delay the optional code and index
        // preparation until after the initial city frame.
        if(foliageMode!=='0'&&(mobileBatches||foliageMode==='1')&&foliageCanvas){
            viewer.addEventListener('beforeRender',()=>{
                const settings=currentCityGraphics(rContext.scene);
                const enabled=foliageMode==='1'||(mobileBatches&&settings?.simpleGlass===true);
                if(enabled&&!foliage&&!foliageLoading){
                    foliageLoading=true;
                    setTimeout(()=>void background(()=>import('./city-foliage-lod.mjs')).then(({CityFoliageLOD})=>{
                        foliage=new CityFoliageLOD();
                        foliage.track(gltf.scene);
                        if(new URLSearchParams(location.search).get('city-perf-profile')==='1')
                            rContext.scene.userData.cityFoliageProfile=()=>foliage!.profile();
                    }).catch(error=>console.warn('Optional distant foliage LOD unavailable:',error)),0);
                }
                foliage?.update(rContext.camera,foliageCanvas.height,enabled);
            });
        }
        const batchTile=cityStaticBatchTile(typeof location==='undefined'?'':location.search,mobileBatches);
        const pruneBatches=typeof location==='undefined'||new URLSearchParams(location.search).get('city-static-group-prune')!=='0';
        const batchTotals={sources:0,instances:0,prunedGroups:0,skippedChildren:0};
        const smallBatchTotals={sources:0,batches:0,vertices:0,indices:0};
        const smallBatches=smallCityBatchesEnabled(typeof location==='undefined'?'':location.search,mobileBatches,!!collisionProxy);
        const batchStatic=(root:THREE.Object3D)=>{
            const {stats}=new StaticCityBatches(root,mobileBatches,batchTile,pruneBatches);
            for(const key of Object.keys(stats) as (keyof typeof stats)[])batchTotals[key]+=stats[key];
            if(smallBatches){
                const small=mergeSmallCityBatches(root);
                for(const key of Object.keys(small) as (keyof typeof small)[])smallBatchTotals[key]+=small[key];
            }
        };
        if(typeof location!=='undefined'&&new URLSearchParams(location.search).get('city-perf-profile')==='1')
            rContext.scene.userData.cityBatchProfile=()=>({...batchTotals,...(smallBatches?{smallBatches:{...smallBatchTotals}}:{})});
        batchStatic(gltf.scene);
        const indoorLod = typeof location === 'undefined' || new URLSearchParams(location.search).get('project-lod') !== '0';
        const closedRoom = () => indoorLod && rContext.cameraController.interiorBuildingId === 'building.avenue.03'
            ? rContext.cameraController.interiorBuildingId : undefined;
        let hiddenFor: string | undefined;
        const fogCulling = new CityFogCulling();
        fogCulling.trackStatic(gltf.scene);
        const movable = (swap ?? lift)?.projects;
        if (!movable) fogCulling.trackStatic(projectsGroup);
        else for (const project of this.projectBuildings) {
            if (!movable.includes(project)) fogCulling.trackStatic(project.exteriorRoot);
        }
        if (arrivalOverlay) fogCulling.trackStatic(arrivalOverlay);
        let latePaving:PavingMaps|undefined;
        if(loadOptionalVisuals) viewer.addEventListener('beforeRender',()=>{
            // Schedule outside the startup/first paint path. Each resource is independent.
            setTimeout(()=>loadOptionalVisuals({
                gardens:model=>{
                    const root=model.scene;
                    batchStatic(root);markCityShadowMeshes(root);
                    void viewer.prepareModels([root]).catch(()=>undefined).then(()=>{
                        gltf.scene.add(root);fogCulling.trackStatic(root);cacheStaticCityBranch(gltf.scene,root);foliage?.track(root);
                    });
                },
                arrival:model=>{
                    arrivalOverlay=model.scene;arrivalOverlay.visible=!closedRoom();
                    markCityShadowMeshes(arrivalOverlay);rContext.scene.add(arrivalOverlay);fogCulling.trackStatic(arrivalOverlay);
                },
                maps:maps=>{
                    latePaving=maps;
                    applyCityPavingPalette(gltf.scene,roadNetwork.citySha256,maps);
                    for(const project of this.projectBuildings){
                        applyCityPavingPalette(project.exteriorRoot,undefined,maps,buildPlacements.buildings.find(p=>p.modelId===project.modelId));
                    }
                },
            }),150);
        },{once:true});
        if (chunkStream) {
            // Late houses contain no path, lamp or interaction anchors. Their colliders
            // were registered from the manifest before first render.
            let lastCheck = -Infinity, firstFrame = true;
            const lastEye=new THREE.Vector3(Infinity,Infinity,Infinity), lastRotation=new THREE.Quaternion();
            const lastAnchor=new THREE.Vector3(Infinity,Infinity,Infinity);
            if(typeof location!=='undefined'&&new URLSearchParams(location.search).get('city-perf-profile')==='1')
                rContext.scene.userData.cityChunkProfile=()=>chunkStream.profile();
            viewer.addEventListener('beforeRender', () => {
                const first=firstFrame;firstFrame=false;
                const now = performance.now(),camera=rContext.camera;
                if(rContext.cameraController.isInsideBuilding)return;
                const center=cityFogCenter(camera);
                if(!first&&now-lastCheck<150&&lastEye.distanceToSquared(camera.position)<.5&&
                    lastAnchor.distanceToSquared(center)<.5&&lastRotation.angleTo(camera.quaternion)<.04)return;
                lastCheck=now;lastEye.copy(camera.position);lastAnchor.copy(center);lastRotation.copy(camera.quaternion);
                const {x,z}=center;
                coverage.begin(x,z,rContext.cameraController.isOverview);
                camera.updateMatrixWorld();
                const viewportDistance = cityChunkViewportDistance(camera,x,z,outdoorFog);
                const viewportCache = new Map<CityChunk,number>();
                const distance = (chunk:CityChunk)=>{
                    let value=viewportCache.get(chunk);
                    if(value===undefined){value=viewportDistance(chunk);viewportCache.set(chunk,value);}
                    return value;
                };
                const stableDistance=(chunk:CityChunk)=>coverage.distance(chunk,distance(chunk));
                const visible=(chunk:CityChunk)=>Number.isFinite(stableDistance(chunk));
                if(streamFog)coveredFog=chunkStream.coveredFogDistance(x,z,outdoorFog,visible,stableDistance);
                // Compute first-view coverage, but keep new transfers out of the first-draw path.
                if(first)return;
                // Keep nearby coverage available after movement, but during the
                // project phase do not start far/speculative chunks.
                const nearOnly=!!priority&&!priority.backgroundAllowed;
                if(priority&&nearOnly&&!priority.nearAllowed)return;
                chunkStream.update(x,z,outdoorFog,async model => {
                    const root=model.scene;
                    dimBackgroundBuildings(root);
                    applyCityGrass(root);
                    batchStatic(root);
                    markCityShadowMeshes(root);
                    await viewer.prepareModels([root]).catch(() => undefined);
                    gltf.scene.add(root);
                    fogCulling.trackStatic(root);
                    cacheStaticCityBranch(gltf.scene,root);
                    foliage?.track(root);
                },visible,priority?{nearOnly,start:(task,urgent)=>priority.tryStartChunk(task,nearOnly||(urgent&&priority.nearAllowed))}:undefined);
            });
        }
        viewer.addEventListener('beforeRender',()=>{
            const fog=rContext.scene.fog;
            if(!(fog instanceof THREE.Fog)||!lighting.usesHorizontalFog)return;
            const shortRange=indoorLod&&rContext.cameraController.isInsideBuilding;
            const far=shortRange?Math.min(outdoorFog,78):Math.min(outdoorFog,coveredFog);
            const near=shortRange?Math.min(40,far*.66):Math.min(84,far*.66);
            const rate=streamFog&&!shortRange?(far>fog.far?2.6:12):7;
            const blend=1-Math.exp(-Math.max(0,Math.min(visualDelta,.15))*rate);
            // Newly exposed unloaded geometry must never peek through while the fog contracts.
            if(streamFog&&!shortRange&&coveredFog<outdoorFog&&far<fog.far){
                fog.far=far;fog.near=Math.min(fog.near,near);
            }else{
                fog.far=THREE.MathUtils.lerp(fog.far,far,blend);
                fog.near=THREE.MathUtils.lerp(fog.near,near,blend);
            }
        });
        if (loadSceneryActors) {
            const scenery = new CityDeferredTrafficAsset(loadSceneryActors, async props => {
                markCityShadowMeshes(props);
                await viewer.prepareModels([props]).catch(() => undefined);
                return props;
            }, props => {
                sceneryRoot=props;sceneryVisible=props.visible;
                gltf.scene.add(props);fogCulling.trackStatic(props);
            }, error => console.warn("Optional static city actors could not load:", error));
            let visibleFrame=false;
            viewer.addEventListener("beforeRender", () => {
                if(!visibleFrame){visibleFrame=true;return;}
                const { x, z } = rContext.camera.position;
                scenery.update(!transportSuppressed && allowActorDownloads() && !rContext.cameraController.isInsideBuilding && nearCityScenery(x,z));
            });
        }
        if (astraStage1 && typeof location !== "undefined" && new URLSearchParams(location.search).get("city-banners") !== "0") {
            viewer.addEventListener("beforeRender", () => {
                setTimeout(() => void background(()=>import("./city-billboards.mjs")).then(({ installCityBillboards }) =>
                    installCityBillboards(gltf.scene, item => viewer.addMouseInteractible(item),
                    group => fogCulling.trackStatic(group), update => viewer.addEventListener("beforeRender", () => {
                        if (rContext.cameraController.isOverview || rContext.cameraController.isWalkingStreet) update(rContext.camera.position);
                    }), rContext.camera, rContext.cameraController,background)).catch(error => console.warn("Optional city billboards could not load:", error)), 650);
            }, {once:true});
        }
        // The audited signs are a visual layer. Leave the initial city frame and collision setup alone.
        if (typeof location !== "undefined" && new URLSearchParams(location.search).get("project-signs") !== "0") {
            viewer.addEventListener("beforeRender", async () => {
                for (const project of this.projectBuildings) {
                    if (!project.canLoadFacade) continue;
                    // Keep the queue moving even on frames with no browser idle time.
                    await new Promise<void>(resolve => setTimeout(resolve,260));
                    void project.addFacadeArtwork(root => {
                        if (!movable?.includes(project)) fogCulling.trackStatic(root);
                    });
                }
            }, {once:true});
        }
        // Boat routes use the same elapsed simulation time as street traffic (ChatGPT-assisted).
        let riverTrafficSeconds = 0;
        viewer.addEventListener("beforeRender", () => {
            const room = closedRoom();
            if (room !== hiddenFor) {
                hiddenFor = room;
                gltf.scene.visible = !room;
                if (arrivalOverlay) arrivalOverlay.visible = !room;
                for (const project of this.projectBuildings) project.setClosedRoomVisibility(room);
            }
            vehiclesGroup.visible = !room && !transportSuppressed;
            crowd.group.visible = !room && !trafficSuppressed;
            if(sceneryRoot)sceneryRoot.visible = sceneryVisible && !room && !transportSuppressed;
            // The windowless Lava room keeps its own exterior platform as a doorstep.
            // Retain the city and simulation in memory for an immediate return.
            if (room) return;
            if(lowActorVisuals)crowd.cullOutsideViewForEconomy(rContext.camera);
            updateCityRiverWater(gltf.scene, rContext.camera, undefined, riverTrafficSeconds, true);
            const fog = rContext.scene.fog;
            fogCulling.setView(rContext.camera, lighting.usesHorizontalFog && fog instanceof THREE.Fog ? fog.far : undefined);
            if (!transportSuppressed) for (const [mesh, poses] of this.vehiclesModelsPoses) {
                fogCulling.writeVehicleInstances(mesh, poses, this.vehicleInstanceStyles.get(mesh));
            }
        });
        rContext.controls.object.position.set(0, 22, 12);
        rContext.controls.target.set(0, 2, -20);

        rContext.controls.maxPolarAngle = THREE.MathUtils.degToRad(90);

        rContext.controls.maxDistance = cityOverviewOrbitLimit
        rContext.controls.enablePan = true;
        rContext.controls.screenSpacePanning = false

        // Art-directed riders are in the city; the animated pedestrians stay lazy (ChatGPT-assisted).
        const crowd = StreetCrowd.create(this.network.data, gltf.scene,
            edgeId => this.roadManager.canPedestrianEnter(edgeId), roots => viewer.prepareModels(roots), astraStage1, loadSceneryActors, disableTraffic, collisionProxy?.root, !trafficSuppressed && !debugKinds,priority);
        if(debugKinds){crowd.setDebugTrafficKinds(!transportSuppressed,!pedestriansSuppressed);crowd.setTrafficEnabled(!trafficSuppressed);}
        activeCrowd=crowd;crowd.setLowVisualCost(lowActorVisuals);
        rContext.scene.add(crowd.group);
        if(loadTrafficModels) {
            const vehicles = new CityDeferredTrafficAsset(loadTrafficModels, async ({vehicles,appearance}) => {
                this.buildVehicleModels(vehicles,appearance);
                const models=[...this.vehiclesModelsPoses.keys()];
                for(const mesh of models) markCityShadowMeshes(mesh);
                await viewer.prepareModels(models).catch(()=>undefined);
                return models;
            }, models => {
                for(const mesh of models) vehiclesGroup.add(mesh);
                this.roadManager.populateVehicles(setup,true);
            }, error=>console.warn("Optional vehicle traffic unavailable:",error));
            let visibleFrame=false;
            viewer.addEventListener("beforeRender", () => {
                if(!visibleFrame){visibleFrame=true;return;}
                vehicles.update(!transportSuppressed && allowActorDownloads());
            });
        }
        if (swap) {
            const access = new ParcelSwapAccess(swap, crowd, rContext.scene);
            installProjectParcelSwap(viewer, swap, () => {
                access.finish();
                lighting.refreshRoomLocations();
            }, () => access.prepare());
        } else if (lift) {
            lift.connect(crowd, gltf.scene);
            installProjectParcelSwap(viewer, lift, () => lighting.refreshRoomLocations(),
                () => lift.prepare(), () => lift.cancel(), initialSortApplied, undefined,initialOrderSource);
        }
        const morphChoice=typeof location==='undefined'?null:new URLSearchParams(location.search).get('project-zero-morph');
        const zeroMorphs=morphChoice==='1'||(mobileBatches&&morphChoice!=='0'&&typeof location!=='undefined'&&!cityDebugEnabled(location.search))
            ?new ProjectZeroMorphGeometry():undefined;
        const trackProjectMorph=(root:THREE.Object3D)=>{
            // The loaded asset is byte-certified, not merely a model name.
            if(zeroMorphs)root.traverse(o=>{if(o.userData.cityCertifiedCompactMorph===true)zeroMorphs.track(o);});
        };
        if(zeroMorphs){
            for(const project of this.projectBuildings)if(project.modelId==='building.avenue.06'&&!project.hasDeferredExterior)trackProjectMorph(project.exteriorRoot);
            viewer.addEventListener('beforeRender',()=>zeroMorphs.update());
            if(new URLSearchParams(location.search).get('city-perf-profile')==='1')rContext.scene.userData.cityZeroMorphProfile=()=>({...zeroMorphs.stats});
        }
        const contactShadows=typeof location!=='undefined'&&new URLSearchParams(location.search).get('project-contact-shadows')!=='1'
            ? undefined : new CityProjectContactShadows(this.projectBuildings);
        if(deferredProjects.length){
            const signEnabled=typeof location==='undefined'||new URLSearchParams(location.search).get('project-signs')!=='0';
            for(const project of deferredProjects){
                lift?.waitForStartup(project);
                project.onExteriorMount(async root=>{
                    if(latePaving)applyCityPavingPalette(project.exteriorRoot,undefined,latePaving,buildPlacements.buildings.find(p=>p.modelId===project.modelId));
                    if(!movable?.includes(project))fogCulling.trackStatic(root);
                    if(lift){
                        while(lift.active)await new Promise<void>(resolve=>setTimeout(resolve,100));
                        await lift.emergeStartup(project);
                    }
                    if(signEnabled)void project.addFacadeArtwork(sign=>{if(!movable?.includes(project))fogCulling.trackStatic(sign);});
                },root=>{if(project.modelId==='building.avenue.06')trackProjectMorph(root);lift?.prepareStartupVisual(root);});
            }
            // Do not wait for a full shell set. Download nearer visible lots first,
            // then the rest, while the original dark lift apertures mark the pending lots.
            let visibleFrame=false,activeLoads=0,nextCheck=0;
            viewer.addEventListener('beforeRender',()=>{
                if(!visibleFrame){visibleFrame=true;return;}
                // In the gallery phase all remaining facades enter the browser
                // network queue together. The browser controls actual connection
                // parallelism; GPU preflight still serializes heavy preparation.
                // An explicit project destination suspends unrelated facades.
                const now=performance.now(), limit=priority?deferredProjects.length:Math.min(2,chunkStream?.network.concurrency??1);
                if(now<nextCheck||activeLoads>=limit||rContext.cameraController.isInsideBuilding||lift?.active||priority&&activeProject())return;
                nextCheck=now+120;
                const camera=rContext.camera;camera.updateMatrixWorld();
                const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
                const list=deferredProjects.filter(project=>project.canPrefetchExterior)
                    .map(project=>({project,visible:frustum.intersectsBox(project.boudingBox),distance:project.boudingBox.distanceToPoint(camera.position)}))
                    .sort((a,b)=>Number(b.visible)-Number(a.visible)||a.distance-b.distance);
                for(const {project} of list.slice(0,limit-activeLoads)){
                    activeLoads++;
                    void project.ensureExterior(undefined,!!priority).catch(error=>{if(!(error instanceof DOMException&&error.name==='AbortError'))lift?.finishStartup(project);}).finally(()=>activeLoads--);
                }
            });
            viewer.addEventListener('loop',({realDelta})=>lift?.advanceStartup(realDelta));
        }
        // Install after the lift aperture shader so its clipping/fade remains intact.

        contactShadows?.install(gltf.scene);
        contactShadows?.update();
        viewer.addEventListener('beforeRender',()=>contactShadows?.update());
        if(cityStaticCacheEnabled(typeof location==='undefined'?'':location.search,mobileBatches))cacheStaticCityWorld(gltf.scene);
        this.roadManager.setOccupiedCrosswalks(crowd.traffic.occupiedCrosswalks, crowd.traffic.waitingCrosswalks,
            crowd.traffic.readyPriorityCrosswalks);
        if (typeof document !== "undefined" && document.getElementById("download-city-diagnostics")) {
            void import("./scene-diagnostics.mjs").then(({ attachSceneDiagnostics }) =>
                attachSceneDiagnostics(viewer, { render: rContext, setup, network: this.network.data, crowd,
                    roadActors: this.actors, instancePoses: this.vehiclesModelsPoses,
                    signal: id => this.roadManager.readPedestrianDiagnostic(id) }))
                .catch(error => console.warn("Optional scene diagnostics unavailable:", error));
        }
        const ordinarySpawning=typeof location!=='undefined'&&!cityDebugEnabled(location.search);
        let peopleLoadStarted = false;
        viewer.addEventListener("loop", ({ delta, realDelta }) => {
            const count = pedestriansSuppressed ? 0 : setup.pedestrianCountGetter();
            if (count > 0 && !peopleLoadStarted && allowActorDownloads()) {
                peopleLoadStarted = true;
                void crowd.loadPedestrians(setup.initialCityPackUrl).catch(error => console.warn("Pedestrian traffic could not load:", error));
            }
            if(!pedestriansSuppressed) crowd.setPopulation(count,delta,ordinarySpawning?rContext.camera:undefined,rContext.scene.fog instanceof THREE.Fog?rContext.scene.fog.far:undefined);
            // A hidden pedestrian must still be able to clear a lift hatch during sorting.
            // Keep rendering/population suppressed and freeze again after settlement or cancellation.
            const advanced = this.loop(delta, crowd, rContext.cameraController.streetFootPosition,
                !trafficSuppressed, lift?.needsTrafficClearance === true,!transportSuppressed,debugKinds && detailedWater);
            riverTrafficSeconds += advanced;
            const isOverview = rContext.cameraController.isOverview;
            lighting.update(isOverview ? rContext.controls.target : rContext.camera.position, isOverview,
                rContext.cameraController.activeRoomLighting);
            visualDelta=realDelta;
            const fog=rContext.scene.fog;
            if (!trafficSuppressed && !closedRoom()) crowd.updateVisuals(advanced, rContext.camera, lighting.usesHorizontalFog && fog instanceof THREE.Fog ? fog.far : undefined, allowActorDownloads());
        });
    }

    public static async load(viewer:Viewer, setup:ViewerSetupData, reportStartup?:CityStartupReporter) {
        const rContext = viewer.getContext();
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
        const debugPair = params.get('debug') === '1' && params.get('project-swap') === '1';
        const browsing = typeof document !== 'undefined';
        const debug = cityDebugEnabled(params.toString());
        const disableTraffic = browsing && !debug && extremeCityConnection();
        const progressiveChunks = browsing && !debug && params.get('startup-chunk-fog')!=='0' &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const priority=browsing&&cityNetworkPriorityEnabled(params.toString())&&!debugPair?new CityBackgroundPriority():undefined;
        let catalog = browsing&&!priority ? loadCityProjectCatalog().catch(() => undefined) : undefined;
        const loadVerifiedModel=async(url:string,sha:string)=>{
            const response=await fetch(url);
            if(!response.ok)throw Error(`City verified asset: HTTP ${response.status}`);
            const bytes=await response.arrayBuffer();
            if(await citySha256(bytes)!==sha)throw Error('City verified asset SHA-256 mismatch');
            return loader.parseAsync(bytes,THREE.LoaderUtils.extractUrlBase(url));
        };
        // The tiny decoder probe runs alongside manifest/network loading; do not introduce
        // a new blocking step before issuing the initial city asset requests.
        const lawnMode=cityLawnMode(params.toString(),debug);
        const proceduralLawn=lawnMode==='shader'||lawnMode==='tile';
        const useLosslessCore=browsing&&(proceduralLawn||wantsCityLosslessCore(params.toString(),debug))&&params.get('core-lossless')!=='0'?supportsCityLosslessWebP():false;
        // Reuse progress-aware transfer bookkeeping. Verify candidate bytes
        // before GLTFLoader sees them; a corrupt alternate falls back.
        const verifiedVisualLoader=createDeferredCityModelLoader(async(bytes,url)=>{
            const expected=new URL(url,document.baseURI).searchParams.get('v');
            if(!expected||await citySha256(bytes)!==expected)throw Error('Compact project shell SHA-256 mismatch');
            const model=await loader.parseAsync(bytes,THREE.LoaderUtils.extractUrlBase(url));
            const textures=await model.parser.getDependencies('texture');
            if(textures.some(texture=>!(texture instanceof THREE.Texture)||!texture.image?.width||!texture.image?.height))
                throw Error('Compact project shell texture decode incomplete');
            return model;
        },0);
        const wantsInitialOrder=!debugPair&&browsing&&document.getElementById('city-project-sort');

        const { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
            cityModel: gltf, vehicleModels: vehiclesLibrary, projectModels, vehicleAppearance, arrivalOverlay, astraStage1, loadSceneryActors, chunkStream, loadTrafficModels, loadOptionalVisuals, collisionProxy } =
            await loadCityAssets(setup.initialCityPackUrl, url => loader.loadAsync(url), { priority,reportStartup,meshopt: MeshoptDecoder.supported,
                astraStage1: usesAstraStage1(typeof location === 'undefined' ? '' : location.search),
                splitStartup: browsing,
                deferTraffic: browsing && (!!priority||!debug || currentCityGraphics(rContext.scene)?.transportEnabled === false),
                deferVisuals: browsing && !debugPair,
                emergeProjects: browsing && !debugPair && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
                loadVisualModel: createDeferredCityModelLoader((bytes,url)=>loader.parseAsync(bytes,THREE.LoaderUtils.extractUrlBase(url)),0),
                compactMorphShell:cityUsesMobileGraphics(),
                loadVerifiedVisualModel:(url,sha,progress,signal)=>new URL(url,document.baseURI).searchParams.get('v')===sha
                    ?verifiedVisualLoader(url,progress,signal):Promise.reject(Error('Unverified compact project URL')),
                disableTraffic,
                startRiverEconomy: disableTraffic || currentCityGraphics(rContext.scene)?.riverEconomy === true,
                initialAspect: rContext.camera.aspect,
                initialFog: progressiveChunks ? cityProgressiveStartupFog : undefined,
                deferInteriors: params.get('project-lod') !== '0',
                loadCollisionModel: loadVerifiedModel,
                loadPaletteModel: loadVerifiedModel,
                useLosslessCore,
                proceduralLawn,
                loadLosslessCore: async (url,sha)=>{
                    const model=await loadVerifiedModel(url,sha);
                    // GLTFLoader can tolerate a missing image. Treat any missing texture as
                    // a compatibility failure, rather than reveal black roads or buildings.
                    const textures=await model.parser.getDependencies('texture');
                    if(!textures.length||textures.some(texture=>!(texture instanceof THREE.Texture)||
                        !texture.image?.width||!texture.image?.height))throw Error('Lossless core texture decode incomplete');
                    if(sha===cityV3ProceduralLawnCore.sha256 && lawnMode==='tile')model.scene.traverse(o=>{
                        if(!(o instanceof THREE.Mesh))return;
                        for(const material of Array.isArray(o.material)?o.material:[o.material])if(isCityLawn(material)){
                            material.userData.cityProceduralLawnTileOnly=true;
                            material.roughness=1;
                        }
                    });
                    return model;
                },
                loadDeferredModel: createDeferredCityModelLoader((bytes, url) => loader.parseAsync(bytes, THREE.LoaderUtils.extractUrlBase(url)), cityUsesMobileGraphics() ? 8 * 1024 * 1024 : 24 * 1024 * 1024),
            });

        if(browsing)performance.mark('city-assets-ready');
        if(priority)catalog=loadCityProjectCatalog().catch(()=>undefined);
        const initialOrder=wantsInitialOrder?await resolveCityStartupOrder(catalog):{source:'authored' as const};
        const result=new Scene(
            vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements, gltf, vehiclesLibrary,
            projectModels.map(({ data, model, loadInterior, loadFacade,localBounds,loadExterior,prefetchInterior }) =>
                new ProjectBuilding(data, model.scene, () => rContext, loadInterior, roots => viewer.prepareModels(roots), loadFacade,localBounds,loadExterior,prefetchInterior)),
            rContext,
            setup,
            viewer,
            vehicleAppearance,
            arrivalOverlay,
            astraStage1,
            initialOrder.order,
            loadSceneryActors,
            chunkStream,
            loadTrafficModels,
            disableTraffic,
            loadOptionalVisuals,
            collisionProxy,
            progressiveChunks,
            initialOrder.source,
            priority,
        )
        if(browsing)performance.mark('city-scene-ready');
        return result;
    }

    private buildVehicleModels(vehiclesLibrary: GLTF,suvAppearance?:readonly VehicleAppearancePart[]):void {
        for (const [mesh,poses] of new Map<THREE.InstancedMesh,THREE.Object3D[]>(vehiclesLibrary.scene.children.filter((object): object is THREE.Mesh =>
                    object instanceof THREE.Mesh
                ).map((model) => {
                    let instMesh = new THREE.InstancedMesh(model.geometry, model.material, MAX_INSTANCED_MESH);
                    instMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
                    instMesh.name = model.name
                    instMesh.count = 0
                    model.geometry.computeBoundingBox()
                    return [instMesh, []];
                })
            )) this.vehiclesModelsPoses.set(mesh,poses);
        // Split only the Astra SUV; all parts share the poses owned by the existing actor pool.
        const originalSUV = suvAppearance?.length ? this.findVehicaleInstanceByName(astraSUVId) : undefined;
        if (originalSUV && suvAppearance) {
            const [original, poses] = originalSUV;
            this.vehiclesModelsPoses.delete(original);
            original.dispose();
            for (const [i, { mesh, style }] of suvAppearance.entries()) {
                const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, MAX_INSTANCED_MESH);
                batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
                batch.name = i === 0 ? original.name : original.name + '.appearance.' + i;
                // Simulation keeps its original full-body bounds, not the painted subset or optional rack.
                if (i === 0) batch.geometry.boundingBox = original.geometry.boundingBox!.clone();
                batch.count = 0;
                this.vehiclesModelsPoses.set(batch, poses);
                if (style) this.vehicleInstanceStyles.set(batch, style);
            }
        }
    }

    loop(delta: DeltaTime, crowd: StreetCrowd, streetVisitor?: THREE.Vector3, enabled = true, clearance = false, vehiclesEnabled = enabled, waterOnly = false): number {
        return advanceCityTraffic(delta,enabled||waterOnly,clearance,step => {
            if(enabled||clearance)this.roadManager.updateControllers(step);
            if(vehiclesEnabled){
                this.actors.forEach(a => a.update(step, streetVisitor));
                this.roadManager.update(step);
            }
            if(enabled||clearance)crowd.advanceTraffic(step,!enabled);
        },step=>{
            this.roadManager.updateControllers(step);
            crowd.advanceTraffic(step,true);
        });
    }

    findVehicaleInstanceByName(name: string) : [THREE.InstancedMesh, THREE.Object3D[]] | undefined {
        for (const [key, value] of this.vehiclesModelsPoses) {
            if (key.name == name.replaceAll(".", "")) return [key, value];
        }
        return undefined;
    }
}

const MAX_INSTANCED_MESH = 1000

const vehicleSettings: Record<string, Partial<VehicleSetupData>> = {
    'vehicle.ambulance.white.v1': { speed: 6 },
    'vehicle.roadster.red.v1': { speed: 12 },
}

const defaultVehicleSetting: VehicleSetupData = {speed: 15, rotatingSpeed: 8}


export async function setup(viewer:Viewer, setup:ViewerSetupData, reportStartup?:CityStartupReporter) {
    const scene = await Scene.load(viewer, setup, reportStartup);
    installCityProjectNavigation(viewer, viewer.getContext().cameraController, scene.projectBuildings, loadCityProjectCatalog());
}
