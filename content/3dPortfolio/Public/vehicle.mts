import type { RoadNetwork } from "./road_network.mjs";
import type { RoadSimulationManager } from "./simulation.mjs";

import * as THREE from 'three';
import { Actor, ActorSpawnData } from "./simulation_actor.mjs";
import { boxDistance, getRandom } from "./utils.mjs";


export interface VehicleSetupData {
    speed: number,
    rotatingSpeed: number,
}
export interface VehicleSpawnData extends ActorSpawnData {
    startingEdge: string
}

export type VehicleSetupDataId = VehicleSetupData & {id:string}
export type VehicleSpawnDataId = VehicleSpawnData & {id:string}


// Treat negligible rounding error as reaching the segment end.
const SEGMENT_END_TOLERANCE_METRES = 1e-8;

export class VehicleActor extends Actor<VehicleSpawnData> {
    private readonly streetPoint = new THREE.Vector3();
    private readonly streetInverse = new THREE.Quaternion();
    private readonly upAxis = new THREE.Vector3(0, 1, 0);
    private readonly targetRotation = new THREE.Quaternion();
    private readonly pathBasis = new THREE.Matrix4();

    private readonly edgeStartPos = new THREE.Vector3()
    private readonly edgeEndPos = new THREE.Vector3()

    private edge: RoadEdge
    private nextEdge?: RoadEdge
    private currentPoint = 0
    private waitingAtRouteEnd = false;
    private _travelledPath = 0
    private segmentStartMetres = 0;
    private _totalDistanceMetres = 0;

    readonly frontOverhangMetres: number;
    readonly rearOverhangMetres: number;
    public speed = 0;
    public cruiseSpeed: number;

    public outsideTimer = Number.POSITIVE_INFINITY

    // Neighbours on the current road edge.
    public readonly laneQueue: { forwardCar?: VehicleActor; backCar?: VehicleActor } = {};
    
    constructor(
        spawnData: VehicleSpawnData,
        private readonly setupData: VehicleSetupData, 
        private readonly network: RoadNetwork, 
        private readonly manager: RoadSimulationManager
    ) {
        super(spawnData)
        this.cruiseSpeed = setupData.speed;

        const initialBounds = this.getUpdateboudingBox();
        this.frontOverhangMetres = Math.max(0, this.position.z - initialBounds.min.z);
        this.rearOverhangMetres = Math.max(0, initialBounds.max.z - this.position.z);

        this.edge = network.getEdge(spawnData.startingEdge)!;
        this.calcNextEdge()
        
        this.calcStartEndEdgePos()

        this.moveByPath()
        
        this.rotateByPath()
    }
    get edgeId(): Readonly<string> {
        return this.edge.id
    }
    get travelledPath(): Readonly<number> {
        return this._travelledPath
    }
    get nextEdgeId(): string | undefined {
        return this.nextEdge?.id;
    }

    get vehicleAhead(): VehicleActor | undefined {
        const sameEdgeLeader = this.laneQueue.forwardCar;
        if (sameEdgeLeader && sameEdgeLeader !== this && sameEdgeLeader.edgeId === this.edgeId) {
            return sameEdgeLeader;
        }

        if (!this.nextEdge) return undefined;

        const tail = this.network.getFarVehicleByEdge(this.nextEdge.id);
        return tail === this ? undefined : tail;
    }

    get distanceAlongEdgeMetres(): number {
        return this.segmentStartMetres + this._travelledPath;
    }

    get totalDistanceMetres(): number {
        return this._totalDistanceMetres;
    }

