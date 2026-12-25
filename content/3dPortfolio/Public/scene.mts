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
import { updateCityRiverWater } from './city-river-water.mjs';
import { ProjectBuilding, ProjectsManager } from "./buildings.mjs";
import { NightLighting } from './lighting.mjs';
import { OverviewCollision } from './overview-collision.mjs';
import { StaticCityBatches } from './static-city-batches.mjs';
import { cityUsesMobileGraphics, observeCityGraphics } from './city-quality.mjs';
import { cacheStaticCityWorld } from './city-static-world.mjs';
import { CityFogCulling } from './city-fog-culling.mjs';
import { installProjectParcelSwap, ProjectParcelSwap } from './project-parcel-swap.mjs';
import { ParcelSwapAccess } from './project-parcel-access.mjs';
import { CityParcelLift } from './city-parcel-lift.mjs';
import { parcelOrderFromCatalog } from './project-parcel-sort.mjs';
import { loadCityProjectCatalog } from './project-exhibits.mjs';
import { cityFullFogDistance, cityOverviewOrbitLimit } from './city-fog.mjs';
import { StreetCrowd } from './street-crowd.mjs';
import { advanceCitySimulation } from './simulation-step.mjs';
import { attachSceneDiagnostics } from './scene-diagnostics.mjs';
import { installCityBillboards } from './city-billboards.mjs';
import { installProjectLabels } from './city-project-label-preview.mjs';
import { installCityProjectNavigation } from './city-project-navigation.mjs';
import { createDeferredCityModelLoader } from './city-deferred-models.mjs';
import { astraSUVId, type VehicleAppearancePart, type VehicleInstanceStyle } from './vehicle-appearance.mjs';

