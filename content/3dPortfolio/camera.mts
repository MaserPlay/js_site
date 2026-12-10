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
            if (this.mode.kind !== 'interior' || !event.isPrimary || event.button !== 0) return;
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
            if (event.key === 'Escape' && !this.isOverview) {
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
        return this.mode.kind === 'overview';
    }

    enterBuilding(doorway: THREE.Vector3, arrival: THREE.Vector3, lookAt: THREE.Vector3): boolean {
        if (!this.isOverview || ![doorway, arrival, lookAt].every(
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
        if (mode.kind === 'overview') {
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
            } else {
                this.orbit.target.copy(this.overview.target);
                this.overview = undefined;
                this.mode = { kind: 'overview' };
                this.orbit.enabled = true;
                this.orbit.update();
            }
        }
    }

    private transitionProgress(mode: Extract<CameraMode, { kind: 'transition' }>) {
        return THREE.MathUtils.smoothstep(mode.elapsed / mode.duration, 0, 1);
    }

    private leaveBuilding() {
        const saved = this.overview;
        const mode = this.mode;
        if (!saved || mode.kind === 'overview' || (mode.kind === 'transition' && mode.end === 0)) return;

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
