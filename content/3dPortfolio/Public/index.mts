import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CityCameraController } from './camera.mjs';
import { fetchJson } from './utils.mjs';
import { createRenderAssetPreparation, type PrepareRenderAssets } from './render-asset-preparation.mjs';
import { prepareCityPrograms } from './city-shader-startup.mjs';
import { cityLightLoopEnabled, installCityLightLoop } from './city-light-loop.mjs';
import { cityUsesMobileGraphics, cityDesktopGlassExperiment, installCityGraphics } from './city-quality.mjs';
import { CityMobileGlass } from './city-mobile-glass.mjs';
import { installPhotoViewSetting } from './city-project-shell-data.mjs';
import { installTransitionSpeedSetting } from './city-transition-speed.mjs';
import { cityStartupScreen } from './city-startup-screen.mjs';
import { cityStartupPack } from './city-early-load.mjs';
import { installCityTouchControls } from './city-touch-controls.mjs';
import { installCityProjectPress } from './city-project-press.mjs';
import type { StreetAction } from './city-street-walk-input.mjs';

import * as NOTIFICATIONS from "./notification.mjs"
import { cityDebugEnabled, DEFAULT_STARTING_VEHICLES, DEFAULT_PEDESTRIAN_COUNT } from './debug-controls.mjs';

export class ViewerEvent extends Event {
    constructor(
        type: ViewerEvents
    ) {
        super(type);
    }
}

export class ViewerLoopEvent extends ViewerEvent {
    constructor(
        type: ViewerEvents,
        public readonly delta: DeltaTime,
        // Wall-clock time for diagnostics; the simulation may be sped up or paused.
        public readonly realDelta: DeltaTime
    ) {
        super(type);
    }
}

export interface Viewer {
    addEventListener<K extends keyof ViewerEventMap>(
        type: K,
        callback: (event: ViewerEventMap[K]) => void,
        options?: boolean | AddEventListenerOptions
    ): void;
}

export class Viewer extends EventTarget {
    private context!: RenderContext;
    private renders: Renderer[] = []
    private prepareRenderAssets?: PrepareRenderAssets;
    private mouseInteractibles: MouseInteractible[] = []

    private readonly raycaster = new THREE.Raycaster();
    private readonly ndc = new THREE.Vector2();

