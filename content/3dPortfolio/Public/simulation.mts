import { VehicleActor, VehicleSetupData, VehicleSetupDataId, VehicleSpawnData } from './vehicle.mjs';
import { fetchJson, getRandom, randomMix } from './utils.mjs';

import * as THREE from 'three';
import { JunctionController, type RoadController, type RoadFeature } from './road_controllers.mjs';
import { Scene } from './scene.mjs';
import { NorthParking, chooseNorthBays, makeParkingRoute, parkingRouteFits, placeParkingPose, readNorthParking, type ParkingCar } from './north-parking.mjs';
import { usesOriginalPavingExport } from './city-paving.mjs';
import { CityActorVisibility } from './city-actor-visibility.mjs';


export class RoadSimulationManager {

    private readonly entries: SimulationPortal[]
    private readonly inside: SimulationZoneEdge[]

    private readonly simulationBox: THREE.Box2

    private readonly checkPoint = new THREE.Vector2()
    private readonly controllers: RoadController[] = [];
    private readonly controllersByEdge = new Map<string, RoadController[]>();
    private readonly pendingSpawns: string[] = [];
    private spawnRetryElapsed = 0;
    private readonly lateInitialNames=new Set<string>();
    private initialEdges:string[]=[];
    private pendingParking?:{data:unknown;limit:number};
    private parkingRetryElapsed=0;
    private northParking?: NorthParking;
    private suspendedVehicles?: VehicleActor[];

    // Debug-only: freeze the parked poses but unregister hidden cars from road
    // occupancy, so walkers do not wait for an invisible car at a crossing.
    setDebugVehiclesEnabled(enabled:boolean):void {
        const network=this.SContext.network;
        if(enabled){
            if(!this.suspendedVehicles)return;
            for(const car of this.suspendedVehicles)network.spawnVehicleActor(car.edgeId,car);
            this.suspendedVehicles=undefined;
        } else if(!this.suspendedVehicles){
            const edges=[...new Set(this.SContext.actors.map(car=>car.edgeId))];
            this.suspendedVehicles=edges.flatMap(edge=>[...network.getVehiclesByEdgeId(edge)]);
            for(const car of this.suspendedVehicles){
                network.removeVehicleActor(car);
                for(const controller of this.controllers)controller.releaseVehicle?.(car);
            }
        }
    }

    public constructor(
        data: SimulationZonesData,
        private readonly SContext : Scene, 
        private readonly rContext : RenderContext,
        private readonly vehicleSetupDatas: () => VehicleSetupDataId[]
    ) {
        const zone = data.zones.find(
            zone => zone.id === 'simulation.portfolio'
        )!;

        this.entries = zone.portals.filter(p => p.direction === 'entry');
        this.inside = zone.edgeIntervals.filter(
            edge => edge.mode === 'vehicle'
        );

        const minX = Math.min(...zone.boundaryXZ.map(p => p[0]));
        const maxX = Math.max(...zone.boundaryXZ.map(p => p[0]));
        const minZ = Math.min(...zone.boundaryXZ.map(p => p[1]));
        const maxZ = Math.max(...zone.boundaryXZ.map(p => p[1]));

        this.simulationBox = new THREE.Box2(
            new THREE.Vector2(minX, minZ),
            new THREE.Vector2(maxX, maxZ),
        );
    }

    setup(setup: ViewerSetupData, city: THREE.Object3D, priority?: ReadonlyMap<string, readonly string[]>): void {
        const { network } = this.SContext;
        const objects = new Map<string, THREE.Object3D>();

        city.traverse(object => {
            const id = object.userData.web_id;
            if (typeof id === 'string') objects.set(id, object);
        });

        for (const junction of network.data.junctions) {
            this.addController(new JunctionController(junction, network, objects, undefined, priority?.get(junction.id)));
        }
        this.populateVehicles(setup);
    }

