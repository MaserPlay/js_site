// Camera modes and transitions developed with ChatGPT assistance.
import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { OverviewCollision } from './overview-collision.mjs';
import { interiorApproachBlend } from './project-interior-handoff.mjs';
import { CityStreetWalk, streetEyeHeight, type StreetOccupied } from './city-street-walk.mjs';
import type { RoomWalkSpace } from './city-room-walk.mjs';
import { warnAlert } from './notification.mjs';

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
    | { kind: 'street'; walk: CityStreetWalk; forward: number; right: number; sprint: boolean }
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

type InteriorLoadState = { stage:'download'|'prepare'; loaded?:number; total?:number };
type PreparedInterior = { update: (blend: number) => void; release: () => void; walkSpace?: RoomWalkSpace };

export class CityCameraController {
    private mode: CameraMode = { kind: 'overview' };
    private transitionSpeed = 1;
    private pendingEntry?: AbortController;
    private pendingRoom?: string;
    private waitingInterior?: PreparedInterior;
    private resumeWaiting?: () => void;
    private readonly activePointers = new Map<number, {x:number; y:number; slop:number}>();
    private navigationListener?: (id: string | undefined, failed: boolean) => void;
    private preparedInterior?: PreparedInterior;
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
        path: THREE.Curve<THREE.Vector3>;
        distance: number;
        doorwayDistance: number;
        duration: number;
    };
    private drag?: { id: number; x: number; y: number };
    private readonly look = new THREE.Euler(0, 0, 0, 'YXZ');
    private readonly panArea = defaultPanArea.clone();
    private readonly panTarget = new THREE.Vector3();
    private readonly panCorrection = new THREE.Vector3();
    private overviewCollision?: OverviewCollision;
    private streetReturn?: Extract<CameraMode, {kind:'street'}>;
    private roomSpace?: RoomWalkSpace;
    private freeRoom?: { walk:CityStreetWalk; forward:number; right:number; sprint:boolean };
    private streetOccupied?: StreetOccupied;
    private streetBlocked: () => boolean = () => false;

    constructor(
        private readonly camera: THREE.PerspectiveCamera,
        private readonly orbit: OrbitControls,
        private readonly canvas: HTMLCanvasElement,
        private readonly backButton: HTMLButtonElement | null,
    ) {
        this.orbit.addEventListener('change', () => this.constrainPan());
        // A click may select another building; only a real navigation gesture cancels
        // the current load. Readiness must never seize the camera during a gesture.
        this.canvas.addEventListener('pointerdown', event => {
            this.activePointers.set(event.pointerId, {x:event.clientX, y:event.clientY,
                slop:event.pointerType === 'touch' ? 12 : event.pointerType === 'pen' ? 8 : 5});
            if (this.activePointers.size > 1) this.cancelPendingEntry();
        });
        this.canvas.addEventListener('pointermove', event => {
            const pointer = this.activePointers.get(event.pointerId);
            if (pointer && Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y) > pointer.slop)
                this.cancelPendingEntry();
        });
        const releasePointer = (event: PointerEvent) => { this.activePointers.delete(event.pointerId); };
        window.addEventListener('pointerup',releasePointer);
        window.addEventListener('pointercancel',releasePointer);
        this.canvas.addEventListener('lostpointercapture',releasePointer);
        this.canvas.addEventListener('wheel',()=>this.cancelPendingEntry(),{passive:true});
        window.addEventListener('blur',()=>{ this.activePointers.clear(); this.cancelPendingEntry(); });

        this.canvas.addEventListener('pointerdown', (event) => {
            if (this.mode.kind !== 'interior' || this.freeRoom || this.roomWalk || this.exhibitReturn || !event.isPrimary || event.button !== 0) return;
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
            if (event.key === 'Escape' && !event.defaultPrevented && this.pendingEntry) { this.leaveBuilding(); event.preventDefault(); return; }
            if (event.key === 'Escape' && !event.defaultPrevented && !this.isOverview && (!this.isWalkingStreet || this.pendingEntry !== undefined) &&
                !(typeof document !== 'undefined' && document.querySelector('dialog[open]'))) {
                this.leaveBuilding();
                event.preventDefault();
            }
        });
    }

    /** The visitor's tempo affects scripted camera motion, not orbit controls. */
    setTransitionSpeed(speed: number): void {
        this.transitionSpeed = speed === 1.5 || speed === 2 ? speed : 1;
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

    setOverviewCollision(collision: OverviewCollision, streetBlocked?: () => boolean, streetOccupied?: StreetOccupied): void {
        this.overviewCollision = collision;
        if (streetBlocked) this.streetBlocked = streetBlocked;
        this.streetOccupied = streetOccupied;
    }

    get isWalkingStreet(): boolean { return this.mode.kind === 'street'; }
    get canInteractStreet(): boolean { return this.isWalkingStreet && !this.photoOverlay; }
    get streetFootPosition(): THREE.Vector3 | undefined { return this.mode.kind === 'street' ? this.mode.walk.feet : undefined; }

    startStreetWalk(): boolean {
        const terrain = this.overviewCollision;
        if (!this.canInteractOverview || !terrain || this.streetBlocked()) return false;
        const heading = new THREE.Vector3(0,0,-1).applyQuaternion(this.camera.quaternion);
        const yaw = heading.x ** 2 + heading.z ** 2 > 1e-5 ? Math.atan2(-heading.x,-heading.z) : 0;
        const walk = CityStreetWalk.start(this.panArea.clone(), terrain.streetGround.bind(terrain), this.orbit.target, yaw, this.streetOccupied);
        if (!walk) return false;
        this.cancelPendingEntry();
        this.mode = {kind:'street',walk,forward:0,right:0,sprint:false};
        this.orbit.enabled = false;
        this.update(0);
        return true;
    }

    get isFreeRoom(): boolean { return this.mode.kind === 'interior' && this.freeRoom !== undefined; }
    get canDriveFirstPerson(): boolean {
        return this.canInteractStreet || (this.isFreeRoom && !this.walkingInside && !this.exhibitReturn && !this.photoOverlay);
    }

    driveStreetWalk(forward: number, right: number, sprint = false): void {
        const walk = this.mode.kind === 'street' ? this.mode : this.freeRoom;
        if (!walk) return;
        if (forward || right) this.cancelPendingEntry();
        walk.forward = forward;
        walk.right = right;
        walk.sprint = sprint;
    }

    lookStreetWalk(dx: number, dy: number): void {
        if (!this.canDriveFirstPerson) return;
        const movement = this.mode.kind === 'street' ? this.mode : this.freeRoom;
        movement?.walk.turn(dx,dy);
        if (dx || dy) this.cancelPendingEntry();
    }

    leaveFirstPersonRoom(): void {
        if (this.isFreeRoom) this.leaveBuilding();
    }

    private syncFreeRoom(): void {
        const space = this.roomSpace;
        if (!this.streetReturn || !space) return;
        this.freeRoom = undefined;
        const eye=this.camera.position.clone();
        const groundY=eye.y-space.eyeHeight;
        this.look.setFromQuaternion(this.camera.quaternion,'YXZ');
        const walk=CityStreetWalk.start(space.bounds, (x,z,low,high) =>
            space.ground(x,z,Math.max(low,groundY-.43),Math.min(high,groundY+.43)),
            eye,this.look.y);
        // Give movement the room's real sampler after choosing a start on the correct floor.
        if (walk) {
            walk.useGround(space.ground);
            walk.pitch=this.look.x;
            this.freeRoom={walk,forward:0,right:0,sprint:false};
        }
    }

    stopStreetWalk(): void {
        if (!this.isWalkingStreet) return;
        this.cancelPendingEntry();
        this.mode = {kind:'overview'};
        this.orbit.enabled = true;
        this.canvas.style.cursor = 'default';
        this.update(0);
    }

    get isOverview() {
        return this.mode.kind === 'overview';
    }

    get canInteractOverview() {
        return this.isOverview && !this.exhibitReturn && !this.photoOverlay;
    }

    /** Current navigation intent, including an incoming flight but not a return flight. */
    get navigationRoomId(): string | undefined {
        if (this.pendingEntry) return this.pendingRoom;
        return this.mode.kind === 'interior' || (this.mode.kind === 'transition' && this.mode.end === 1)
            ? this.projectRoom : undefined;
    }

    onNavigationChange(listener: (id: string | undefined, failed: boolean) => void): void {
        this.navigationListener = listener;
    }
    leaveForNavigation(): void {
        if (this.navigationRoomId) this.leaveBuilding();
        else if (this.isOverview) this.closeExhibitFocus();
    }

    get isInsideBuilding() {
        return this.mode.kind === 'interior';
    }

    get interiorBuildingId(): string | undefined {
        return this.isInsideBuilding ? this.projectRoom : undefined;
    }

    get activeRoomLighting(): { id: string; strength: number } | undefined {
        if (!this.projectRoom) return;
        return { id: this.projectRoom, strength: this.approachBlend() };
    }

    onRoomReady(id: string, callback: () => void, signal?: AbortSignal): () => void {
        if (signal?.aborted) return () => {};
        const listeners = this.roomReady.get(id) ?? new Set<() => void>();
        listeners.add(callback);
        this.roomReady.set(id,listeners);
        const stop = () => {
            signal?.removeEventListener('abort', stop);
            listeners.delete(callback);
            if (!listeners.size && this.roomReady.get(id) === listeners) this.roomReady.delete(id);
        };
        signal?.addEventListener('abort', stop, {once:true});
        return stop;
    }

    setRoomExit(callback: () => boolean, signal?: AbortSignal): () => void {
        if (signal?.aborted) return () => {};
        this.roomExit = callback;
        const stop = () => {
            signal?.removeEventListener('abort', stop);
            if(this.roomExit === callback) this.roomExit = undefined;
        };
        signal?.addEventListener('abort', stop, {once:true});
        return stop;
    }

    get walkingInside() { return this.roomWalk !== undefined || this.exhibitMotion !== undefined; }
    get photoOverlayOpen() { return this.photoOverlay; }
    setPhotoOverlay(open: boolean) {
        if (open) this.cancelPendingEntry();
        this.photoOverlay = open;
    }

    focusExhibit(position: THREE.Vector3, center: THREE.Vector3, fov: number, closed: () => void,
        waypoints: readonly THREE.Vector3[]=[]): boolean {
        if (this.mode.kind !== 'interior' || this.walkingInside || this.exhibitReturn ||
            position.distanceToSquared(center) < 1e-8 || !Number.isFinite(fov)) return false;
        return this.beginExhibitFocus(position, center, fov, closed, waypoints);
    }

    focusCitySign(position: THREE.Vector3, center: THREE.Vector3, fov: number, closed: () => void): boolean {
        if (!this.canInteractOverview || position.distanceToSquared(center) < 1e-8 ||
            !Number.isFinite(fov) || !this.overviewCollision?.isClearRoute(this.camera.position, position)) return false;
        this.cancelPendingEntry();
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
            this.syncFreeRoom();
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
        const connector = this.isFreeRoom ? this.roomSpace?.route(current,points[0]) : [];
        if (!connector) return false;
        for (const point of [...connector,...points]) {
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

    private entryPanel(): HTMLElement | null {
        return typeof document === 'undefined' ? null : document.getElementById('city-entry-status');
    }

    private showEntryStatus(stage?: 'download'|'prepare', progress?: InteriorLoadState): void {
        const panel=this.entryPanel();
        if (!panel) return;
        if(panel.hidden!==!stage)panel.hidden=!stage;
        if(!stage) return;
        if(panel.dataset.state!==stage)panel.dataset.state=stage;
        const phase=panel.querySelector<HTMLElement>('[data-entry-phase]');
        const label=panel.dataset[stage+'Label']??'';
        if(phase&&phase.textContent!==label)phase.textContent=label;
        const message=panel.querySelector<HTMLElement>('[data-entry-message]');
        if(message && message.textContent!==panel.dataset[stage]) message.textContent=panel.dataset[stage] ?? '';
        const meter=panel.querySelector<HTMLProgressElement>('progress');
        const details=panel.querySelector<HTMLElement>('[data-entry-bytes]');
        const known=stage==='download' && progress?.total!==undefined && progress.total>0 && (progress.loaded??0)<=progress.total;
        if(meter) {
            if(meter.hidden)meter.hidden=false;
            if(known) {
                if(meter.max!==progress!.total!)meter.max=progress!.total!;
                if(!meter.hasAttribute('value')||meter.value!==(progress!.loaded??0))meter.value=progress!.loaded??0;
            }
            else if(meter.hasAttribute('value'))meter.removeAttribute('value');
        }
        if(details) {
            const loaded=progress?.loaded??0;
            const text=stage==='download' && loaded>0 ? (known
                ? `${Math.floor(loaded/progress!.total!*100)}% · ${((progress!.total!-loaded)/1048576).toFixed(1)} MiB ${panel.dataset.remaining??''}`
                : `${(loaded/1048576).toFixed(1)} MiB`) : '';
            if(details.textContent!==text)details.textContent=text;
        }
    }

    private clearPendingEntry(): void {
        const ticket = this.pendingEntry;
        const interior = this.waitingInterior;
        this.pendingEntry = undefined;
        this.pendingRoom = undefined;
        this.resumeWaiting = undefined;
        this.waitingInterior = undefined;
        ticket?.abort();
        interior?.release();
        this.showEntryStatus();
    }

    private cancelPendingEntry(failed = false): boolean {
        if (!this.pendingEntry) return false;
        this.clearPendingEntry();
        if (this.backButton) this.backButton.hidden = true;
        this.canvas.style.cursor = this.isWalkingStreet ? 'grab' : 'default';
        this.navigationListener?.(undefined, failed);
        return true;
    }

    private canEnterBuilding(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3): boolean {
        return (this.canInteractOverview || this.canInteractStreet) &&
            [doorway, arrival, lookAt].every(point => [point.x, point.y, point.z].every(Number.isFinite)) &&
            arrival.distanceToSquared(lookAt) >= 1e-8;
    }

    /** Load and prepare the selected room before starting a single uninterrupted flight. */
    enterBuildingWhenReady(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3,
        prepare: (signal: AbortSignal, report:(state:InteriorLoadState)=>void) => Promise<PreparedInterior>,
        onError: (error: unknown) => void, buildingId?: string, canReuse?:()=>boolean): boolean {
        if (!this.canEnterBuilding(doorway, arrival, lookAt)) return false;
        if (this.pendingEntry && this.pendingRoom === buildingId) return true;

        // A newer destination supersedes an older one, even if that room is ready.
        this.clearPendingEntry();
        const ticket = this.pendingEntry = new AbortController();
        this.pendingRoom = buildingId;
        this.showEntryStatus('download');
        this.canvas.style.cursor = 'progress';
        if (this.backButton) this.backButton.hidden = false;
        this.navigationListener?.(buildingId, false);

        void Promise.resolve().then(() => {
            if (ticket.signal.aborted) throw new Error('Entry canceled');
            return prepare(ticket.signal, progress => {
                if (this.pendingEntry === ticket) this.showEntryStatus(progress.stage, progress);
            });
        }).then(interior => {
            if (this.pendingEntry !== ticket) { interior.release(); return; }
            this.waitingInterior = interior;
            this.resumeWaiting = () => {
                if (this.pendingEntry !== ticket) return;
                // Never reuse surveyed points if a parcel moved, or if the camera
                // changed mode while loading. Require a fresh selection instead.
                if (!this.canEnterBuilding(doorway, arrival, lookAt) || (canReuse && !canReuse())) {
                    this.cancelPendingEntry(true);
                    return;
                }
                // Transfer ownership without aborting the prepared room.
                this.pendingEntry = undefined;
                this.pendingRoom = undefined;
                this.waitingInterior = undefined;
                this.resumeWaiting = undefined;
                this.showEntryStatus();
                if (this.enterBuilding(doorway, arrival, lookAt, buildingId, interior.walkSpace, false)) {
                    this.preparedInterior = interior;
                } else {
                    ticket.abort();
                    interior.release();
                    if (this.backButton) this.backButton.hidden = true;
                    this.navigationListener?.(undefined, true);
                }
            };
            this.resumeEntryAfterInput();
        }, error => {
            if (this.pendingEntry !== ticket) return;
            this.cancelPendingEntry(true);
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            const copy = this.entryPanel()?.dataset[offline?'offline':'error'];
            if (copy) warnAlert(copy,false);
            onError(error);
        });
        return true;
    }

    enterBuilding(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3, buildingId?: string,
        walkSpace?: RoomWalkSpace, notifyNavigation = true): boolean {
        if (!this.canEnterBuilding(doorway, arrival, lookAt)) return false;

        this.clearPendingEntry();
        const position = this.camera.position.clone();
        const points = [position];
        if (doorway.distanceToSquared(position) > 1e-8 &&
            doorway.distanceToSquared(arrival) > 1e-8) {
            points.push(doorway);
        }
        points.push(arrival);
        const street = this.mode.kind === 'street' ? this.mode : undefined;
        const curve = new THREE.CatmullRomCurve3(points);
        const path: THREE.Curve<THREE.Vector3> = street
            ? new THREE.CurvePath<THREE.Vector3>() : curve;
        if (path instanceof THREE.CurvePath) {
            for (let i=1; i<points.length; i++) path.add(new THREE.LineCurve3(points[i-1],points[i]));
        }
        const rotation = this.camera.quaternion.clone();
        const distance = path.getLength();
        const doorwayDistance = points.length === 3
            ? (street ? position.distanceTo(doorway) : curve.getLengths()[Math.floor(curve.arcLengthDivisions/2)])
            : (doorway.distanceToSquared(position) < 1e-8 ? 0 : distance);
        const duration = street ? THREE.MathUtils.clamp(distance / 4, .75, 2.3)
            : THREE.MathUtils.clamp(distance / 32, .75, 1.7);
        this.streetReturn = street && { ...street, forward:0, right:0, sprint:false };
        this.roomSpace = walkSpace;
        this.projectRoom = buildingId;
        this.overview = { path, distance, doorwayDistance, rotation, duration, target: this.orbit.target.clone() };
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
        if (notifyNavigation) this.navigationListener?.(buildingId, false);
        return true;
    }

    private resumeEntryAfterInput(): void {
        if (!this.waitingInterior || this.activePointers.size) return;
        if (this.mode.kind === 'street' && (this.mode.forward || this.mode.right)) {
            this.cancelPendingEntry();
            return;
        }
        this.resumeWaiting?.();
    }

    update(delta: number) {
        const mode = this.mode;
        const transitionDelta = Math.max(0, delta) * this.transitionSpeed;
        if (mode.kind === 'street') {
            if (mode.forward || mode.right) this.cancelPendingEntry();
            if (this.canInteractStreet) mode.walk.move(mode.forward,mode.right,delta,mode.sprint);
            this.camera.position.copy(mode.walk.feet);
            this.camera.position.y += streetEyeHeight;
            this.look.set(mode.walk.pitch,mode.walk.yaw,0,'YXZ');
            this.camera.quaternion.setFromEuler(this.look);
            this.resumeEntryAfterInput();
        } else if (mode.kind === 'overview' && !this.exhibitReturn) {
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
            this.resumeEntryAfterInput();
        } else if (this.exhibitMotion) {
            const motion = this.exhibitMotion;
            motion.elapsed += transitionDelta;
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
            walk.elapsed += transitionDelta;
            const progress = THREE.MathUtils.smoothstep(walk.elapsed / walk.duration,0,1);
            walk.path.getPoint(progress,this.camera.position);
            this.camera.quaternion.slerpQuaternions(walk.from,walk.to,progress);
            if (progress === 1) {
                this.look.setFromQuaternion(this.camera.quaternion,'YXZ');
                this.roomWalk = undefined;
                this.syncFreeRoom();
                walk.arrived();
                if (this.leaveAfterWalk) {
                    this.leaveAfterWalk = false;
                    this.leaveBuilding();
                }
            }
        } else if (mode.kind === 'transition' && this.overview) {
            mode.elapsed += transitionDelta;
            const eased = this.transitionProgress(mode);
            this.overview.path.getPointAt(
                THREE.MathUtils.lerp(mode.start, mode.end, eased), this.camera.position
            );
            this.camera.quaternion.slerpQuaternions(mode.from, mode.to, eased);
            this.preparedInterior?.update(this.approachBlend());
            if (eased < 1) return;

            if (mode.end === 1) {
                this.look.setFromQuaternion(this.camera.quaternion, 'YXZ');
                this.mode = { kind: 'interior' };
                this.roomSpace ??= this.preparedInterior?.walkSpace;
                this.syncFreeRoom();
                this.canvas.style.cursor = 'grab';
                if (this.projectRoom) this.roomReady.get(this.projectRoom)?.forEach(listener => listener());
            } else {
                this.orbit.target.copy(this.overview.target);
                this.overview = undefined;
                const street = this.streetReturn;
                this.streetReturn = undefined;
                this.roomSpace = undefined;
                this.freeRoom = undefined;
                this.mode = street ?? { kind: 'overview' };
                this.preparedInterior?.release();
                this.preparedInterior = undefined;
                this.projectRoom = undefined;
                this.roomExit = undefined;
                this.leaveAfterWalk = false;
                this.orbit.enabled = !street;
                if (!street) this.orbit.update();
            }
        } else if (this.isFreeRoom && this.freeRoom && this.roomSpace) {
            const movement = this.freeRoom;
            if (this.canDriveFirstPerson) movement.walk.move(movement.forward,movement.right,delta,movement.sprint,true);
            this.camera.position.copy(movement.walk.feet);
            this.camera.position.y += this.roomSpace.eyeHeight;
            this.look.set(movement.walk.pitch,movement.walk.yaw,0,'YXZ');
            this.camera.quaternion.setFromEuler(this.look);
        }
    }

    private approachBlend(): number {
        if (this.mode.kind === 'interior') return 1;
        if (this.mode.kind !== 'transition' || !this.overview) return 0;
        const progress = THREE.MathUtils.lerp(this.mode.start, this.mode.end, this.transitionProgress(this.mode));
        return interiorApproachBlend(this.overview.distance, this.overview.doorwayDistance, progress);
    }

    private transitionProgress(mode: Extract<CameraMode, { kind: 'transition' }>) {
        return THREE.MathUtils.smoothstep(mode.elapsed / mode.duration, 0, 1);
    }

    private leaveBuilding(failed = false) {
        if (this.cancelPendingEntry(failed)) return;
        const saved = this.overview;
        const mode = this.mode;
        if (!saved || mode.kind === 'overview' || mode.kind === 'street' || (mode.kind === 'transition' && mode.end === 0)) return;
        if (mode.kind === 'interior') {
            // Restore the exact viewing pose before reversing the surveyed stairs or doorway route.
            if (this.walkingInside || this.closeExhibitFocus() || this.roomExit?.()) { this.leaveAfterWalk = true; return; }
            const entry=this.roomSpace?.entryPose;
            if (this.freeRoom && entry && Math.hypot(this.camera.position.x-entry.x,this.camera.position.z-entry.z) > .50) {
                if (this.moveWithinRoom([entry,entry],entry.clone().add(new THREE.Vector3(0,0,-1)),()=>{})) this.leaveAfterWalk = true;
                return;
            }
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
        this.navigationListener?.(undefined, failed);
    }
}
