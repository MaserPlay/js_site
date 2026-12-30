// Night lighting developed with ChatGPT assistance.
import * as THREE from 'three';
import { cityFullFogDistance, installCityFog } from './city-fog.mjs';
import { CityShadowMap } from './city-shadows.mjs';
import { defaultCityGraphics, cityNightLightLevels, observeCityGraphics } from './city-quality.mjs';
import type { ProjectBuilding } from './buildings.mjs';

type Fixture = {
    position: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
    distance: number;
};

type Room = {
    id: string;
    center: THREE.Vector3;
    fixtures: Fixture[];
};

const outdoorLightBudget = 12;
const indoorLightBudget = 4;
const lampLensSpacing = 0.75;

/** Some GLB primitives combine all lenses of a road in one mesh. Keep one light per lens. */
function lensCenters(mesh: THREE.Mesh): THREE.Vector3[] {
    const positions = mesh.geometry.getAttribute('position');
    if (!positions) return [];

    const groups: THREE.Box3[] = [];
    const vertex = new THREE.Vector3();
    const center = new THREE.Vector3();

    for (let i = 0; i < positions.count; i++) {
        vertex.set(positions.getX(i), positions.getY(i), positions.getZ(i));
        const group = groups.find(box => box.getCenter(center).distanceToSquared(vertex) < lampLensSpacing ** 2);
        if (group) group.expandByPoint(vertex);
        else groups.push(new THREE.Box3(vertex.clone(), vertex.clone()));
    }

    return groups.map(box => mesh.localToWorld(box.getCenter(new THREE.Vector3())));
}

function streetFixtures(city: THREE.Object3D): Fixture[] {
    const fixtures: Fixture[] = [];

    city.updateWorldMatrix(true, true);
    city.traverse(object => {
        if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
        const material = object.material as THREE.MeshStandardMaterial;
        const isRoadLamp = material.name.endsWith('/ road_lamp_lens');
        const isCourtyardLamp = material.name.endsWith('/ warm opal diffuser');
        if (!isRoadLamp && !isCourtyardLamp) return;

        const color = isRoadLamp ? new THREE.Color(0xffcb8d) : new THREE.Color(0xffb873);
        for (const position of lensCenters(object)) {
            position.y -= 0.06;
            fixtures.push({
                position, color,
                intensity: isRoadLamp ? 200 : 65,
                distance: isRoadLamp ? 22 : 11,
            });
        }
    });
    return fixtures;
}

export class NightLighting {
    readonly usesHorizontalFog: boolean;
    private readonly shadows: CityShadowMap;
    private graphics = defaultCityGraphics;
    private readonly streetLights: THREE.SpotLight[] = [];
    private readonly roomLights: THREE.PointLight[] = [];
    private readonly streetFixtures: Fixture[];
    private rooms: Room[] = [];
    private readonly lastFocus = new THREE.Vector3(Infinity, Infinity, Infinity);