    /** Road signals are ready for the first frame; car models may arrive later. */
    populateVehicles(setup: ViewerSetupData, late=false): void {
        const { network } = this.SContext;
        const crossingEdges=new Set(network.data.junctions.flatMap(junction=>junction.movementEdgeIds));
        const spawnEdges = randomMix(this.inside.filter(edge => !crossingEdges.has(edge.edgeId)));
        const vehicleModels = this.vehicleSetupDatas();
        if (!spawnEdges.length || !vehicleModels.length) return;

        const count = setup.startingVehiclesCountGetter();
        if(late)this.initialEdges=spawnEdges.map(edge=>edge.edgeId);
        for (let i = 0; i < count; i++) {
            if(late){const name=String(i);this.pendingSpawns.push(name);this.lateInitialNames.add(name);continue;}
            const model = getRandom(vehicleModels)
            const spawnData : VehicleSpawnData = {
                startingEdge: spawnEdges[i % spawnEdges.length].edgeId,
                transform: new THREE.Object3D(),
                modelName: model.id,
                localBounds: new THREE.Box3()
            }
            const vehicle = this.createVehicle(spawnData, model);
            vehicle.name = String(i);

            if (!this.addVehicle(vehicle)) this.pendingSpawns.push(vehicle.name);
        }
        // The v13 north court has verified asphalt and parking markers; no paths are guessed for other exports.
        if (count > 0 && network.data.exportId === 'actors-runtime-candidate-v13-native-vehicles' &&
            usesOriginalPavingExport(network.data)) {
            void fetchJson<unknown>(setup.initialCityPackUrl + '/north-gardens-v1/parking.json')
                .then(data => {const limit=Math.min(2,Math.ceil(count/2));if(late||this.suspendedVehicles)this.pendingParking={data,limit};else this.seedNorthParking(data,limit);})
                .catch(error => console.warn('North parking unavailable:', error));
        }
    }

    private seedNorthParking(data: unknown, limit: number, hiddenOnly=false): void {
        const network = this.SContext.network;
        const layout = readNorthParking(data, network);
        if (!layout || this.northParking) {this.pendingParking=undefined;return;}
        const cars: ParkingCar[] = [];
        for (const bay of randomMix([...chooseNorthBays(layout)]).slice(0, limit)) {
            const route = makeParkingRoute(bay, layout.exit);
            const models = this.vehicleSetupDatas().filter(model => {
                const instance = this.SContext.findVehicaleInstanceByName(model.id)?.[0];
                const bounds = instance?.geometry.boundingBox;
                return !!bounds && parkingRouteFits(route, bounds);
            });
            if (!models.length) continue;
            const model = getRandom(models);
            const [instance, transforms] = this.SContext.findVehicaleInstanceByName(model.id)!;
            const pose = new THREE.Object3D();
            const label = 'north-parking.' + bay.id;
            placeParkingPose(route,0,0,pose);
            pose.updateMatrixWorld();
            if(hiddenOnly&&!this.hiddenActorBox(instance.geometry.boundingBox!.clone().applyMatrix4(pose.matrixWorld)))continue;
            transforms.push(pose);
            cars.push({ pose, route, release: () => {
                const vehicle = this.createVehicle({
                    modelName: model.id, transform: pose, startingEdge: layout.exit.id,
                    localBounds: instance.geometry.boundingBox!.clone(),
                }, model);
                vehicle.name = label;
                return this.addVehicle(vehicle, true);
            } });
        }
        if(!cars.length)return;
        this.pendingParking=undefined;
        const turnLength = network.getEdgeLength(layout.entry.id);
        this.northParking = new NorthParking(layout, cars, () =>
            !network.getVehiclesByEdgeId(layout.turn.id).length &&
            network.getVehiclesByEdgeId(layout.entry.id).every(v =>
                v.distanceAlongEdgeMetres + v.frontOverhangMetres < turnLength - 0.7) &&
            network.getVehiclesByEdgeId(layout.exit.id).every(v =>
                v.distanceAlongEdgeMetres - v.rearOverhangMetres > 4));
    }

    addController(controller: RoadController): void {
        this.controllers.push(controller);

        for (const edgeId of controller.approachEdgeIds) {
            const controllers = this.controllersByEdge.get(edgeId) ?? [];
            controllers.push(controller);
            this.controllersByEdge.set(edgeId, controllers);
        }
    }

