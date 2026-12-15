// Camera modes and transitions developed with ChatGPT assistance.
import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { OverviewCollision } from './overview-collision.mjs';

const defaultPanArea = new THREE.Box3(
    new THREE.Vector3(-12, 2, -110),
    new THREE.Vector3(12, 2, -20)
);
// Blender camera-area validation added with ChatGPT assistance.
function isFiniteVector(value: unknown): value is [number, number, number] {
    return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

const lookSpeed = 0.003;
const pitchLimit = Math.PI / 2 - 0.01;

type CameraMode =
    | { kind: 'overview' }
    | {
        kind: 'transition';
        elapsed: number;
        duration: number;
        start: number;
        end: 0 | 1;
        from: THREE.Quaternion;
        to: THREE.Quaternion;
    }
    | { kind: 'interior' };

export class CityCameraController {
    private mode: CameraMode = { kind: 'overview' };
    private pendingEntry?: symbol;
    private releaseInterior?: () => void;
    private projectRoom?: string;
    private readonly roomReady = new Map<string, Set<() => void>>();
    private roomExit?: () => boolean;
    private leaveAfterWalk = false;
    private photoOverlay = false;
    private exhibitReturn?: {position:THREE.Vector3; rotation:THREE.Quaternion; fov:number; closed:()=>void;
        waypoints:readonly THREE.Vector3[]; closing?:boolean; closeAfterArrival?:boolean};
    private exhibitMotion?: {
        fromPosition: THREE.Vector3; toPosition: THREE.Vector3;
        from: THREE.Quaternion; to: THREE.Quaternion;
        fromFov: number; toFov: number;
        elapsed: number; duration: number; arrived: () => void; route?:THREE.CurvePath<THREE.Vector3>;
    };
    private roomWalk?: {
        path: THREE.CurvePath<THREE.Vector3>;
        elapsed: number;
        duration: number;
        from: THREE.Quaternion;
        to: THREE.Quaternion;
        arrived: () => void;
    };
    private overview?: {
        target: THREE.Vector3;
        rotation: THREE.Quaternion;
        path: THREE.CatmullRomCurve3;
        duration: number;
    };
    private drag?: { id: number; x: number; y: number };
    private readonly look = new THREE.Euler(0, 0, 0, 'YXZ');
    private readonly panArea = defaultPanArea.clone();
    private readonly panTarget = new THREE.Vector3();
    private readonly panCorrection = new THREE.Vector3();
    private overviewCollision?: OverviewCollision;

    constructor(
        private readonly camera: THREE.PerspectiveCamera,
        private readonly orbit: OrbitControls,
        private readonly canvas: HTMLCanvasElement,
        private readonly backButton: HTMLButtonElement | null,
    ) {
        this.orbit.addEventListener('change', () => this.constrainPan());

        this.canvas.addEventListener('pointerdown', (event) => {
            if (this.mode.kind !== 'interior' || this.roomWalk || this.exhibitReturn || !event.isPrimary || event.button !== 0) return;
            this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
            this.canvas.setPointerCapture(event.pointerId);
            this.canvas.style.cursor = 'grabbing';
        });
        this.canvas.addEventListener('pointermove', (event) => {
            const drag = this.drag;
            if (this.mode.kind !== 'interior' || !drag || event.pointerId !== drag.id) return;
            this.look.y -= (event.clientX - drag.x) * lookSpeed;
            this.look.x = THREE.MathUtils.clamp(
                this.look.x - (event.clientY - drag.y) * lookSpeed, -pitchLimit, pitchLimit
            );
            this.camera.quaternion.setFromEuler(this.look);
            drag.x = event.clientX;
            drag.y = event.clientY;
        });
        const endDrag = (event: PointerEvent) => {
            if (this.drag?.id !== event.pointerId) return;
            this.drag = undefined;
            if (this.mode.kind === 'interior') this.canvas.style.cursor = 'grab';
        };
        this.canvas.addEventListener('pointerup', endDrag);
        this.canvas.addEventListener('pointercancel', endDrag);
        this.canvas.addEventListener('lostpointercapture', endDrag);
        this.backButton?.addEventListener('click', () => this.leaveBuilding());
        window.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !event.defaultPrevented && this.isOverview &&
                this.exhibitReturn && this.closeExhibitFocus()) {
                event.preventDefault();
                return;
            }
            if (event.key === 'Escape' && !event.defaultPrevented && !this.isOverview &&
                !(typeof document !== 'undefined' && document.querySelector('dialog[open]'))) {
                this.leaveBuilding();
                event.preventDefault();
            }
        });
    }

    setPanArea(data: unknown): boolean {
        if (typeof data !== 'object' || data === null || !('min' in data) || !('max' in data)) return false;
        const { min, max } = data;
        if (!isFiniteVector(min) || !isFiniteVector(max) || min.some((value, axis) => value > max[axis])) {
            return false;
        }
        this.panArea.min.fromArray(min);
        this.panArea.max.fromArray(max);
        this.constrainPan();
        return true;
    }

    private constrainPan(): void {
        this.panArea.clampPoint(this.orbit.target, this.panTarget);
        this.orbit.object.position.add(this.panCorrection.subVectors(this.panTarget, this.orbit.target));
        this.orbit.target.copy(this.panTarget);
    }

    setOverviewCollision(collision: OverviewCollision): void {
        this.overviewCollision = collision;
    }

    get isOverview() {
        return this.mode.kind === 'overview' && !this.pendingEntry;
    }

    get canInteractOverview() {
        return this.isOverview && !this.exhibitReturn && !this.photoOverlay;
    }

    get isInsideBuilding() {
        return this.mode.kind === 'interior';
    }

    get interiorBuildingId(): string | undefined {
        return this.isInsideBuilding ? this.projectRoom : undefined;
    }

    onRoomReady(id: string, callback: () => void): () => void {
        const listeners = this.roomReady.get(id) ?? new Set<() => void>();
        listeners.add(callback);
        this.roomReady.set(id,listeners);
        return () => {
            listeners.delete(callback);
            if(!listeners.size) this.roomReady.delete(id);
        };
    }

    setRoomExit(callback: () => boolean): () => void {
        this.roomExit = callback;
        return () => { if(this.roomExit === callback) this.roomExit = undefined; };
    }

    get walkingInside() { return this.roomWalk !== undefined || this.exhibitMotion !== undefined; }
    get photoOverlayOpen() { return this.photoOverlay; }
    setPhotoOverlay(open: boolean) { this.photoOverlay = open; }

    focusExhibit(position: THREE.Vector3, center: THREE.Vector3, fov: number, closed: () => void,
        waypoints: readonly THREE.Vector3[]=[]): boolean {
        if (this.mode.kind !== 'interior' || this.walkingInside || this.exhibitReturn ||
            position.distanceToSquared(center) < 1e-8 || !Number.isFinite(fov)) return false;
        return this.beginExhibitFocus(position, center, fov, closed, waypoints);
    }

    focusCitySign(position: THREE.Vector3, center: THREE.Vector3, fov: number, closed: () => void): boolean {
        if (!this.canInteractOverview || position.distanceToSquared(center) < 1e-8 ||
            !Number.isFinite(fov) || !this.overviewCollision?.isClearRoute(this.camera.position, position)) return false;
        this.orbit.enabled = false;
        return this.beginExhibitFocus(position, center, fov, closed, []);
    }

    private beginExhibitFocus(position: THREE.Vector3, center: THREE.Vector3, fov: number,
        closed: () => void, waypoints: readonly THREE.Vector3[]): boolean {
        this.drag = undefined;
        this.exhibitReturn = {position:this.camera.position.clone(),rotation:this.camera.quaternion.clone(),
            fov:this.camera.fov,closed,waypoints};
        const look = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(position,center,this.camera.up));
        this.moveExhibitCamera(position,look,fov,()=>{
            this.canvas.style.cursor='pointer';
            if(this.exhibitReturn?.closeAfterArrival) this.closeExhibitFocus();
        },waypoints);
        return true;
    }

    closeExhibitFocus(): boolean {
        const saved = this.exhibitReturn;
        if (!saved) return false;
        if(saved.closing) return true;
        if(this.exhibitMotion && saved.waypoints.length) {saved.closeAfterArrival=true;return true;}
        saved.closing=true;
        this.moveExhibitCamera(saved.position,saved.rotation,saved.fov,()=>{
            this.exhibitReturn=undefined;
            if (this.mode.kind === 'overview') this.orbit.enabled = true;
            this.canvas.style.cursor=this.mode.kind === 'overview' ? 'default' : 'grab';
            saved.closed();
        },saved.waypoints.slice().reverse());
        return true;
    }

    private moveExhibitCamera(position:THREE.Vector3,rotation:THREE.Quaternion,fov:number,arrived:()=>void,
        waypoints:readonly THREE.Vector3[]=[]) {
        const fromPosition=this.camera.position.clone();
        let route:THREE.CurvePath<THREE.Vector3>|undefined;
        if(waypoints.length) {
            route=new THREE.CurvePath<THREE.Vector3>();
            let previous=fromPosition;
            for(const next of [...waypoints,position]) {
                if(previous.distanceToSquared(next)>1e-8) route.add(new THREE.LineCurve3(previous,next));
                previous=next;
            }
        }
        const duration=route?THREE.MathUtils.clamp(route.getLength()/3.15,1.3,4.6):
            THREE.MathUtils.clamp(.55+fromPosition.distanceTo(position)*.26,.55,1.35);
        this.exhibitMotion={fromPosition,toPosition:position,from:this.camera.quaternion.clone(),to:rotation,
            fromFov:this.camera.fov,toFov:fov,elapsed:0,duration,arrived,route};
    }

    moveWithinRoom(points: readonly THREE.Vector3[], lookAt: THREE.Vector3, arrived: () => void): boolean {
        if (this.mode.kind !== 'interior' || this.walkingInside || this.exhibitReturn || points.length < 2) return false;
        this.drag = undefined;
        const path = new THREE.CurvePath<THREE.Vector3>();
        let current = this.camera.position.clone();
        for (const point of points) {
            if (point.distanceToSquared(current) < 1e-8) continue;
            path.add(new THREE.LineCurve3(current, point));
            current = point;
        }
        if (!path.curves.length || current.distanceToSquared(lookAt) < 1e-8) return false;
        this.roomWalk = {
            path, arrived, elapsed: 0,
            duration: THREE.MathUtils.clamp(path.getLength() / 4.6, 1, 4.8),
            from: this.camera.quaternion.clone(),
            to: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(current,lookAt,this.camera.up)),
        };
        return true;
    }

    /** Do not start the flight until the entrance has a rendered interior. */
    enterBuildingWhenReady(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3,
        prepare: () => Promise<() => void>, onError: (error: unknown) => void, buildingId?: string): boolean {
        if (!this.canInteractOverview) return false;
        const ticket = this.pendingEntry = Symbol();
        this.canvas.style.cursor = 'progress';
        if (this.backButton) this.backButton.hidden = false;
        void Promise.resolve().then(prepare).then(release => {
            if (this.pendingEntry !== ticket) { release(); return; }
            this.pendingEntry = undefined;
            if (this.enterBuilding(doorway, arrival, lookAt, buildingId)) this.releaseInterior = release;
            else { release(); this.resetWaitingForInterior(); }
        }, error => {
            if (this.pendingEntry !== ticket) return;
            this.resetWaitingForInterior();
            onError(error);
        });
        return true;
    }

    private resetWaitingForInterior(): void {
        this.pendingEntry = undefined;
        this.canvas.style.cursor = 'default';
        if (this.backButton) this.backButton.hidden = true;
    }

    enterBuilding(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3, buildingId?: string): boolean {
        if (!this.canInteractOverview || ![doorway, arrival, lookAt].every(
            point => [point.x, point.y, point.z].every(Number.isFinite)
        ) || arrival.distanceToSquared(lookAt) < 1e-8) return false;

        const position = this.camera.position.clone();
        const points = [position];
        if (doorway.distanceToSquared(position) > 1e-8 &&
            doorway.distanceToSquared(arrival) > 1e-8) {
            points.push(doorway);
        }
        points.push(arrival);
        const path = new THREE.CatmullRomCurve3(points);
        const rotation = this.camera.quaternion.clone();
        const duration = THREE.MathUtils.clamp(path.getLength() / 32, 0.75, 1.7);
        this.projectRoom = buildingId;
        this.overview = { path, rotation, duration, target: this.orbit.target.clone() };
        this.mode = {
            kind: 'transition',
            elapsed: 0,
            duration,
            start: 0,
            end: 1,
            from: rotation,
            to: new THREE.Quaternion().setFromRotationMatrix(
                new THREE.Matrix4().lookAt(arrival, lookAt, this.camera.up)
            ),
        };
        this.orbit.enabled = false;
        this.canvas.style.cursor = 'default';
        if (this.backButton) this.backButton.hidden = false;
        return true;
    }

    update(delta: number) {
        const mode = this.mode;
        if (mode.kind === 'overview' && !this.exhibitReturn) {
            this.orbit.update(delta);
            const view = this.orbit.object;
            if (this.overviewCollision) {
                this.overviewCollision.resolve(view.position, this.orbit.target, this.camera.position);
            } else {
                this.camera.position.copy(view.position);
            }

            if (this.camera.position.equals(view.position)) {
                this.camera.quaternion.copy(view.quaternion);
            } else {
                this.camera.lookAt(this.orbit.target);
            }
        } else if (this.exhibitMotion) {
            const motion = this.exhibitMotion;
            motion.elapsed += Math.max(0,delta);
            const progress = THREE.MathUtils.smoothstep(motion.elapsed / motion.duration,0,1);
            if(motion.route) motion.route.getPoint(progress,this.camera.position);
            else this.camera.position.lerpVectors(motion.fromPosition,motion.toPosition,progress);
            this.camera.quaternion.slerpQuaternions(motion.from,motion.to,progress);
            this.camera.fov = THREE.MathUtils.lerp(motion.fromFov,motion.toFov,progress);
            this.camera.updateProjectionMatrix();
            if (progress === 1) {
                this.look.setFromQuaternion(this.camera.quaternion,'YXZ');
                this.exhibitMotion = undefined;
                motion.arrived();
                if (this.leaveAfterWalk) {
                    this.leaveAfterWalk = false;
                    this.leaveBuilding();
                }
            }
        } else if (mode.kind === 'interior' && this.roomWalk) {
            const walk = this.roomWalk;
            walk.elapsed += Math.max(0,delta);
            const progress = THREE.MathUtils.smoothstep(walk.elapsed / walk.duration,0,1);
            walk.path.getPoint(progress,this.camera.position);
            this.camera.quaternion.slerpQuaternions(walk.from,walk.to,progress);
            if (progress === 1) {
                this.look.setFromQuaternion(this.camera.quaternion,'YXZ');
                this.roomWalk = undefined;
                walk.arrived();
                if (this.leaveAfterWalk) {
                    this.leaveAfterWalk = false;
                    this.leaveBuilding();
                }
            }
        } else if (mode.kind === 'transition' && this.overview) {
            mode.elapsed += delta;
            const eased = this.transitionProgress(mode);
            this.overview.path.getPointAt(
                THREE.MathUtils.lerp(mode.start, mode.end, eased), this.camera.position
            );
            this.camera.quaternion.slerpQuaternions(mode.from, mode.to, eased);
            if (eased < 1) return;

            if (mode.end === 1) {
                this.look.setFromQuaternion(this.camera.quaternion, 'YXZ');
                this.mode = { kind: 'interior' };
                this.canvas.style.cursor = 'grab';
                if (this.projectRoom) this.roomReady.get(this.projectRoom)?.forEach(listener => listener());
            } else {
                this.orbit.target.copy(this.overview.target);
                this.overview = undefined;
                this.mode = { kind: 'overview' };
                this.releaseInterior?.();
                this.releaseInterior = undefined;
                this.projectRoom = undefined;
                this.roomExit = undefined;
                this.leaveAfterWalk = false;
                this.orbit.enabled = true;
                this.orbit.update();
            }
        }
    }

    private transitionProgress(mode: Extract<CameraMode, { kind: 'transition' }>) {
        return THREE.MathUtils.smoothstep(mode.elapsed / mode.duration, 0, 1);
    }

    private leaveBuilding() {
        if (this.pendingEntry) { this.resetWaitingForInterior(); return; }
        const saved = this.overview;
        const mode = this.mode;
        if (!saved || mode.kind === 'overview' || (mode.kind === 'transition' && mode.end === 0)) return;
        if (mode.kind === 'interior') {
            // Restore the exact viewing pose before reversing the surveyed stairs or doorway route.
            if (this.walkingInside || this.closeExhibitFocus() || this.roomExit?.()) { this.leaveAfterWalk = true; return; }
        }

        if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) {
            this.canvas.releasePointerCapture(this.drag.id);
        }
        this.drag = undefined;
        // When interrupted, retrace only the part of the route already traversed.
        const start = mode.kind === 'interior' ? 1 : this.transitionProgress(mode);
        this.mode = {
            kind: 'transition',
            elapsed: 0,
            duration: Math.max(0.2, saved.duration * start),
            start,
            end: 0,
            from: this.camera.quaternion.clone(),
            to: saved.rotation,
        };
        this.canvas.style.cursor = 'default';
        if (this.backButton) this.backButton.hidden = true;
    }
}
