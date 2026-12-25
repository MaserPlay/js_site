// Overview camera collision developed with ChatGPT assistance.
import * as THREE from 'three';
import type { ProjectBuilding } from './buildings.mjs';
import { streetEyeHeight } from './city-street-walk.mjs';
import type { CityChunkBounds } from './city-chunks.mjs';

const clearance = 0.6;
const down = new THREE.Vector3(0, -1, 0);
const wallMaterial = /\/\s*(?:urban_wall|identity_wall|civic_wall)(?:\s*\/|$)/i;
const roadMaterial = /\/\s*(?:road_asphalt|road_sidewalk|road_path)(?:\s*\/|$)/i;

type Surface = { mesh: THREE.Mesh; bounds: THREE.Box3 };
const promenadeMaterial = /pedestrian stone|exposition.*paving|courtyard pedestrian paving|turning apron asphalt|civic_paving|^CP.*paving$/i;

/** Only the overview uses these world-space colliders. The authored indoor routes do not. */
export class OverviewCollision {
    private readonly buildings: THREE.Box3[] = [];
    private readonly roads: Surface[] = [];
    private readonly streetSurfaces: (Surface & { usable: ReadonlySet<number>; solidDeck: boolean })[] = [];
    private readonly streetHits = new Map<THREE.Object3D,{usable: ReadonlySet<number>; solidDeck: boolean}>();
    private readonly moving: { source: THREE.Box3; expanded: THREE.Box3 }[] = [];
    private readonly raycaster = new THREE.Raycaster();
    private readonly hits: THREE.Intersection[] = [];
    private readonly ray = new THREE.Ray();
    private readonly direction = new THREE.Vector3();
    private readonly hit = new THREE.Vector3();
    private readonly groundNormal = new THREE.Vector3();
    private readonly normalMatrix = new THREE.Matrix3();
    private rayTop = 0;

    constructor(city: THREE.Object3D, projects: readonly ProjectBuilding[], movable: readonly ProjectBuilding[] = [], deferred: readonly CityChunkBounds[] = []) {
        city.updateWorldMatrix(true, true);
        for (const project of projects) {
            if (project.boudingBox.isEmpty()) continue;
            const bounds = project.boudingBox.clone();
            this.addBuilding(bounds);
            if (movable.includes(project)) this.moving.push({ source: project.boudingBox, expanded: bounds });
        }

        for (const [x,y,z,x1,y1,z1] of deferred) {
            this.addBuilding(new THREE.Box3(new THREE.Vector3(x,y,z),new THREE.Vector3(x1,y1,z1)));
        }
        city.traverse(object => {
            if (object.userData.web_role === 'building') {
                this.addBuilding(new THREE.Box3().setFromObject(object));
            }
            if (!(object instanceof THREE.Mesh)) return;

            const materials = Array.isArray(object.material) ? object.material : [object.material];
            if (materials.some(material => wallMaterial.test(material.name))) {
                this.addBuilding(new THREE.Box3().setFromObject(object));
            }
            const road = materials.some(material => roadMaterial.test(material.name));
            const usable = new Set(materials.flatMap((material,i) =>
                roadMaterial.test(material.name) || promenadeMaterial.test(material.name) ? [i] : []));
            if (!usable.size) return;
            const bounds = new THREE.Box3().setFromObject(object);
            if (bounds.isEmpty()) return;
            if (road) {
                this.roads.push({ mesh: object, bounds });
                this.rayTop = Math.max(this.rayTop, bounds.max.y + clearance);
            }
            const solidDeck = /project_promenades|0173.*(?:ArcadeGames|GamesM2023)/i.test(object.name) ||
                /project access promenade/i.test(object.parent?.name ?? '');
            this.streetSurfaces.push({mesh:object,bounds,usable,solidDeck});
            this.streetHits.set(object,{usable,solidDeck});
        });
    }

    private addBuilding(bounds: THREE.Box3): void {
        if (!bounds.isEmpty() && bounds.max.y - bounds.min.y > 1) {
            this.buildings.push(bounds.expandByScalar(clearance));
        }
    }

    isClearRoute(from: THREE.Vector3, to: THREE.Vector3): boolean {
        const requested = new THREE.Vector3(), resolved = new THREE.Vector3();
        const steps = Math.max(1, Math.ceil(from.distanceTo(to) / .3));
        for (let i = 1; i <= steps; i++) {
            requested.lerpVectors(from, to, i / steps);
            this.resolve(requested, from, resolved);
            if (resolved.distanceToSquared(requested) > 1e-6) return false;
        }
        return true;
    }