export class Scene {
    readonly vehiclesModelsPoses: Map<THREE.InstancedMesh, THREE.Object3D[]>;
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
        vehiclesLibrary: GLTF,
        projectBuildings: ProjectBuilding[],
        rContext: RenderContext,
        setup:ViewerSetupData,
        viewer:Viewer,
        suvAppearance?: readonly VehicleAppearancePart[],
        arrivalOverlay?: THREE.Object3D,
        astraStage1?: AstraStage1,
        initialProjectOrder?: readonly string[],
        loadSceneryActors?: () => Promise<THREE.Object3D>,
    ) {
        this.vehiclesModelsPoses = new Map(vehiclesLibrary.scene.children.filter((object): object is THREE.Mesh =>
                    object instanceof THREE.Mesh
                ).map((model) => {
                    let instMesh = new THREE.InstancedMesh(model.geometry, model.material, MAX_INSTANCED_MESH);
                    instMesh.name = model.name
                    instMesh.count = 0
                    model.geometry.computeBoundingBox()
                    return [instMesh, []];
                })
            )
        // Split only the Astra SUV; all parts share the poses owned by the existing actor pool.
        const originalSUV = suvAppearance?.length ? this.findVehicaleInstanceByName(astraSUVId) : undefined;
        if (originalSUV && suvAppearance) {
            const [original, poses] = originalSUV;
            this.vehiclesModelsPoses.delete(original);
            original.dispose();
            for (const [i, { mesh, style }] of suvAppearance.entries()) {
                const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, MAX_INSTANCED_MESH);
                batch.name = i === 0 ? original.name : original.name + '.appearance.' + i;
                // Simulation keeps its original full-body bounds, not the painted subset or optional rack.
                if (i === 0) batch.geometry.boundingBox = original.geometry.boundingBox!.clone();
                batch.count = 0;
                this.vehiclesModelsPoses.set(batch, poses);
                if (style) this.vehicleInstanceStyles.set(batch, style);
            }
        }
        this.network = new RoadNetwork(roadNetwork)
        this.roadManager = new RoadSimulationManager(
                simulationZones, this,
                rContext,
                () => vehicleCatalog.models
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
        let outdoorFog = cityFullFogDistance;
        observeCityGraphics(rContext.scene, settings => {
            outdoorFog = settings.fogDistance ?? cityFullFogDistance;
        });
        rContext.cameraController.setOverviewCollision(new OverviewCollision(gltf.scene, this.projectBuildings, (swap ?? lift)?.projects),
            () => !!(swap ?? lift)?.active,
            (x,y,z,from) => this.actors.some(actor => actor.blocksStreetFoot(x,y,z,from)));
        // Scene-wide render-only fog culling integrated with ChatGPT assistance.
        new StaticCityBatches(gltf.scene, cityUsesMobileGraphics());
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
        if (loadSceneryActors) {
            let requested = false;
            viewer.addEventListener('beforeRender', () => {
                const { x, z } = rContext.camera.position;
                if (requested || rContext.cameraController.isInsideBuilding || !nearCityScenery(x, z)) return;
                requested = true;
                void loadSceneryActors().then(async props => {
                    markCityShadowMeshes(props);
                    await viewer.prepareModels([props]).catch(() => undefined);
                    gltf.scene.add(props);
                    fogCulling.trackStatic(props);
                }).catch(error => console.warn('Optional static city actors could not load:', error));
            });
        }
        if (astraStage1 && typeof location !== "undefined" && new URLSearchParams(location.search).get("city-banners") !== "0") {
            viewer.addEventListener("beforeRender", () => {
                setTimeout(() => void installCityBillboards(gltf.scene, item => viewer.addMouseInteractible(item),
                    group => fogCulling.trackStatic(group), update => viewer.addEventListener("beforeRender", () => {
                        if (rContext.cameraController.isOverview || rContext.cameraController.isWalkingStreet) update(rContext.camera.position);
                    }), rContext.camera, rContext.cameraController).catch(error => console.warn("Optional city billboards could not load:", error)), 650);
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
                gltf.scene.visible = vehiclesGroup.visible = crowd.group.visible = !room;
                if (arrivalOverlay) arrivalOverlay.visible = !room;
                for (const project of this.projectBuildings) project.setClosedRoomVisibility(room);
            }
            // The windowless Lava room keeps its own exterior platform as a doorstep.
            // Retain the city and simulation in memory for an immediate return.
            if (room) return;
            updateCityRiverWater(gltf.scene, rContext.camera, undefined, riverTrafficSeconds);
            const fog = rContext.scene.fog;
            fogCulling.setView(rContext.camera, lighting.usesHorizontalFog && fog instanceof THREE.Fog ? fog.far : undefined);
            for (const [mesh, poses] of this.vehiclesModelsPoses) {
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
            edgeId => this.roadManager.canPedestrianEnter(edgeId), roots => viewer.prepareModels(roots), astraStage1, loadSceneryActors);
        rContext.scene.add(crowd.group);
        if (swap) {
            const access = new ParcelSwapAccess(swap, crowd, rContext.scene);
            installProjectParcelSwap(viewer, swap, () => {
                access.finish();
                lighting.refreshRoomLocations();
            }, () => access.prepare());
        } else if (lift) {
            lift.connect(crowd, gltf.scene);
            installProjectParcelSwap(viewer, lift, () => lighting.refreshRoomLocations(),
                () => lift.prepare(), () => lift.cancel(), initialSortApplied);
        }
        if (cityUsesMobileGraphics()) cacheStaticCityWorld(gltf.scene);
        this.roadManager.setOccupiedCrosswalks(crowd.traffic.occupiedCrosswalks, crowd.traffic.waitingCrosswalks,
            crowd.traffic.readyPriorityCrosswalks);
        attachSceneDiagnostics(viewer, { render: rContext, setup, network: this.network.data, crowd,
            roadActors: this.actors, instancePoses: this.vehiclesModelsPoses,
            signal: id => this.roadManager.readPedestrianDiagnostic(id) });
        let peopleLoadStarted = false;
        viewer.addEventListener("loop", ({ delta }) => {
            const count = setup.pedestrianCountGetter();
            if (count > 0 && !peopleLoadStarted) {
                peopleLoadStarted = true;
                void crowd.loadPedestrians(setup.initialCityPackUrl).catch(error => console.warn("Pedestrian traffic could not load:", error));
            }
            crowd.setPopulation(count);
            const advanced = this.loop(delta, crowd, rContext.cameraController.streetFootPosition);
            riverTrafficSeconds += advanced;
            const isOverview = rContext.cameraController.isOverview;
            lighting.update(isOverview ? rContext.controls.target : rContext.camera.position, isOverview,
                rContext.cameraController.activeRoomLighting);
            const fog = rContext.scene.fog;
            if (fog instanceof THREE.Fog && lighting.usesHorizontalFog) {
                // Add fog before culling the far exterior through windows; never switch off nearby traffic.
                const indoors = rContext.cameraController.isInsideBuilding;
                const shortRange = indoorLod && indoors;
                const far = shortRange ? Math.min(outdoorFog, 78) : outdoorFog;
                const near = shortRange ? 40 : Math.min(84, far * 0.66);
                const blend = 1 - Math.exp(-Math.max(0, Math.min(delta, .15)) * 7);
                fog.near = THREE.MathUtils.lerp(fog.near, near, blend);
                fog.far = THREE.MathUtils.lerp(fog.far, far, blend);
            }
            if (!closedRoom()) crowd.updateVisuals(advanced, rContext.camera, lighting.usesHorizontalFog && fog instanceof THREE.Fog ? fog.far : undefined);
        });
    }

    public static async load(viewer:Viewer, setup:ViewerSetupData) {
        const rContext = viewer.getContext();
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
        const debugPair = params.get('debug') === '1' && params.get('project-swap') === '1';
        const browsing = typeof document !== 'undefined';
        const catalog = browsing ? loadCityProjectCatalog().catch(() => undefined) : undefined;
        const initialOrder = !debugPair && browsing && document.getElementById('city-project-sort')
            ? catalog?.then(data => data && parcelOrderFromCatalog(data))
            : undefined;

        const { vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements,
            cityModel: gltf, vehicleModels: vehiclesLibrary, projectModels, vehicleAppearance, arrivalOverlay, astraStage1, loadSceneryActors } =
            await loadCityAssets(setup.initialCityPackUrl, url => loader.loadAsync(url), { meshopt: MeshoptDecoder.supported,
                astraStage1: usesAstraStage1(typeof location === 'undefined' ? '' : location.search),
                splitStartup: browsing,
                deferInteriors: params.get('project-lod') !== '0',
                loadDeferredModel: createDeferredCityModelLoader((bytes, url) => loader.parseAsync(bytes, THREE.LoaderUtils.extractUrlBase(url)), cityUsesMobileGraphics() ? 8 * 1024 * 1024 : 24 * 1024 * 1024),
            });

        return new Scene(
            vehicleCatalog, roadNetwork, simulationZones, buildCatalog, buildPlacements, gltf, vehiclesLibrary,
            projectModels.map(({ data, model, loadInterior, loadFacade }) =>
                new ProjectBuilding(data, model.scene, () => rContext, loadInterior, roots => viewer.prepareModels(roots), loadFacade)),
            rContext,
            setup,
            viewer,
            vehicleAppearance,
            arrivalOverlay,
            astraStage1,
            await initialOrder,
            loadSceneryActors,
        )
    }

    loop(delta: DeltaTime, crowd: StreetCrowd, streetVisitor?: THREE.Vector3): number {
        const advanced = advanceCitySimulation(delta, step => {
            this.roadManager.updateControllers(step);
            this.actors.forEach(a => a.update(step, streetVisitor));
            this.roadManager.update(step);
            crowd.advanceTraffic(step);
        });
        return advanced;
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


export async function setup(viewer:Viewer, setup:ViewerSetupData) {
    const scene = await Scene.load(viewer, setup);
    installCityProjectNavigation(viewer, viewer.getContext().cameraController, scene.projectBuildings, loadCityProjectCatalog());
}