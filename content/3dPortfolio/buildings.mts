import * as THREE from 'three';

export class ProjectBuilding implements MouseInteractible {

    public readonly boudingBox: THREE.Box3 = new THREE.Box3()

    constructor(
        private readonly data: BuildingModel, 
        private readonly model: THREE.Group,
        private readonly rContext: () => RenderContext
    ) {}
    // Model-ID lookup for project placement added with ChatGPT assistance.
    get modelId() {
        return this.data.id;
    }
    get technical_name() {
        return this.data.technical_name === null ? undefined : this.data.technical_name
    }
    hideProject() {
        this.model.visible = false
    }
    showProjectAt(placement: BuildingPlacementData) {
        this.model.visible = true
        this.model.position.fromArray(placement.position)
        this.model.quaternion.fromArray(placement.quaternion)
        this.model.scale.fromArray(placement.scale)
        this.boudingBox.setFromObject(this.model)
    }
    addTo(to: THREE.Group) {
        to.add(this.model)
    }
    // Visibility gating, light markers and entry route developed with ChatGPT assistance.
    isHovered(ray: THREE.Ray): boolean {
        return this.model.visible && ray.intersectsBox(this.boudingBox)
    }
    getInteriorLighting(): { positions: THREE.Vector3[]; distance: number } | undefined {
        const lights = this.data.interaction.point.interiorLighting;
        if (!this.model.visible || !lights || !(lights.distance > 0)) return undefined;

        this.model.updateWorldMatrix(true, false);
        return {
            positions: lights.positions.map(point => this.model.localToWorld(new THREE.Vector3().fromArray(point))),
            distance: lights.distance,
        };
    }
    onClicked(_ray: THREE.Ray): boolean {
        const route = this.data.interaction.cameraRoute;
        const arrival = route.points.at(-1);
        if (!arrival) return false;
        const doorway = route.points.at(-2) ?? arrival;
        this.model.updateWorldMatrix(true, false);
        const toWorld = (point: PossibleVector3) => this.model.localToWorld(
            new THREE.Vector3().fromArray(point)
        );
        return this.rContext().cameraController.enterBuilding(
            toWorld(doorway), toWorld(arrival), toWorld(route.lookAt)
        );
    }
}

export class ProjectsManager {
    constructor(
        public readonly placementData:BuildingPlacementsData,
        private readonly sContext: () => SceneContext
    ) {}
    setup() {
        // Placement by exported model ID developed with ChatGPT assistance.
        const models = new Map(this.sContext().projectBuildings.map((building) => [building.modelId, building]));
        for (const placement of this.placementData.buildings) {
            models.get(placement.modelId)?.showProjectAt(placement);
        }
    }
}