    constructor(setupData: ViewerSetupData) {
        super();
        const startup = cityStartupScreen(document);
        performance.mark("city-viewer-start");
        (async () => {
            const canvas = document.querySelector(setupData.canvasSelector);

            if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
                throw new Error(`canvas not found: ${setupData.canvasSelector}`);
            }

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight);
            const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
            if (cityLightLoopEnabled(renderer.extensions.has('KHR_parallel_shader_compile'),cityUsesMobileGraphics(),location.search)) {
                installCityLightLoop();
            }
            // Camera controller integration developed with ChatGPT assistance.
            const controls = new OrbitControls(camera.clone(), renderer.domElement);
            const backButton = document.querySelector<HTMLButtonElement>('#leave-building');
            const cameraController = new CityCameraController(camera, controls, canvas, backButton);
            installPhotoViewSetting();
            installTransitionSpeedSetting(cameraController);
            installCityTouchControls(controls, cameraController, document, callback => this.addEventListener("beforeRender", callback));

            this.context = {
                camera,
                scene,
                controls,
                cameraController
            }
            const context = this.context!

            this.addRenderer(renderer);
            const glass = (cityUsesMobileGraphics()||cityDesktopGlassExperiment(location.search)) ? new CityMobileGlass() : undefined;
            if(glass&&new URLSearchParams(location.search).get('city-perf-profile')==='1')
                scene.userData.cityGlassProfile=(simple:boolean)=>glass.setSimple(simple);
            const graphics = installCityGraphics(scene, renderer, document.getElementById('city-graphics'),
                enabled => glass?.setSimple(enabled));
            const prepare = createRenderAssetPreparation(renderer, camera, scene);
            this.prepareRenderAssets = roots => {
                if (glass) for (const root of roots) glass.track(root);
                return prepare(roots);
            };
            window.addEventListener('resize', async () => {
                this.dispatchEvent(new ViewerEvent("resize"))

                const width = window.innerWidth;
                const height = window.innerHeight;
                this.renders.forEach(r => r.setSize(window.innerWidth, window.innerHeight))

                context.camera.aspect = width / height;
                context.camera.updateProjectionMatrix();
            })

            const createRay = (e: PointerEvent | MouseEvent) => {
                const rect = canvas.getBoundingClientRect();
                this.ndc.set(
                    ((e.clientX - rect.left) / rect.width) * 2 - 1,
                    -((e.clientY - rect.top) / rect.height) * 2 + 1,
                );
                this.raycaster.setFromCamera(this.ndc, context.camera);
                return this.raycaster.ray
            }

            // Disabling building selection outside overview developed with ChatGPT assistance.
            canvas.addEventListener('mousemove', (e) => {
                if (!cameraController.canInteractOverview) return;
                const ray = createRay(e)
                if (this.mouseInteractibles.some(v => v.isHovered(ray))) {
                    canvas.style.cursor = "pointer"
                } else {
                    canvas.style.cursor = "default"
                }
            })
            const pick = (ray: THREE.Ray): MouseInteractible | undefined => {
                let selected: MouseInteractible | undefined;
                let nearest = Infinity;
                for (const candidate of this.mouseInteractibles) {
                    if (candidate.pickDistance) {
                        const distance = candidate.pickDistance(ray);
                        if (distance !== undefined && distance < nearest) { selected = candidate; nearest = distance; }
                    } else if (!selected && candidate.isHovered(ray)) selected = candidate;
                }
                return selected;
            };
            installCityProjectPress(canvas, event => {
                if (!cameraController.canInteractOverview) return;
                const ray = createRay(event);
                const selected = pick(ray);
                if (!selected?.opensOnPress) return;
                const originalRay = ray.clone();
                return () => cameraController.canInteractOverview && selected.onClicked(originalRay);
            });
            // Billboards retain their existing click action; a building never opens on a trailing click.
            canvas.addEventListener('click', event => {
                if (!cameraController.canInteractOverview) return;
                const ray = createRay(event);
                const selected = pick(ray);
                if (selected && !selected.opensOnPress) selected.onClicked(ray);
            });

            // Loading the exported pan bounds added with ChatGPT assistance.
            const panArea = fetchJson<unknown>(setupData.initialCityPackUrl + "/camera-area.json")
                .catch(error => {
                    console.warn("Camera area unavailable; using the default bounds.", error);
                    return undefined;
                });
            // The visitor uses the normal simulation defaults; only opt-in debug pages need the panel.
            if (cityDebugEnabled(location.search)) {
                await import("./debug.mjs").then(debug => {
                    setupData = { ...setupData, simulationSpeedModificator: debug.modificateDelta,
                        startingVehiclesCountGetter: debug.getStartingVehiclesCount,
                        pedestrianCountGetter: debug.getPedestrianCount };
                    debug.setup(this);
                }).catch(NOTIFICATIONS.error);
            }
            const city = await import('./scene.mjs');
            performance.mark('city-modules-ready');
            startup.report({phase:"metadata"});
            await city.setup(this, setupData, startup.report);
            glass?.track(scene);

            const area = await panArea;
            if (area !== undefined && !cameraController.setPanArea(area)) {
                console.warn("Invalid camera area; using the default bounds.");
            }

            // Give the actual WebGL passes a chance to compile without blocking the first complete frame.
            if (renderer.extensions.has('KHR_parallel_shader_compile') && new URLSearchParams(location.search).get('startup-shaders') !== '0') {
                cameraController.update(0);
                await prepareCityPrograms(renderer, scene, camera).catch(error =>
                    console.warn("Could not preflight the city shaders; drawing normally:", error));
            }

            performance.mark('city-programs-ready');
            const streetAction = (event?: MouseEvent): StreetAction | undefined => {
                if (!cameraController.canInteractStreet) return;
                if (!event) {
                    let nearest: MouseInteractible | undefined, distance = Infinity;
                    for (const candidate of this.mouseInteractibles) {
                        const next = candidate.streetEntranceDistance?.(camera.position);
                        if (next !== undefined && next < distance) { nearest = candidate; distance = next; }
                    }
                    if (nearest) return { kind:'door', activate:() => nearest!.onClicked(this.raycaster.ray) };
                }
                let ray: THREE.Ray;
                if (event) ray = createRay(event);
                else {
                    camera.updateMatrixWorld();
                    this.ndc.set(0,0);
                    this.raycaster.setFromCamera(this.ndc,camera);
                    ray = this.raycaster.ray;
                }
                const target = pick(ray);
                if (target?.streetSign && (target.pickDistance?.(ray) ?? Infinity) <= 24) {
                    const aimed = ray.clone();
                    return { kind:'sign', activate:() => target.onClicked(aimed) };
                }
                if (event && target?.streetEntranceDistance?.(camera.position) !== undefined)
                    return { kind:'door', activate:() => target.onClicked(ray) };
            };
            // The server renders the start button only for an explicit street=1 request.
            if (document.getElementById("city-walk-start")) {
                await import("./city-street-walk-input.mjs").then(({ installCityStreetWalk }) =>
                    installCityStreetWalk(cameraController, canvas, streetAction,
                        callback => this.addEventListener("beforeRender", callback)))
                    .catch(error => console.warn("Optional street controls unavailable:", error));
            }
            const timer = new THREE.Timer();
            timer.connect(document);

            let firstFrame = true;
            const draw = (time: DOMHighResTimeStamp) => {
                timer.update(time);
                if (cameraController.photoOverlayOpen) {
                    graphics.pauseSampling();
                    return;
                }
                graphics.update(time);
                const realDelta = timer.getDelta()
                const modificatedDelta = setupData.simulationSpeedModificator(realDelta)

                this.dispatchEvent(new ViewerLoopEvent(
                    "loop", 
                    modificatedDelta,
                    realDelta
                ))
                // Updating the active camera mode developed with ChatGPT assistance.
                cameraController.update(realDelta);
                // Let city rendering update visibility using the final camera pose (ChatGPT-assisted).
                this.dispatchEvent(new ViewerEvent("beforeRender"));
                this.renders.forEach(r => r.render(scene, camera));
            };
            renderer.setAnimationLoop((time: DOMHighResTimeStamp) => {
                if (!firstFrame) { draw(time); return; }
                try {
                    draw(time);
                    firstFrame = false;
                    startup.reveal();
                    // Measure navigation through the first complete city render, before deferred loading.
                    const ready = performance.mark("city-ready");
                    if (new URLSearchParams(location.search).get("city-load-debug") === "1") {
                        const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
                            .filter(entry => entry.responseEnd <= ready.startTime)
                            .map(entry => ({
                                resource: entry.name, type: entry.initiatorType,
                                startMs: Math.round(entry.startTime), endMs: Math.round(entry.responseEnd),
                                durationMs: Math.round(entry.duration), transferBytes: entry.transferSize,
                            }));
                        console.info("City first frame ready:", Math.round(ready.startTime), "ms since navigation");
                        console.table(resources);
                        debugger;
                    }
                } catch (error) {
                    renderer.setAnimationLoop(null);
                    startup.fail();
                    console.error('City first frame failed:', error);
                }
            });
        })().catch(error => {
            startup.fail();
            console.error('City startup failed:', error);
        });
    }
    prepareModels(roots: readonly THREE.Object3D[]): Promise<void> {
        return this.prepareRenderAssets?.(roots) ?? Promise.resolve();
    }
    addRenderer(renderer: Renderer) {
        renderer.setSize(window.innerWidth, window.innerHeight);
        this.renders.push(renderer)
    }
    addMouseInteractible(interact: MouseInteractible) {
        this.mouseInteractibles.push(interact)
    }
    getContext() {
        return this.context
    }
}

NOTIFICATIONS.addExecptionListeners()
export const viewer = new Viewer({
    canvasSelector: "#canvas", 
    initialCityPackUrl: cityStartupPack,
    simulationSpeedModificator: delta => delta,
    startingVehiclesCountGetter: () => DEFAULT_STARTING_VEHICLES,
    pedestrianCountGetter: () => DEFAULT_PEDESTRIAN_COUNT
})