    // The pedestrians read the same controllers as the visible signals (ChatGPT-assisted).
    canPedestrianEnter(edgeId: string): boolean {
        return this.controllers.some(controller => controller instanceof JunctionController && controller.canPedestrianEnter(edgeId));
    }

    readPedestrianDiagnostic(edgeId: string) {
        for (const controller of this.controllers) {
            if (!(controller instanceof JunctionController)) continue;
            const state = controller.readPedestrianDiagnostic(edgeId);
            if (state) return state;
        }
        return undefined;
    }

    setOccupiedCrosswalks(crossings: ReadonlySet<string>, waiting?: ReadonlySet<string>, readyPriority?: ReadonlySet<string>): void {
        for (const controller of this.controllers) {
            if (controller instanceof JunctionController) controller.setOccupiedCrosswalks(crossings, waiting, readyPriority);
        }
    }

    updateControllers(delta: DeltaTime): void {
        for (const controller of this.controllers) controller.update(delta);
    }

    getRoadFeatures(vehicle: VehicleActor, maxStepMetres: number): RoadFeature[] {
        const controllers = this.controllersByEdge.get(vehicle.edgeId);
        const features = controllers?.flatMap(controller => controller.getFeatures(vehicle, maxStepMetres)) ?? [];
        const parking = this.northParking;
        if (parking?.reserved && parking.layout.entry.id === vehicle.edgeId) {
            const length = this.SContext.network.getEdgeLength(vehicle.edgeId);
            features.push({ kind: 'speed', maxSpeedMps: 0,
                startMetres: Math.max(0, length - vehicle.frontOverhangMetres - 0.7) });
        }
        return features;
    }

    update(delta: DeltaTime) {
        const actors = this.SContext.actors;

        for (let i = actors.length - 1; i >= 0; i--) {
            const actor = actors[i];

            if (actor instanceof VehicleActor) {
                this.checkPoint.set(actor.position.x, actor.position.z);

                if (!this.simulationBox.containsPoint(this.checkPoint)) {
                    actor.outsideTimer -= delta
                    if (actor.outsideTimer <= 0 && this.canRecycleVehicle(actor)) {
                        this.removeVehicle(actor);
                    }
                } else {
                    actor.outsideTimer = 1
                }
            }
        }

        if(this.pendingParking){
            this.parkingRetryElapsed+=delta;
            if(this.parkingRetryElapsed>=.6){this.parkingRetryElapsed=0;this.seedNorthParking(this.pendingParking.data,this.pendingParking.limit,true);}
        }
        this.northParking?.update(delta);
        this.retrySpawn(delta);
    }

    // Recycling at a simulation boundary must not make a visible car pop out (ChatGPT-assisted).
    private hiddenActorBox(box:THREE.Box3):boolean {
        const camera=this.rContext.camera;
        if(!camera?.isCamera)return true;
        const fog=this.rContext.scene?.fog;
        return new CityActorVisibility(camera,fog instanceof THREE.Fog?fog.far:undefined).hidden(box);
    }
    canRecycleVehicle(vehicle: VehicleActor): boolean {return this.hiddenActorBox(vehicle.getUpdateboudingBox());}

    onVehicleAdded(_vehicle: VehicleActor) {

    }
    
    onVehicleRemoved(vehicle: VehicleActor): void {
        for (const controller of this.controllers) controller.releaseVehicle?.(vehicle);
        this.pendingSpawns.push(vehicle.name);
    }

