// Public wayfinding labels; the query parameters are only for preview comparisons.
import * as THREE from 'three';
import type { Viewer } from './index.mjs';
import type { ProjectBuilding } from './buildings.mjs';
import { loadCityProjectCatalog } from './city-project-shell-data.mjs';

const storageKey = 'city-project-labels';

export function projectLabelsEnabled(saved: string | null, preview: string | null): boolean {
    if (preview === '0') return false;
    if (preview === '1') return true;
    return saved !== 'false';
}

type Label = { project: ProjectBuilding; node: HTMLSpanElement; caption: HTMLSpanElement;
    width: number; height: number; anchor: THREE.Vector3; opacity: number; drawnOpacity: number; shown: boolean; x: number; y: number };
type Candidate = { label: Label; x: number; y: number; distance: number; left: number; right: number; top: number; bottom: number };

export function installProjectLabels(viewer: Viewer, context: RenderContext, projects: readonly ProjectBuilding[]): void {
    if (typeof document === 'undefined' || typeof location === 'undefined') return;
    const choice = document.querySelector<HTMLInputElement>('#city-project-labels');
    if (!choice) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(storageKey); } catch {}
    let enabled = projectLabelsEnabled(saved, new URLSearchParams(location.search).get('project-labels'));
    choice.checked = enabled;

    const layer = document.createElement('div');
    layer.id = 'city-project-label-preview';
    layer.setAttribute('aria-hidden', 'true');
    layer.hidden = true;
    document.body.append(layer);
    const labels: Label[] = [];
    for (const project of projects) {
        if (!project.technical_name) continue;
        const node = document.createElement('span');
        node.className = 'city-project-label';
        const caption = document.createElement('span');
        caption.className = 'city-project-label-name';
        caption.textContent = project.technical_name.replace(/([a-z])([A-Z])/g, '$1 $2');
        node.append(caption);
        node.style.visibility = 'hidden';
        layer.append(node);
        labels.push({ project, node, caption, width: 0, height: 0, anchor: new THREE.Vector3(),
            opacity: 0, drawnOpacity: NaN, shown: false, x: NaN, y: NaN });
    }
    let dirty = true, needsMeasure = true;
    choice.addEventListener('change', () => {
        enabled = choice.checked;
        if (!enabled) layer.hidden = true;
        dirty = true;
        try { localStorage.setItem(storageKey, String(enabled)); } catch {}
    });
    const measure = () => {
        for (const label of labels) {
            label.width = label.node.offsetWidth;
            label.height = label.node.offsetHeight;
        }
        needsMeasure = false;
    };
    window.addEventListener('resize', () => { needsMeasure = dirty = true; }, { passive: true });
    void loadCityProjectCatalog().then(catalog => {
        for (const label of labels) {
            const name = label.project.technical_name?.toLowerCase();
            const row = catalog.find((item): item is { technical_name: string; name?: unknown } =>
                typeof item === 'object' && item !== null && 'technical_name' in item &&
                typeof item.technical_name === 'string' && item.technical_name.toLowerCase() === name);
            if (typeof row?.name === 'string' && row.name.trim()) label.caption.textContent = row.name.trim().slice(0, 100);
        }
        needsMeasure = dirty = true;
    }).catch(() => {});
    const point = new THREE.Vector3(), projected = new THREE.Vector3();
    const lastPosition = new THREE.Vector3(), lastOrientation = new THREE.Quaternion();
    let lastAspect = NaN, lastFov = NaN, lastZoom = NaN, lastWidth = 0, lastHeight = 0;
    const candidates: Candidate[] = [], occupied: Candidate[] = [];
    const settings = document.querySelector<HTMLDetailsElement>('#city-settings');
    const debugPanel = document.querySelector<HTMLElement>('#debug');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const setShown = (label: Label, shown: boolean) => {
        if (label.shown === shown) return;
        label.shown = shown;
        label.node.style.visibility = shown ? 'visible' : 'hidden';
    };
    viewer.addEventListener('beforeRender', () => {
        const camera = context.camera;
        const controller = context.cameraController;
        if (!enabled || !controller.canInteractOverview || context.controls.target.distanceToSquared(camera.position) < 144 ||
            settings?.open || (debugPanel && !debugPanel.hidden)) {
            if (!layer.hidden) layer.hidden = true;
            return;
        }
        if (layer.hidden) { layer.hidden = false; dirty = true; }
        const width = innerWidth, height = innerHeight;
        // Static camera frames do not touch the DOM. Project lifts/sorting update their world bounding boxes.
        if (!lastPosition.equals(camera.position) || !lastOrientation.equals(camera.quaternion) ||
            lastAspect !== camera.aspect || lastFov !== camera.fov || lastZoom !== camera.zoom ||
            lastWidth !== width || lastHeight !== height) {
            dirty = true;
            lastPosition.copy(camera.position); lastOrientation.copy(camera.quaternion);
            lastAspect = camera.aspect; lastFov = camera.fov; lastZoom = camera.zoom;
            lastWidth = width; lastHeight = height;
        }
        for (const label of labels) {
            const opacity=label.project.readLabelPose(point,reducedMotion.matches);
            if(opacity!==label.opacity){label.opacity=opacity;dirty=true;}
            if(opacity<=0)continue;
            if(!point.equals(label.anchor)){label.anchor.copy(point);dirty=true;}
        }
        if (!dirty) return;
        dirty = false;
        if (needsMeasure) measure();
        camera.updateMatrixWorld();
        candidates.length = occupied.length = 0;
        for (const label of labels) {
            if(label.opacity<=0)continue;
            const distance = label.anchor.distanceTo(camera.position);
            if (distance > 100) continue;
            projected.copy(label.anchor).project(camera);
            if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
            const x = Math.round((projected.x + 1) * .5 * width), y = Math.round((1-projected.y) * .5 * height);
            const left = x - label.width/2, right = x + label.width/2, top = y-label.height-8, bottom = y;
            if (left < 8 || right > width-8 || top < 74 || bottom > height-12) continue;
            candidates.push({ label, x, y, distance, left, right, top, bottom });
        }
        candidates.sort((a,b) => a.distance-b.distance);
        for (const c of candidates) {
            if (occupied.some(a => c.left < a.right+5 && c.right > a.left-5 && c.top < a.bottom+5 && c.bottom > a.top-5)) continue;
            if (c.x !== c.label.x || c.y !== c.label.y) {
                c.label.node.style.transform = 'translate('+c.x+'px,'+c.y+'px)';
                c.label.x = c.x; c.label.y = c.y;
            }
            const opacity=Math.round(c.label.opacity*1000)/1000;
            if(opacity!==c.label.drawnOpacity){
                c.label.node.style.opacity=String(opacity);
                c.label.drawnOpacity=opacity;
            }
            occupied.push(c);
        }
        for (const label of labels) setShown(label, occupied.some(c => c.label === label));
    });
}