    constructor(scene: THREE.Scene, city: THREE.Object3D, private readonly buildings: readonly ProjectBuilding[]) {
        const night = new THREE.Color(0x101a2d);
        scene.background = night;
        this.usesHorizontalFog = installCityFog();
        if (!this.usesHorizontalFog) console.warn("Using stock fog: Three.js fog chunks have changed.");
        scene.fog = new THREE.Fog(night, 84, cityFullFogDistance);

        const ambient = new THREE.HemisphereLight(0xb4cdfd, 0x746e9b, cityNightLightLevels(defaultCityGraphics).ambient);
        ambient.name = 'Night ambient';
        const moon = new THREE.DirectionalLight(0xa6c0ff, cityNightLightLevels(defaultCityGraphics).moon);
        moon.name = 'Moon fill';
        scene.add(ambient, moon);
        this.shadows = new CityShadowMap(scene, moon);

        this.streetFixtures = streetFixtures(city);
        this.refreshRoomLocations();

        const lightRig = new THREE.Group();
        lightRig.name = 'Night lights';
        scene.add(lightRig);

        // A fixed pool avoids putting hundreds of lights into every fragment shader.
        for (let i = 0; i < Math.min(outdoorLightBudget, this.streetFixtures.length); i++) {
            const light = new THREE.SpotLight(0xffffff, 0, 0, Math.PI / 3, 0.55, 2);
            this.streetLights.push(light);
            lightRig.add(light, light.target);
        }
        for (let i = 0; i < indoorLightBudget; i++) {
            const light = new THREE.PointLight(0xffffff, 0, 0, 2);
            this.roomLights.push(light);
            lightRig.add(light);
        }
        observeCityGraphics(scene, settings => {
            if (this.graphics.street !== settings.street) this.lastFocus.setScalar(Infinity);
            this.graphics = settings;
            for (const [i, light] of this.streetLights.entries())
                light.visible = i < (settings.streetLightLimit ?? outdoorLightBudget);
            for (const [i, light] of this.roomLights.entries())
                light.visible = i < (settings.roomLightLimit ?? indoorLightBudget);
            const levels=cityNightLightLevels(settings);
            ambient.intensity = levels.ambient;
            moon.intensity = levels.moon;
            this.shadows.setQuality(settings);
        });
    }

    refreshRoomLocations(): void {
        this.rooms = this.buildings.flatMap(building => {
            const lighting = building.getInteriorLighting();
            if (!lighting || lighting.positions.length === 0) return [];
            const fixtures: Fixture[] = lighting.positions.map(position => ({
                position,
                color: new THREE.Color(0xffe6c6),
                // The exported range is in metres. Scale power with it for deeper rooms.
                intensity: Math.min(lighting.distance * 2.8, 44),
                distance: lighting.distance,
            }));
            const center = fixtures.reduce((sum, fixture) => sum.add(fixture.position), new THREE.Vector3())
                .multiplyScalar(1 / fixtures.length);
            return [{ id: building.modelId, center, fixtures }];
        });
    }

    update(focus: THREE.Vector3, inOverview: boolean, activeRoom?: { id: string; strength: number }): void {
        this.shadows.update(focus);
        if (this.lastFocus.distanceToSquared(focus) > 4) {
            this.lastFocus.copy(focus);
            const distanceXZ = (p: THREE.Vector3) => (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2;
            const nearest = this.streetFixtures.map(fixture => ({ fixture, score: distanceXZ(fixture.position) }))
                .sort((a, b) => a.score - b.score);
            for (let i = 0; i < this.streetLights.length; i++) {
                const light = this.streetLights[i];
                const { fixture } = nearest[i];
                this.configureLight(light, fixture, this.graphics.street);
                light.target.position.copy(fixture.position);
                light.target.position.y -= 1;
            }
        }

        // Only light the room being viewed; the point lights do not cast shadows.
        let room: Room | undefined;
        if (activeRoom) {
            room = this.rooms.find(candidate => candidate.id === activeRoom.id);
        } else if (!inOverview) {
            let nearest = 20 ** 2;
            for (const candidate of this.rooms) {
                const distance = focus.distanceToSquared(candidate.center);
                if (distance < nearest) {
                    room = candidate;
                    nearest = distance;
                }
            }
        }
        for (let i = 0; i < this.roomLights.length; i++) {
            const light = this.roomLights[i];
            const fixture = room?.fixtures[i];
            if (fixture) this.configureLight(light, fixture, this.graphics.rooms * (activeRoom?.strength ?? 1));
            else light.intensity = 0;
        }
    }

    private configureLight(light: THREE.PointLight | THREE.SpotLight, fixture: Fixture, intensityScale: number) {
        light.position.copy(fixture.position);
        light.color.copy(fixture.color);
        light.intensity = fixture.intensity * intensityScale;
        light.distance = fixture.distance;
    }
}
