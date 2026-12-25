// Shareable city navigation without page reloads or server route changes.
import type { Viewer } from './index.mjs';
import type { CityCameraController } from './camera.mjs';
import type { ProjectBuilding } from './buildings.mjs';

export function projectNavigationSlug(project: Pick<ProjectBuilding, 'modelId' | 'technical_name'>): string {
    return project.technical_name?.toLowerCase() ?? (project.modelId === 'building.avenue.08' ? 'cafe' : project.modelId);
}
export function buildCityNavigationUrl(href: string, slug?: string): URL {
    const url = new URL(href);
    if (slug) url.searchParams.set('project', slug);
    else url.searchParams.delete('project');
    return url;
}

/** One intent at a time. Back/Forward never writes another history entry. */
export function installCityProjectNavigation(viewer: Viewer, camera: CityCameraController,
    projects: readonly ProjectBuilding[], catalog?: Promise<unknown[]>): void {
    if (typeof window === 'undefined') return;
    const bySlug = new Map(projects.map(project => [projectNavigationSlug(project), project]));
    const slugById = new Map(projects.map(project => [project.modelId, projectNavigationSlug(project)]));
    const nameById = new Map(projects.map(project => [project.modelId,
        project.modelId === 'building.avenue.08'
            ? document.querySelector<HTMLElement>('#city-contact-labels')?.dataset.title ?? 'Cafe'
            : project.technical_name === 'quickvox' ? 'QuickVox'
                : project.technical_name?.replace(/([a-z])([A-Z])/g, '$1 $2') ?? project.modelId]));
    const cityTitle = document.title;
    const siteTitleIndex = cityTitle.lastIndexOf(' - ');
    const titleSuffix = siteTitleIndex >= 0 ? cityTitle.slice(siteTitleIndex) : '';
    let titleRoom: string | undefined;
    const updateTitle = (id: string | undefined) => {
        titleRoom = id;
        const name = id && nameById.get(id);
        document.title = name ? name + titleSuffix : cityTitle;
    };
    // Use the already loaded project directory; a failed or late API never delays navigation.
    void catalog?.then(rows => {
        for (const row of rows) {
            if (!row || typeof row !== 'object' || !('technical_name' in row) ||
                !('name' in row) || typeof row.technical_name !== 'string' ||
                typeof row.name !== 'string' || !row.name.trim()) continue;
            const project = bySlug.get(row.technical_name.toLowerCase());
            if (project?.technical_name) nameById.set(project.modelId, row.name.trim().slice(0, 160));
        }
        updateTitle(titleRoom);
    }).catch(() => {});
    let reconciling = false;
    let wanted: ProjectBuilding | undefined;
    let closing = false;

    const write = (id: string | undefined, replace: boolean): void => {
        const next = buildCityNavigationUrl(location.href, id && slugById.get(id));
        if (next.href !== location.href) {
            if (replace) history.replaceState(history.state, '', next);
            else history.pushState(null, '', next);
        }
        updateTitle(id);
    };
    const readIntent = () => {
        const raw = new URL(location.href).searchParams.get('project');
        wanted = raw === null ? undefined : bySlug.get(raw.toLowerCase());
        // Unknown/empty links return to the gallery; normalize case and duplicate keys.
        write(wanted?.modelId, true);
        reconciling = true;
        closing = false;
    };
    camera.onNavigationChange((id, failed) => {
        if (failed) {
            if (!reconciling || !wanted) write(undefined, true);
            return;
        }
        if (!reconciling) write(id, false);
    });
    window.addEventListener('popstate', readIntent);
    readIntent();

    const reconcile = () => {
        if (!reconciling) return;
        if (camera.navigationRoomId === wanted?.modelId) {
            reconciling = false;
            return;
        }
        if (camera.photoOverlayOpen) {
            // Closing a modal lets the render loop and camera transitions resume.
            document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog => dialog.close());
            return;
        }
        if (camera.navigationRoomId) {
            if (!closing) {
                closing = true;
                camera.leaveForNavigation();
            }
            return;
        }
        if (!wanted) return;
        if (camera.canInteractStreet) camera.stopStreetWalk();
        if (camera.canInteractOverview) {
            // If a selected model cannot open, restore the gallery URL rather than lying.
            if (!wanted.open()) { write(undefined, true); }
            reconciling = false;
        } else if (camera.isOverview) camera.leaveForNavigation();
    };
    // popstate also needs to wake a camera paused by an open photo overlay.
    window.addEventListener('popstate', reconcile);
    viewer.addEventListener('beforeRender', reconcile);
}