    blocksStreetFoot(x: number, y: number, z: number, from?: THREE.Vector3): boolean {
        if ((x-this.position.x)**2+(z-this.position.z)**2 > 144 || Math.abs(this.position.y-y) > 3) return false;
        const box = this.spawnData.localBounds;
        const scale = this.transform.scale;
        this.streetInverse.copy(this.quaternion).invert();
        const penetration = (px: number, py: number, pz: number) => {
            const p=this.streetPoint.set(px,py+.55,pz).sub(this.position).applyQuaternion(this.streetInverse).divide(scale);
            if (p.y < box.min.y-.5 || p.y > box.max.y+.4) return -1;
            return Math.min(p.x-box.min.x,box.max.x-p.x,p.z-box.min.z,box.max.z-p.z)+.28;
        };
        const next=penetration(x,y,z);
        // An overlapping spawn never traps the visitor: movement out is allowed.
        return next > 0 && (!from || next >= penetration(from.x,from.y,from.z)-1e-5);
    }

    private streetStoppingDistance(visitor: THREE.Vector3): number {
        const dx=this.edgeEndPos.x-this.edgeStartPos.x, dz=this.edgeEndPos.z-this.edgeStartPos.z;
        const flat=Math.hypot(dx,dz);
        if (flat < 1e-6 || Math.abs(this.position.y-visitor.y)>3) return Infinity;
        const vx=visitor.x-this.position.x, vz=visitor.z-this.position.z;
        const forward=(vx*dx+vz*dz)/flat;
        if (forward < -this.rearOverhangMetres || forward > 18) return Infinity;
        const local=this.spawnData.localBounds;
        const side=(vx*-dz+vz*dx)/flat;
        if (side < local.min.x*this.transform.scale.x-.40 || side > local.max.x*this.transform.scale.x+.40) return Infinity;
        const grade=(this.edgeEndPos.y-this.edgeStartPos.y)/flat;
        if (Math.abs(this.position.y+grade*forward-visitor.y) > .85) return Infinity;
        const remaining=Math.hypot(dx,dz,this.edgeEndPos.y-this.edgeStartPos.y);
        return Math.max(0,forward*(remaining/flat)-this.frontOverhangMetres-.6);
    }

    update(delta: DeltaTime, streetVisitor?: THREE.Vector3): void {
        if (delta <= 0) return;
        if (this.waitingAtRouteEnd) {
            if (this.manager.canRecycleVehicle?.(this) !== false) this.manager.removeVehicle(this);
            return;
        }

        const cruiseSpeed = Number.isFinite(this.cruiseSpeed)
            ? Math.max(0, this.cruiseSpeed)
            : 0;
        const braking = 6;
        const acceleration = 3;
        let targetSpeed = cruiseSpeed;
        let availableDistance = Infinity;

        const positionAlongEdge = this.distanceAlongEdgeMetres;
        const remainingOnEdge = Math.max(0, this.network.getEdgeLength(this.edgeId) - positionAlongEdge);
        const leader = this.vehicleAhead;

        if (leader) {
            const centreDistance = leader.edgeId === this.edgeId
                ? leader.distanceAlongEdgeMetres - positionAlongEdge
                : remainingOnEdge + leader.distanceAlongEdgeMetres;
            const pathGap = centreDistance - this.frontOverhangMetres - leader.rearOverhangMetres;

            // A loop can put two distant points of the route next to each other.
            // Only use the world boxes for close following along the route.
            const closeFollowingDistance = 2 + cruiseSpeed * delta;
            const gap = pathGap <= closeFollowingDistance
                ? Math.min(pathGap, boxDistance(this.getUpdateboudingBox(), leader.getUpdateboudingBox()))
                : pathGap;

            const desiredGap = 0.5 + leader.speed * 0.6;
            targetSpeed = Math.min(targetSpeed, Math.max(0, leader.speed + (gap - desiredGap)));
            availableDistance = Math.max(0, gap - 0.5);
        }

        const features = this.manager.getRoadFeatures(this, cruiseSpeed * delta);
        for (const feature of features) {
            if (feature.endMetres !== undefined && positionAlongEdge >= feature.endMetres) continue;

            const distanceToStart = Math.max(0, feature.startMetres - positionAlongEdge);
            const speedAtStart = feature.maxSpeedMps;
            const approachSpeed = Math.sqrt(speedAtStart ** 2 + 2 * braking * distanceToStart);
            targetSpeed = Math.min(targetSpeed, approachSpeed);

            if (speedAtStart === 0 || this.speed > speedAtStart) {
                availableDistance = Math.min(availableDistance, distanceToStart + speedAtStart * delta);
            }
        }

        if (streetVisitor) {
            const gap = this.streetStoppingDistance(streetVisitor);
            availableDistance = Math.min(availableDistance,gap);
            targetSpeed = Math.min(targetSpeed,Math.sqrt(2*braking*gap));
        }
        const speedChange = THREE.MathUtils.clamp(
            targetSpeed - this.speed, -braking * delta, acceleration * delta,
        );
        const allowedStep = Math.min((this.speed + speedChange) * delta, availableDistance);
        this.speed = allowedStep / delta;

        // Re-evaluate rules on the new approach before travelling on it.
        const distance = Math.min(allowedStep, remainingOnEdge);
        if (distance === 0) return;

        this._travelledPath += distance;
        this._totalDistanceMetres += distance;

        if (!this.trySwitchToNextPoint()) return;

        this.moveByPath();
        this.rotateByPath(delta);
    }