    resolve(wanted: THREE.Vector3, orbitTarget: THREE.Vector3, position: THREE.Vector3): void {
        for (const { source, expanded } of this.moving) expanded.copy(source).expandByScalar(clearance);
        position.copy(wanted);
        this.raiseAboveRoad(position);

        // A displacement away from one building may run into its neighbour.
        for (let pass = 0; pass < 4; pass++) {
            const blocker = this.buildings.find(bounds => bounds.containsPoint(position));
            if (!blocker) break;
            this.moveOutside(blocker, orbitTarget, position);
            this.raiseAboveRoad(position);
        }

        // If several touching boxes still overlap, go above their roofs rather than render inside.
        if (this.buildings.some(bounds => bounds.containsPoint(position))) {
            for (const building of this.buildings) {
                if (position.x >= building.min.x && position.x <= building.max.x &&
                    position.z >= building.min.z && position.z <= building.max.z) {
                    position.y = Math.max(position.y, building.max.y + 0.01);
                }
            }
        }
    }

    streetGround(x: number, z: number, low: number, high: number): number | undefined {
        for (const { source, expanded } of this.moving) expanded.copy(source).expandByScalar(clearance);
        const ceiling = high + .9;
        this.raycaster.ray.origin.set(x,ceiling,z);
        this.raycaster.ray.direction.copy(down);
        this.raycaster.far = ceiling-low;
        this.hits.length = 0;
        for (const { mesh, bounds } of this.streetSurfaces) {
            if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z ||
                ceiling < bounds.min.y || low > bounds.max.y) continue;
            mesh.raycast(this.raycaster,this.hits);
        }
        let surface: number | undefined;
        for (const hit of this.hits) {
            const height = hit.point.y;
            const entry = this.streetHits.get(hit.object);
            if (!hit.face || !entry?.usable.has(hit.face.materialIndex ?? 0)) continue;
            this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
            if (this.groundNormal.copy(hit.face.normal).applyNormalMatrix(this.normalMatrix).y < .65) continue;
            // A lower tile is not walkable under a solid raised entrance deck.
            if (height > high) { if (entry.solidDeck) return; else continue; }
            if (surface !== undefined && height <= surface) continue;
            const blocked = this.buildings.some(box => x >= box.min.x && x <= box.max.x &&
                z >= box.min.z && z <= box.max.z && box.max.y > height + .15 && box.min.y < height + streetEyeHeight + .15);
            if (!blocked) surface = height;
        }
        return surface;
    }

    private moveOutside(bounds: THREE.Box3, target: THREE.Vector3, position: THREE.Vector3): void {
        this.direction.subVectors(position, target);
        if (!bounds.containsPoint(target) && this.direction.lengthSq() > 0) {
            this.ray.set(target, this.direction.normalize());
            if (this.ray.intersectBox(bounds, this.hit)) {
                position.copy(this.hit).addScaledVector(this.direction, -0.02);
                return;
            }
        }

        // The orbit target itself can be inside a façade when panning near the avenue.
        // Leave via the nearest side or the roof, never by dropping under the building.
        const x = position.x < (bounds.min.x + bounds.max.x) / 2 ? bounds.min.x - 0.02 : bounds.max.x + 0.02;
        const z = position.z < (bounds.min.z + bounds.max.z) / 2 ? bounds.min.z - 0.02 : bounds.max.z + 0.02;
        const roof = bounds.max.y + 0.02;
        const dx = Math.abs(position.x - x);
        const dz = Math.abs(position.z - z);
        if (roof - position.y <= Math.min(dx, dz)) position.y = roof;
        else if (dx <= dz) position.x = x;
        else position.z = z;
    }

    private raiseAboveRoad(position: THREE.Vector3): void {
        position.y = Math.max(position.y, clearance);
        this.raycaster.ray.origin.set(position.x, this.rayTop, position.z);
        this.raycaster.ray.direction.copy(down);
        this.raycaster.far = this.rayTop - position.y + clearance;
        this.hits.length = 0;
        for (const { mesh, bounds } of this.roads) {
            if (position.y >= bounds.max.y + clearance ||
                position.x < bounds.min.x || position.x > bounds.max.x ||
                position.z < bounds.min.z || position.z > bounds.max.z) continue;
            // Many road segments share one GLB mesh. Test the actual deck, not the rectangle.
            mesh.raycast(this.raycaster, this.hits);
        }
        for (const hit of this.hits) position.y = Math.max(position.y, hit.point.y + clearance);
    }
}