    private retrySpawn(delta: DeltaTime): void {
        if (delta <= 0 || !this.pendingSpawns.length || (!this.entries.length&&!this.initialEdges.length)) return;

        this.spawnRetryElapsed += delta;
        if (this.spawnRetryElapsed < 0.25) return;
        this.spawnRetryElapsed = 0;

        const models = this.vehicleSetupDatas();
        if (!models.length) return;

        const model=getRandom(models), name=this.pendingSpawns[0]!;
        const initial=this.lateInitialNames.has(name);
        // Initial late models can enter from a nearby hidden road, not only a portal minutes away.
        // Re-evaluate the camera and occupancy at each staggered attempt.
        const entries=randomMix(initial?[...new Set([...this.initialEdges,...this.entries.map(p=>p.edgeId)])]:this.entries.map(p=>p.edgeId));
        const candidates=entries.slice(0,16).map(startingEdge=>{
            const vehicle=this.createVehicle({startingEdge,transform:new THREE.Object3D(),modelName:model.id,localBounds:new THREE.Box3()},model);
            vehicle.name=name;return vehicle;
        });
        if(initial&&this.rContext.camera) candidates.sort((a,b)=>a.position.distanceToSquared(this.rContext.camera.position)-b.position.distanceToSquared(this.rContext.camera.position));
        for(const vehicle of candidates){
            if(!this.canRecycleVehicle(vehicle)||!this.addVehicle(vehicle))continue;
            this.pendingSpawns.shift();this.lateInitialNames.delete(name);break;
        }
    }

    createVehicle(spawnData: VehicleSpawnData, setupData: VehicleSetupData) {
        const [inst, transforms] = this.SContext.findVehicaleInstanceByName(spawnData.modelName)!
        
        spawnData.localBounds.copy(inst.geometry.boundingBox!)
        return new VehicleActor(spawnData, setupData, this.SContext.network, this)
    }

    addVehicle(actor: VehicleActor, alreadyRendered = false): boolean {
        const { actors, network } = this.SContext;
        const spawnBox = actor.getUpdateboudingBox().clone().expandByScalar(0.5);

        const occupied = actors.some(other =>
            other instanceof VehicleActor && spawnBox.intersectsBox(other.getUpdateboudingBox()),
        );
        if (occupied) return false;

        const tail = network.getFarVehicleByEdge(actor.edgeId);
        const [inst, transforms] = this.SContext.findVehicaleInstanceByName(actor.spawnData.modelName)!

        network.spawnVehicleActor(actor.edgeId, actor);
        this.appendToLaneQueue(actor, tail);
        actors.push(actor);
        if (!alreadyRendered) transforms.push(actor.spawnData.transform)
        this.onVehicleAdded(actor);
        return true;
    }
    moveVehicleToEdge(actor: VehicleActor, nextEdgeId: string): void {
        const { network } = this.SContext;
        const vehicles = network.getVehiclesByEdgeId(nextEdgeId);
        // A self-loop can make the moving actor the current tail of its destination.
        const tail = vehicles.at(-1) === actor ? vehicles.at(-2) : vehicles.at(-1);

        network.swapEdge(actor.edgeId, nextEdgeId, actor);
        this.removeFromLaneQueue(actor);
        this.appendToLaneQueue(actor, tail);
    }

    private appendToLaneQueue(actor: VehicleActor, tail: VehicleActor | undefined): void {
        actor.laneQueue.forwardCar = tail;
        if (tail) tail.laneQueue.backCar = actor;
    }

    private removeFromLaneQueue(actor: VehicleActor): void {
        const { backCar, forwardCar } = actor.laneQueue;

        if (backCar) backCar.laneQueue.forwardCar = forwardCar;
        if (forwardCar) forwardCar.laneQueue.backCar = backCar;

        actor.laneQueue.backCar = undefined;
        actor.laneQueue.forwardCar = undefined;
    }

    removeVehicle(actor: VehicleActor) {
        const index = this.SContext.actors.indexOf(actor);

        if (index !== -1) {
            this.SContext.network.removeVehicleActor(actor);
            this.removeFromLaneQueue(actor);
            this.SContext.actors.splice(index, 1);

            const [inst, transforms] = this.SContext.findVehicaleInstanceByName(actor.spawnData.modelName)!
            const ti = transforms.indexOf(actor.spawnData.transform)
            transforms.splice(ti, 1)
                
            this.onVehicleRemoved(actor)
        } else {
            console.warn("This actor not in scene")
        }        
    }
}