    private moveByPath() {
        const segmentLength = this.edgeStartPos.distanceTo(this.edgeEndPos);
        const fraction = this.travelledPath / segmentLength;

        this.position.lerpVectors(this.edgeStartPos, this.edgeEndPos, fraction);
    }
    // Match the lane's 3-D tangent, including elevation. Vehicle models face local -Z,
    // the same forward axis used by Matrix4.lookAt. Developed with ChatGPT assistance.
    private rotateByPath(delta?: DeltaTime): void {
        if (this.edgeEndPos.x === this.edgeStartPos.x && this.edgeEndPos.z === this.edgeStartPos.z) return;

        this.pathBasis.lookAt(this.edgeStartPos, this.edgeEndPos, this.upAxis);
        this.targetRotation.setFromRotationMatrix(this.pathBasis);

        if (delta === undefined) {
            this.quaternion.copy(this.targetRotation);
        } else {
            const smoothing = 1 - Math.exp(-this.setupData.rotatingSpeed * delta);
            this.quaternion.slerp(this.targetRotation, smoothing);
        }
    }
    private trySwitchToNextPoint(): boolean {
        while (true) {
            const length = this.edgeStartPos.distanceTo(this.edgeEndPos);

            if (this._travelledPath + SEGMENT_END_TOLERANCE_METRES < length) {
                return true;
            }

            this._travelledPath = Math.max(0, this._travelledPath - length);
            this.segmentStartMetres += length;
            this.currentPoint++;

            if (this.currentPoint >= this.edge.points.length - 1) {
                if (!this.findNextedge()) return false;
            }

            this.calcStartEndEdgePos();
        }
    }
    private calcNextEdge(): void {
        const outgoing = this.network.getOutgoingEdges(this.edge.to)
            .filter(edge => edge.mode === 'vehicle');

        this.nextEdge = outgoing.length > 1 ? getRandom(outgoing) : outgoing[0];
    }

    private findNextedge(): boolean {
        const nextEdge = this.nextEdge;

        if (!nextEdge) {
            // Arrive continuously at the mapped road end; never vanish in the camera view.
            this.position.copy(this.edgeEndPos);
            this.speed = 0;
            this.waitingAtRouteEnd = true;
            if (this.manager.canRecycleVehicle?.(this) !== false) this.manager.removeVehicle(this);
            return false;
        }

        this.manager.moveVehicleToEdge(this, nextEdge.id);
        this.edge = nextEdge;
        this.currentPoint = 0;
        this.segmentStartMetres = 0;
        
        this.calcNextEdge()
        return true;
    }
    private calcStartEndEdgePos() {
        this.edgeStartPos.fromArray(this.edge.points[this.currentPoint]);
        this.edgeEndPos.fromArray(this.edge.points[this.currentPoint+1]);
    }

}