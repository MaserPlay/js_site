// Planted stops and the closing step developed with ChatGPT assistance.
import * as THREE from 'three';

export const plantedBlendSeconds = 0.32;
const maxVisualOffset = 0.36;

type AnchorBody = { root: THREE.Group; bodyRadius: number };

// Foot anchoring moves the rendered rig, not its traffic position. Give each
// nearby body half the free gap so two independently planted feet cannot pull
// their owners into each other (ChatGPT-assisted).
export function footAnchorBudget(actor: AnchorBody, ...groups: ReadonlyArray<readonly AnchorBody[]>): number {
    let budget = maxVisualOffset;
    const p = actor.root.position;
    for (const group of groups) for (const other of group) {
        if (other.root === actor.root) continue;
        const q = other.root.position;
        if (Math.abs(p.y - q.y) > 0.55 || Math.abs(p.x - q.x) > 1.6 || Math.abs(p.z - q.z) > 1.6) continue;
        const freeGap = Math.hypot(p.x - q.x, p.z - q.z) - actor.bodyRadius - other.bodyRadius - 0.02;
        budget = Math.min(budget, Math.max(0, freeGap * 0.5));
        if (budget === 0) return 0;
    }
    return budget;
}

// Lift the swinging leg without stretching the bones or rolling the ankle.
// Use the current knee plane so a straight fade does not flip the knee.
class ClosingStep {
    private readonly base = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
    private applied = false;
    private readonly hip = new THREE.Vector3();
    private readonly knee = new THREE.Vector3();
    private readonly ankle = new THREE.Vector3();
    private readonly axis = new THREE.Vector3();
    private readonly bend = new THREE.Vector3();
    private readonly targetKnee = new THREE.Vector3();
    private readonly targetFoot = new THREE.Vector3();
    private readonly before = new THREE.Vector3();
    private readonly after = new THREE.Vector3();
    private readonly parentRotation = new THREE.Quaternion();
    private readonly jointRotation = new THREE.Quaternion();
    private readonly turn = new THREE.Quaternion();
    private readonly ankleRotation = new THREE.Quaternion();

    private constructor(private readonly thigh: THREE.Bone, private readonly shin: THREE.Bone, private readonly foot: THREE.Bone) {}

    static from(foot: THREE.Object3D): ClosingStep | undefined {
        const shin = foot.parent;
        if (!(foot instanceof THREE.Bone && shin instanceof THREE.Bone && shin.parent instanceof THREE.Bone)) return;
        return new ClosingStep(shin.parent, shin, foot);
    }

    restore(): void {
        if (!this.applied) return;
        this.thigh.quaternion.copy(this.base[0]);
        this.shin.quaternion.copy(this.base[1]);
        this.foot.quaternion.copy(this.base[2]);
        this.applied = false;
    }

    lift(height: number): void {
        if (height <= 1e-5) return;
        this.thigh.getWorldPosition(this.hip);
        this.shin.getWorldPosition(this.knee);
        this.foot.getWorldPosition(this.ankle);
        const thighLength = this.hip.distanceTo(this.knee);
        const shinLength = this.knee.distanceTo(this.ankle);
        this.axis.copy(this.ankle).sub(this.hip);
        this.axis.y += height;
        const distance = this.axis.length();
        if (thighLength < 1e-4 || shinLength < 1e-4 || distance < 1e-4) return;
        this.axis.multiplyScalar(1 / distance);
        const reach = THREE.MathUtils.clamp(distance, Math.abs(thighLength - shinLength) + 1e-5, thighLength + shinLength - 1e-5);
        const along = (thighLength ** 2 + reach ** 2 - shinLength ** 2) / (2 * reach);
        this.bend.copy(this.knee).sub(this.hip);
        this.bend.addScaledVector(this.axis, -this.bend.dot(this.axis));
        if (this.bend.lengthSq() < 1e-10) return;

        this.targetKnee.copy(this.hip).addScaledVector(this.axis, along)
            .addScaledVector(this.bend.normalize(), Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2)));
        this.targetFoot.copy(this.hip).addScaledVector(this.axis, reach);
        this.base[0].copy(this.thigh.quaternion);
        this.base[1].copy(this.shin.quaternion);
        this.base[2].copy(this.foot.quaternion);
        this.applied = true;

        this.foot.getWorldQuaternion(this.ankleRotation);
        this.rotateJoint(this.thigh, this.before.copy(this.knee).sub(this.hip), this.after.copy(this.targetKnee).sub(this.hip));
        this.shin.getWorldPosition(this.knee);
        this.foot.getWorldPosition(this.ankle);
        this.rotateJoint(this.shin, this.before.copy(this.ankle).sub(this.knee), this.after.copy(this.targetFoot).sub(this.knee));
        this.shin.getWorldQuaternion(this.parentRotation);
        this.foot.quaternion.copy(this.parentRotation.invert()).multiply(this.ankleRotation);
    }

    private rotateJoint(bone: THREE.Bone, current: THREE.Vector3, target: THREE.Vector3): void {
        bone.getWorldQuaternion(this.jointRotation);
        bone.parent!.getWorldQuaternion(this.parentRotation);
        this.turn.setFromUnitVectors(current.normalize(), target.normalize());
        bone.quaternion.copy(this.parentRotation.invert()).multiply(this.turn).multiply(this.jointRotation);
    }
}

export class PlantedStop {
    private foot?: THREE.Object3D;
    private swing?: ClosingStep;
    private readonly leftStep?: ClosingStep;
    private readonly rightStep?: ClosingStep;
    private readonly anchor = new THREE.Vector3();
    private readonly sample = new THREE.Vector3();
    private readonly other = new THREE.Vector3();
    private elapsed = 0;

    constructor(private readonly root: THREE.Group, private readonly basis: THREE.Group,
        private readonly left: THREE.Object3D, private readonly right: THREE.Object3D) {
        this.leftStep = ClosingStep.from(left);
        this.rightStep = ClosingStep.from(right);
    }

    begin(): void {
        this.left.getWorldPosition(this.anchor);
        this.right.getWorldPosition(this.other);
        this.foot = this.anchor.y <= this.other.y ? this.left : this.right;
        this.swing = this.foot === this.left ? this.rightStep : this.leftStep;
        if (this.foot === this.right) this.anchor.copy(this.other);
        this.elapsed = 0;
    }

    beforeAnimation(): void {
        // The mixer can omit a write when successive sampled poses are identical.
        this.swing?.restore();
    }

    update(delta: number, walking: boolean, anchorBudget = maxVisualOffset): void {
        if (walking) {
            this.foot = undefined;
            this.swing = undefined;
            const offset = this.basis.position;
            offset.multiplyScalar(Math.exp(-delta * 12));
            if (offset.lengthSq() < 1e-6) offset.set(0, 0, 0);
        } else if (this.foot && this.elapsed < plantedBlendSeconds) {
            this.foot.getWorldPosition(this.sample);
            this.root.worldToLocal(this.sample);
            this.root.worldToLocal(this.other.copy(this.anchor));
            const offset = this.basis.position;
            offset.set(offset.x + this.other.x - this.sample.x, 0, offset.z + this.other.z - this.sample.z);
            offset.clampLength(0, Math.min(maxVisualOffset, anchorBudget));
            this.elapsed += delta;
            const phase = Math.min(1, this.elapsed / plantedBlendSeconds);
            this.swing?.lift(0.085 * Math.sin(Math.PI * phase) ** 2);
        }
        this.basis.position.clampLength(0, Math.min(maxVisualOffset, anchorBudget));
    }
}
