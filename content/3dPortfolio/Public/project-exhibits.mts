import { takeEarlyCityCatalog } from './city-early-load.mjs';
// Wall-mounted project media, developed with ChatGPT assistance.
import * as T from 'three';
import type { CityCameraController } from './camera.mjs';
import { exhibitBody, exhibitPagerEdge, exhibitTexturePixels, exhibitWorldDimensions, openExhibitFrame, paintExhibitFooter, type ExhibitDimensions } from './project-panel-surfaces.mjs';
import { warnAlert } from './notification.mjs';
import { projectExhibitPath, projectExhibitMaxFov } from './project-exhibit-paths.mjs';
import { cityProjectInfo, fallbackProjectInfoLabels, paintProjectInfo, type CityProjectInfo } from './project-info.mjs';
import { CityResourceCache } from './city-resource-cache.mjs';
import { defaultParcelSort, fetchParcelCatalog, parseParcelSortChoice } from './project-parcel-sort.mjs';

const apiOrigin = 'https://maserplay.ru';
const readAPI = apiOrigin + '/api/comment/list';
const viewPref = 'city-photo-view-v1';
type PhotoMode = 'scene' | 'fullscreen';
export function preferredPhotoMode(value: string | null, coarsePointer: boolean, reducedMotion: boolean): PhotoMode {
    if (value === 'scene' || value === 'fullscreen') return value;
    return coarsePointer || reducedMotion ? 'fullscreen' : 'scene';
}
export function installPhotoViewSetting(): void {
    const input = document.querySelector<HTMLSelectElement>('#city-photo-view');
    if (!input) return;
    try {
        const stored = localStorage.getItem(viewPref);
        if (stored === 'scene' || stored === 'fullscreen') input.value = stored;
    } catch { /* private browsing can disable storage */ }
    input.addEventListener('change', () => {
        try { localStorage.setItem(viewPref,input.value); } catch { /* still applies for this page */ }
    });
}
function photoViewSetting(): string | null {
    return document.querySelector<HTMLSelectElement>('#city-photo-view')?.value ?? null;
}
export function photoMode(): PhotoMode {
    return preferredPhotoMode(photoViewSetting(),
        matchMedia('(pointer: coarse)').matches,matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// Distance from the camera to a readable image, with both axes inside the view.
export function exhibitView(distance: number, width: number, height: number, aspect: number,
    normalFov: number, obstacleDistance = Infinity): { travel: number; fov: number } {
    const tangent = Math.max(height / 1.36, width / (1.42 * Math.max(.25,aspect)));
    const fullDistance = tangent / Math.tan(T.MathUtils.degToRad(normalFov*.5));
    const desired = Math.max(.8,fullDistance);
    const travel = T.MathUtils.clamp(Math.min(distance-desired,2.7,obstacleDistance-.27),0,2.7);
    const fov = T.MathUtils.clamp(T.MathUtils.radToDeg(2*Math.atan(tangent/Math.max(.25,distance-travel))),20,normalFov);
    return {travel,fov};
}

type Shot = { image?: CanvasImageSource; url?: string };
type Review = { name: string; body: string; created: string };
type ReviewResult = { reviews: Review[]; writeUrl: string | null };
type Surface = { canvas:HTMLCanvasElement; paint:CanvasRenderingContext2D; texture:T.CanvasTexture };

function makeSurface(width:number,height:number): Surface | undefined {
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const paint=canvas.getContext('2d');
    if(!paint) return;
    paint.imageSmoothingQuality='high';
    const texture=new T.CanvasTexture(canvas);
    texture.flipY=false;
    texture.colorSpace=T.SRGBColorSpace;
    texture.anisotropy=4;
    return {canvas,paint,texture};
}

type Screen = {
    mesh: T.Mesh;
    backFace?: T.Mesh;
    kind: 'photos' | 'reviews';
    material: T.MeshBasicMaterial;
    frame: ExhibitDimensions;
    preview: Surface;
    sharp?: Surface;
    slot: number;
    current: number;
    version: number;
};

export function cityPhotoUrls(data: unknown, project: string): string[] {
    if (!Array.isArray(data)) return [];
    const row = data.find(item => typeof item?.technical_name === 'string' &&
        item.technical_name.toLowerCase() === project.toLowerCase());
    if (!Array.isArray(row?.media)) return [];
    const urls = row.media.slice().sort((a: any, b: any) => Number(a?.order ?? 0) - Number(b?.order ?? 0))
        .flatMap((entry: unknown) => {
            if (!entry || typeof entry !== 'object' || !('image' in entry) ||
                typeof entry.image !== 'string' || entry.image.length > 2000) return [];
            try {
                const url = new URL(entry.image, apiOrigin);
                if (url.hostname !== 'maserplay.ru' || url.username || url.password || url.port ||
                    !['http:', 'https:'].includes(url.protocol)) return [];
                url.protocol = 'https:';
                return [url.href];
            } catch { return []; }
        });
    return [...new Set<string>(urls)].slice(0, 100);
}

export function mayUseOfficialCommentAPI(origin: string): boolean {
    // The upstream explicitly allows credentialed CORS from this local origin.
    // Other deployments use the existing first-party form instead of proxying cookies.
    return origin === 'http://localhost:3000' || origin === apiOrigin;
}

export async function postOfficialComment(project: string, body: string, request = fetch): Promise<void> {
    const response = await request(apiOrigin+'/api/comment/post', {
        method:'POST',mode:'cors',credentials:'include',redirect:'error',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({page:project,body}),
        signal:AbortSignal.timeout(7500),
    });
    try {
        if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json')) {
            throw Error('Comment not accepted by first-party API');
        }
    } finally {
        // The API response can include account details. Do not read it; the list comes from the sanitized endpoint.
        void response.body?.cancel().catch(()=>{});
    }
}

export function fittedImage(w: number, h: number, maxW: number, maxH: number) {
    const scale = Math.min(maxW / w, maxH / h);
    return { x: (maxW - w * scale) / 2, y: (maxH - h * scale) / 2, w: w * scale, h: h * scale };
}
export function exhibitAction(uv: { x: number; y: number }, count: number): -1 | 0 | 1 {
    if (count < 2 || uv.y < exhibitBody) return 0;
    return uv.x < exhibitPagerEdge ? -1 : uv.x > 1-exhibitPagerEdge ? 1 : 0;
}

type Rail = 'photo' | 'review';
const modulo = (index: number, count: number) => count ? (index % count + count) % count : 0;
const size = (image: CanvasImageSource) => {
    const i = image as HTMLImageElement;
    return { w: i.naturalWidth || i.width, h: i.naturalHeight || i.height };
};

const catalogCache = new CityResourceCache<string, unknown[]>();
const reviewCache = new CityResourceCache<string, ReviewResult>();
const screenshotCache = new CityResourceCache<string, HTMLImageElement>(20);

export function loadCityProjectCatalog(): Promise<unknown[]> {
    return catalogCache.get(defaultParcelSort, async () =>
        (await takeEarlyCityCatalog()) ??
        fetchParcelCatalog(parseParcelSortChoice(defaultParcelSort)!, fetch, AbortSignal.timeout(2500)));
}

const maxInput = 512 * 1024;
const entities: Record<string, string> = Object.assign(Object.create(null), {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014',
});

function publicText(value: unknown, limit: number): string {
    if (typeof value !== 'string') return '';
    // Legacy formatted comments become plain display text, still for textContent only.
    return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\b[^>]*>|<\/(?:p|div|li)\s*>/gi, '\n')
        .replace(/<!--[\s\S]*?-->|<\/?[a-z][^<>]*>/gi, '')
        .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, entity: string) => {
            if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? whole;
            const hex = entity[1].toLowerCase() === 'x';
            const cp = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
            return cp > 0 && cp <= 0x10ffff && !(0xd800 <= cp && cp <= 0xdfff)
                ? String.fromCodePoint(cp) : '';
        })
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim().slice(0, limit);
}

async function boundedJSON(response: Awaited<ReturnType<typeof fetch>>): Promise<unknown> {
    if (!response.ok || !response.body) throw new Error('Review list unavailable');
    if (Number(response.headers.get('content-length')) > maxInput) {
        void response.body.cancel().catch(() => undefined);
        throw new Error('Review list too large');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let count = 0, text = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return JSON.parse(text + decoder.decode());
            count += value.byteLength;
            if (count > maxInput) throw new Error('Review list too large');
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        void reader.cancel().catch(() => undefined);
        reader.releaseLock();
    }
}

export async function fetchPublicReviews(project: string, request: typeof fetch = globalThis.fetch): Promise<ReviewResult> {
    if (!/^[a-z0-9_-]{1,80}$/i.test(project)) throw Error('Invalid project id');
    const response = await request(readAPI, {
        method:'POST', headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({page:project}), credentials:'omit', redirect:'error',
        signal:AbortSignal.timeout(6500),
    });
    const data = await boundedJSON(response);
    if (!Array.isArray(data)) throw Error('Invalid review list');
    const reviews = data.flatMap(value => {
        if (!value || typeof value !== 'object') return [];
        const body = publicText(value.body, 3000);
        if (!body) return [];
        const date = typeof value.createdAt === 'string' && value.createdAt.length <= 64 ? new Date(value.createdAt) : undefined;
        return [{name:publicText(value.userNickName,100), body,
            created:date && Number.isFinite(date.getTime()) ? date.toISOString() : ''}];
    }).sort((a,b) => b.created.localeCompare(a.created)).slice(0,80);
    return {reviews,writeUrl:builtinWriteUrl(project)};
}

function loadReviews(project: string, refresh = false): Promise<ReviewResult> {
    return reviewCache.get(project.toLowerCase(), () => fetchPublicReviews(project), refresh);
}

function loadScreenshot(url: string): Promise<HTMLImageElement> {
    return screenshotCache.get(url, () => new Promise((resolve,reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        const done = (ok: boolean) => {
            clearTimeout(timeout);
            image.onload = image.onerror = null;
            if (ok) resolve(image);
            else { image.removeAttribute('src'); reject(Error('Screenshot unavailable')); }
        };
        const timeout = window.setTimeout(() => done(false), 7000);
        image.onload = () => done(true);
        image.onerror = () => done(false);
        image.src = url;
    }));
}

export type ProjectExhibitData = {
    photos: string[];
    info?: CityProjectInfo;
    reviews?: ReviewResult;
    pendingCatalog?: Promise<Pick<ProjectExhibitData, 'photos' | 'info'> | undefined>;
    pendingReviews?: Promise<ReviewResult | undefined>;
};

// A room is navigable with its embedded screenshots even while the public API is slow.
// Keep the shared page cache, and let the room update its panels in place.
export function beginProjectExhibitData(project: string): ProjectExhibitData {
    const locale = typeof getLocale === 'function' ? getLocale() : document.documentElement.lang;
    const content = (raw: unknown[]) =>
        ({photos: cityPhotoUrls(raw, project), info: cityProjectInfo(raw, project, locale)});
    const raw = catalogCache.peek(defaultParcelSort);
    const reviews = reviewCache.peek(project.toLowerCase());
    return {
        ...content(raw ?? []), reviews,
        pendingCatalog: raw === undefined
            ? loadCityProjectCatalog().then(content).catch(() => undefined) : undefined,
        pendingReviews: reviews === undefined
            ? loadReviews(project).catch(() => undefined) : undefined,
    };
}

export async function prepareProjectExhibitData(project: string): Promise<ProjectExhibitData> {
    const { photos, info, reviews, pendingCatalog, pendingReviews } = beginProjectExhibitData(project);
    const [catalog, updatedReviews] = await Promise.all([pendingCatalog, pendingReviews]);
    return { ...(catalog ?? {photos, info}), reviews: updatedReviews ?? reviews };
}

export function warmProjectExhibits(projects: readonly string[], preloadPhotos: boolean): void {
    // Don't wait for reviews or images to show the city itself.
    void (async () => {
        for (let i=0; i<projects.length; i+=3) {
            await Promise.allSettled(projects.slice(i,i+3).map(project => loadReviews(project)));
        }
    })();
    if (!preloadPhotos) return;
    void loadCityProjectCatalog().then(async raw => {
        const covers = [...new Set(projects.flatMap(project => cityPhotoUrls(raw,project).slice(0,1)))];
        // At most two cover downloads in parallel, not the entire galleries.
        for (let i=0; i<covers.length; i+=2) {
            await Promise.allSettled(covers.slice(i,i+2).map(loadScreenshot));
        }
    }).catch(() => {});
}

const copy = {
    ru: {
        photos:'Скриншоты', reviews:'Отзывы', close:'Закрыть', previous:'Предыдущий', next:'Следующий',
        enlarge:'Увеличить', read:'Читать', empty:'Пока нет отзывов', missing:'Не удалось загрузить', loading:'Загрузка…',
        add:'Оставить комментарий', send:'Отправить', comment:'Ваш комментарий', posting:'Отправка…',
        sent:'Комментарий отправлен', signIn:'Продолжить на maserplay.ru', unavailable:'Нет снимков',
    },
    en: {
        photos:'Screenshots', reviews:'Reviews', close:'Close', previous:'Previous', next:'Next',
        enlarge:'Enlarge', read:'Read', empty:'No reviews yet', missing:'Could not load', loading:'Loading…',
        add:'Leave a comment', send:'Post', comment:'Your comment', posting:'Posting…',
        sent:'Comment posted', signIn:'Continue on maserplay.ru', unavailable:'No screenshots',
    },
};
function builtinWriteUrl(project: string): string {
    return apiOrigin + '/Project/' + encodeURIComponent(project) + '#addCommentForm';
}
function normalizeWriteUrl(url: unknown, project: string) {
    if (typeof url === 'string') {
        try {
            const parsed = new URL(url);
            if (parsed.origin === apiOrigin && parsed.pathname.toLowerCase() === ('/Project/' + project).toLowerCase()) {
                return parsed.href;
            }
        } catch { /* use trusted default */ }
    }
    return builtinWriteUrl(project);
}

function button(label: string, action: () => void, className = 'btn btn-outline-light'): HTMLButtonElement {
    const element = document.createElement('button');
    element.className = className;
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
}

export class ProjectExhibits {
    private readonly abort = new AbortController();
    private readonly screens: Screen[] = [];
    private readonly restore: (() => void)[] = [];
    private readonly ray = new T.Raycaster();
    private readonly cursor = new T.Vector2();
    private readonly labels = copy[document.documentElement.lang.startsWith('ru') ? 'ru' : 'en'];
    private readonly embeddedByPage = new Map<number, Shot>();
    private embedded: Shot[] = [];
    private photos: Shot[] = [];
    private reviews: Review[] = [];
    private reviewStatus: 'loading' | 'ready' | 'error' = 'error';
    private writeUrl: string;
    private readonly allowPost = mayUseOfficialCommentAPI(location.origin);
    private mediaDialog?: { element: HTMLDialogElement; body: HTMLElement; rail: Rail; screen?: Screen };
    private pointer?: { id: number; x: number; y: number; moved: boolean };
    private active = true;
    private floor = 1;
    private toolbar?: HTMLElement;
    private pendingPost = false;
    private focused?: Screen;
    private focusBar?: HTMLElement;
    private projectInfo?: CityProjectInfo;
    private infoScreen?: Screen;
    private infoPhoto?: HTMLCanvasElement;
    private infoSlide?: { screen: Screen; finish: () => void; cancel: () => void };
    private infoClosing = false;
    private infoDialog?: HTMLDialogElement;
    private readonly infoLabels = fallbackProjectInfoLabels(document.getElementById("city-project-info")?.dataset);

    constructor(private project: string, private room: T.Object3D, private building: T.Object3D,
        private viewerCamera: T.Camera, private controller: CityCameraController, private id: string, data: ProjectExhibitData, entrySignal?: AbortSignal) {
        this.writeUrl = builtinWriteUrl(project);
        room.traverse(node => {
            if (!(node instanceof T.Mesh) || node.userData.exhibitBack || Array.isArray(node.material) || !node.userData.media_for ||
                !node.geometry.getAttribute('uv')) return;
            const kind = node.userData.web_role === 'media-surface' ? 'photos' :
                node.userData.web_role === 'review-surface' ? 'reviews' : undefined;
            if (!kind) return;
            const original = node.material;
            if (kind === 'photos' && original.map?.image && size(original.map.image).w > 0) {
                const index = Number(node.userData.gallery_page ?? node.userData.page_start - 1);
                const page = Number.isSafeInteger(index) && index >= 0 ? index : this.embeddedByPage.size;
                this.embeddedByPage.set(page,{image:original.map.image});
            }
            const frame=openExhibitFrame(node);
            if(!frame) return;
            const {width,height}=exhibitTexturePixels(frame);
            const preview=makeSurface(width,height);
            if(!preview) {frame.restore();return;}
            const material = new T.MeshBasicMaterial({map:preview.texture,toneMapped:false,
                side:kind==='reviews'?T.DoubleSide:original.side});
            if(kind==='reviews') {
                // A freestanding review board can be selected from behind. Its text stays readable
                // without mirroring, and the camera can then walk to the authored front.
                material.onBeforeCompile=shader=>{
                    const chunk=T.ShaderChunk.map_fragment.replace('map, vMapUv',
                        'map, gl_FrontFacing ? vMapUv : vec2(1.0-vMapUv.x, vMapUv.y)');
                    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',chunk);
                };
                material.customProgramCacheKey=()=> 'city-readable-review-back-v1';
            }
            node.material=material;
            const slot=Number(node.userData.page_start??String(node.userData.media_for).split('.').at(-1))-1;
            let backFace:T.Mesh|undefined;
            if(node.userData.media_for==='point.avenue.06.comments.03' && node.parent) {
                // In the audited QV model the solid card's rear face is 39 mm behind
                // the review surface. Place its second interactive face just ahead of it.
                const normals=node.geometry.getAttribute('normal');
                if(normals?.count) {
                    const front=new T.Vector3().fromBufferAttribute(normals,0).applyQuaternion(node.quaternion).normalize();
                    backFace=node.clone(false);
                    backFace.name=node.name+'_rear';
                    backFace.userData.exhibitBack=true;
                    backFace.position.addScaledVector(front,-.042);
                    backFace.castShadow=false;
                    node.parent.add(backFace);
                }
            }
            const screen={mesh:node,backFace,kind,material,frame,preview,
                slot:Number.isSafeInteger(slot)&&slot>=0?slot:0,current:0,version:0} satisfies Screen;
            this.screens.push(screen);
            this.restore.push(()=>{
                backFace?.removeFromParent();
                frame.restore();
                node.material=original;
                this.releaseSharp(screen);
                preview.texture.dispose();
                material.dispose();
            });
        });
        if (!this.screens.length) return;
        this.embedded = [...this.embeddedByPage].sort((a,b)=>a[0]-b[0]).map(([,shot])=>shot);
        this.projectInfo = data.info;
        this.setPhotos(data.photos.length ? data.photos.map(url => ({url})) : this.embedded);
        if (data.reviews) this.acceptReviews(data.reviews);
        else {
            this.reviewStatus = data.pendingReviews ? 'loading' : 'error';
            this.paintReviews();
        }
        void data.pendingCatalog?.then(content => {
            if (!this.active || !content) return;
            this.projectInfo = content.info;
            this.setPhotos(content.photos.length ? content.photos.map(url => ({url})) : this.embedded);
            this.syncAboutControl();
        });
        void data.pendingReviews?.then(reviews => {
            if (!this.active || this.reviewStatus !== 'loading') return;
            if (reviews) this.acceptReviews(reviews);
            else {
                this.reviewStatus = 'error';
                this.paintReviews();
            }
        });
        this.restore.push(controller.onRoomReady(id, () => this.installInputs(), entrySignal));
    }

    setFloor(floor: number) {
        this.floor = floor;
        this.toolbar?.remove();
        this.toolbar = undefined;
        if (this.controller.interiorBuildingId === this.id) this.showToolbar();
    }

    private slotOnFloor(screen: Screen) {
        return Number(screen.mesh.userData.city_floor ?? 1) === this.floor;
    }

    private showToolbar() {
        const bar = document.createElement('nav');
        bar.className = 'city-exhibit-controls';
        bar.setAttribute('aria-label', this.labels.photos + ' / ' + this.labels.reviews);
        for (const [kind,label] of [['photos',this.labels.photos],['reviews',this.labels.reviews]] as const) {
            const first = this.screens.find(s => s.kind === kind && this.slotOnFloor(s));
            if (first) bar.append(button(label, () => this.open(first),
                kind === 'photos' ? 'btn city-control city-control--gallery' : 'btn city-control city-control--reviews'));
        }
        (document.getElementById('city-interior-controls') ?? document.body).append(bar);
        this.toolbar = bar;
        this.syncAboutControl();
    }

    private aboutFrame(floor: number): Screen | undefined {
        return this.screens.filter(screen => screen.kind === "photos" &&
            Number(screen.mesh.userData.city_floor ?? 1) === floor)
            .sort((a,b) => b.frame.width*b.frame.height - a.frame.width*a.frame.height || a.slot-b.slot)[0];
    }

    private syncAboutControl(): void {
        if (!this.projectInfo || !this.toolbar) return;
        const existing = this.toolbar.querySelector<HTMLButtonElement>(".city-exhibit-about");
        if (existing) { existing.textContent = this.infoLabels.about; return; }
        const control = button(this.infoLabels.about, () => this.openAbout(), "btn city-exhibit-about city-control city-control--about");
        this.toolbar.append(control);
    }

    private openAbout(): void {
        if (!this.projectInfo || this.focused || this.controller.walkingInside ||
            this.controller.interiorBuildingId !== this.id) return;
        const screen = this.aboutFrame(this.floor);
        if (screen && photoMode() === "scene") {
            const photo = document.createElement('canvas');
            const source = screen.preview.canvas;
            const ratio = Math.min(1, 960 / Math.max(source.width, source.height));
            photo.width = Math.max(1, Math.round(source.width * ratio));
            photo.height = Math.max(1, Math.round(source.height * ratio));
            photo.getContext('2d')?.drawImage(source, 0, 0, photo.width, photo.height);
            this.infoPhoto = photo;
            this.infoScreen = screen;
            if (this.focusFrame(screen)) {
                const info = (screen.sharp ?? screen.preview).canvas;
                this.slideInfoCard(screen, photo, info, 1, () => this.paintScreen(screen));
                return;
            }
            this.infoPhoto = undefined;
            this.infoScreen = undefined;
        }
        this.openAboutDialog();
    }

    private slideInfoCard(screen: Screen, from: HTMLCanvasElement, to: HTMLCanvasElement,
        direction: 1 | -1, done: () => void): void {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
        const scale = Math.min(1, 960 / Math.max(to.width, to.height));
        const surface = makeSurface(Math.max(1, Math.round(to.width * scale)), Math.max(1, Math.round(to.height * scale)));
        if (!surface) { done(); return; }
        const originalMap = screen.material.map;
        const {paint,texture,canvas:{width,height}} = surface;
        const start = performance.now();
        let frame = 0;
        const cancel = () => {
            cancelAnimationFrame(frame);
            if (screen.material.map === texture) screen.material.map = originalMap;
            texture.dispose();
            this.infoSlide = undefined;
        };
        const finish = () => { cancel(); done(); };
        this.infoSlide = {screen,cancel,finish};
        ++screen.version;
        screen.material.map = texture;
        const draw = (now: number) => {
            const progress = T.MathUtils.clamp((now - start) / 310, 0, 1);
            const offset = (progress * progress * (3 - 2 * progress)) * width;
            paint.fillStyle = '#101823'; paint.fillRect(0,0,width,height);
            paint.drawImage(from, -direction * offset, 0, width, height);
            paint.drawImage(to, direction * (width - offset), 0, width, height);
            const seam = direction > 0 ? width - offset : offset;
            const shade = paint.createLinearGradient(seam - 8, 0, seam + 8, 0);
            shade.addColorStop(0,'#0000'); shade.addColorStop(.5,'#000a'); shade.addColorStop(1,'#0000');
            paint.fillStyle = shade; paint.fillRect(seam - 8,0,16,height);
            texture.needsUpdate = true;
            if (progress === 1) finish();
            else frame = requestAnimationFrame(draw);
        };
        draw(start);
    }

    private closeFocusedCard(): void {
        const screen = this.infoScreen;
        if (!screen || !this.infoPhoto) { this.controller.closeExhibitFocus(); return; }
        if (this.infoClosing) return;
        this.infoClosing = true;
        this.infoSlide?.finish();
        const card = (screen.sharp ?? screen.preview).canvas;
        this.slideInfoCard(screen, card, this.infoPhoto, -1, () => {
            this.infoScreen = undefined;
            this.infoPhoto = undefined;
            this.paintScreen(screen);
            if (!this.controller.closeExhibitFocus()) this.infoClosing = false;
        });
    }

    private openAboutDialog(): void {
        const info = this.projectInfo;
        if (!info || this.infoDialog || this.mediaDialog || this.controller.walkingInside ||
            this.controller.interiorBuildingId !== this.id) return;
        const dialog = document.createElement("dialog");
        dialog.className = "city-exhibit-dialog city-project-info-dialog city-about-card";
        dialog.setAttribute("aria-label", this.infoLabels.about);
        const body = document.createElement("article");
        body.className = "city-exhibit-dialog-body city-project-info-body";
        const header = document.createElement("header");
        const sectionName = document.createElement("p");
        sectionName.className = "city-about-kicker";
        sectionName.textContent = this.infoLabels.about;
        header.append(sectionName);
        const title = document.createElement("h2");
        title.textContent = info.name;
        header.append(title);
        if (info.archived) {
            const badge = document.createElement("span");
            badge.className = "city-project-archive";
            badge.textContent = this.infoLabels.archive;
            header.append(badge);
        }
        body.append(header);
        const dates = document.createElement("dl");
        for (const [label, value] of [[this.infoLabels.created, info.created], [this.infoLabels.updated, info.updated]] as const) {
            if (!value) continue;
            const key = document.createElement("dt"), dateText = document.createElement("dd");
            key.textContent = label; dateText.textContent = value;
            dates.append(key, dateText);
        }
        if (dates.childElementCount) body.append(dates);
        if (info.description) {
            const p = document.createElement("p");
            p.className = "city-exhibit-review city-about-description";
            p.textContent = info.description;
            body.append(p);
        }
        if (info.links.length) {
            const links = document.createElement("nav");
            links.className = "city-project-info-links";
            links.setAttribute("aria-label", this.infoLabels.links);
            for (const {url,label} of info.links) {
                const a = document.createElement("a");
                a.className = "btn btn-outline-light";
                a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
                a.textContent = label || this.infoLabels.site;
                links.append(a);
            }
            body.append(links);
        }
        const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
        let closing = false;
        const closeCard = () => {
            if (closing || !dialog.open) return;
            closing = true;
            if (!motion()) { dialog.close(); return; }
            for (const animation of dialog.getAnimations()) animation.cancel();
            const animation = dialog.animate(
                [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(3rem)', opacity: 0 }],
                { duration: 190, easing: 'ease-in', fill: 'forwards' });
            void animation.finished.then(() => { if (dialog.open) dialog.close(); }, () => {});
        };
        dialog.addEventListener('cancel', event => { event.preventDefault(); closeCard(); });
        const close = button(this.labels.close, closeCard);
        close.classList.add("city-exhibit-close");
        close.autofocus = true;
        dialog.append(close, body);
        dialog.addEventListener("close", () => {
            if (this.infoDialog === dialog) {
                this.infoDialog = undefined;
                this.controller.setPhotoOverlay(false);
            }
            dialog.remove();
        }, { once: true });
        document.body.append(dialog);
        this.infoDialog = dialog;
        dialog.showModal();
        if (motion()) dialog.animate(
            [{ transform: 'translateX(3rem)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
            { duration: 250, easing: 'cubic-bezier(.2,.75,.3,1)' });
        this.controller.setPhotoOverlay(true);
    }

    private installInputs() {
        const canvas = document.querySelector<HTMLCanvasElement>('#canvas');
        if (!canvas || !this.active) return;
        this.showToolbar();
        const signal = this.abort.signal;
        canvas.addEventListener('pointerdown', event => {
            if (this.controller.interiorBuildingId !== this.id || this.controller.walkingInside || event.button !== 0 || !event.isPrimary) return;
            this.pointer = {id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
        }, {signal});
        canvas.addEventListener('pointermove', event => {
            const p = this.pointer;
            if (!p || p.id !== event.pointerId) return;
            p.moved ||= Math.hypot(event.clientX-p.x,event.clientY-p.y)>7;
        }, {signal});
        canvas.addEventListener('pointercancel', () => { this.pointer=undefined; }, {signal});
        window.addEventListener('keydown', event => {
            if (!this.focused || this.mediaDialog?.element.open || this.infoDialog?.open || this.controller.interiorBuildingId !== this.id) return;
            if (event.key === 'Escape') {
                this.closeFocusedCard();
                event.preventDefault();
                event.stopPropagation();
            } else if (!this.infoScreen && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                this.turn(this.focused,event.key === 'ArrowLeft' ? -1 : 1);
                event.preventDefault();
            }
        }, {signal,capture:true});
        canvas.addEventListener('click', event => {
            const p = this.pointer;
            this.pointer = undefined;
            if (!p || p.moved || this.mediaDialog || this.infoDialog || this.controller.walkingInside || this.controller.interiorBuildingId !== this.id) return;
            const rect = canvas.getBoundingClientRect();
            this.cursor.set((event.clientX - rect.left) / rect.width * 2 - 1,
                1 - (event.clientY - rect.top) / rect.height * 2);
            this.ray.setFromCamera(this.cursor, this.viewerCamera);
            const hit = this.ray.intersectObject(this.building,true).find(row => {
                if (!row.object.visible || row.object.userData.projectWindowPreview) return false;
                for (let parent = row.object.parent; parent; parent = parent.parent) if (!parent.visible) return false;
                return true;
            });
            const screen = hit && this.screens.find(s => (s.mesh===hit.object||s.backFace===hit.object) && this.slotOnFloor(s));
            if (!screen || !hit.uv) return;
            if (screen === this.infoScreen) { this.openAboutDialog(); return; }
            const back = screen.kind==='reviews' && !!hit.face &&
                hit.face.normal.clone().transformDirection(hit.object.matrixWorld).dot(this.ray.ray.direction)>0;
            const step = exhibitAction({x:back?1-hit.uv.x:hit.uv.x,y:hit.uv.y},this.count(screen));
            if (step) this.turn(screen,step);
            else if (!this.focused || this.focused !== screen) this.open(screen);
            else if (hit.uv.y>=exhibitBody) this.openDialog(screen);
        }, {signal});
    }

    private setPhotos(shots: Shot[]) {
        const fallback = this.embedded;
        const first = this.photos.length === 0;
        this.photos = shots.map((shot, i) => ({...shot, image: shot.image ?? fallback[i]?.image}));
        for (const s of this.screens) if (s.kind === 'photos') {
            s.current = modulo(first ? s.slot : s.current,this.photos.length);
            this.paintScreen(s);
        }
        if (this.mediaDialog?.rail === 'photo') this.refreshMedia();
    }
    private getImage(shot?: Shot): Promise<CanvasImageSource | undefined> {
        if (!shot?.url) return Promise.resolve(shot?.image);
        return loadScreenshot(shot.url).catch(() => shot.image);
    }
    private async fetchReviews() {
        try {
            const payload = await loadReviews(this.project, true);
            if (this.active) this.acceptReviews(payload);
        } catch {
            if (this.active && this.reviewStatus !== 'ready') this.paintReviews();
        }
    }
    private acceptReviews(payload: ReviewResult) {
        if (!this.active || !Array.isArray(payload?.reviews)) throw Error('Invalid review list');
        this.reviews = payload.reviews.slice(0,100).filter(r => typeof r?.body === 'string');
        this.writeUrl = normalizeWriteUrl(payload.writeUrl,this.project);
        this.reviewStatus = 'ready';
        for (const s of this.screens) if (s.kind === 'reviews') s.current = modulo(s.slot,this.reviews.length);
        this.paintReviews();
    }
    private paintReviews() {
        for (const s of this.screens) if (s.kind === 'reviews') this.paintScreen(s);
        if (this.mediaDialog?.rail === 'review') this.refreshMedia();
    }
    private count(s: Screen) { return s.kind === 'photos' ? this.photos.length : this.reviews.length; }
    private turn(s: Screen, by: number) {
        s.current = modulo(s.current + by,this.count(s));
        this.paintScreen(s);
        if (this.mediaDialog?.screen === s) this.refreshMedia(by);
        if (this.focused === s) this.refreshFocusBar();
    }
    private reviewMessage() {
        return this.reviewStatus === 'ready' ? this.labels.empty :
            this.reviewStatus === 'loading' ? this.labels.loading : this.labels.missing;
    }
    private releaseSharp(screen: Screen) {
        if(!screen.sharp) return;
        screen.material.map=screen.preview.texture;
        screen.sharp.texture.dispose();
        screen.sharp=undefined;
    }

    private activeSurface(screen: Screen, image?: CanvasImageSource): Surface {
        if(screen!==this.focused) return screen.preview;
        const source=image?size(image):undefined;
        const {width,height}=exhibitTexturePixels(screen.frame,source?{width:source.w,height:source.h}:undefined,true);
        const existing=screen.sharp;
        if(existing?.canvas.width===width && existing.canvas.height===height) return existing;
        this.releaseSharp(screen);
        const next=makeSurface(width,height);
        if(!next) return screen.preview;
        screen.sharp=next;
        screen.material.map=next.texture;
        return next;
    }

    private paintScreen(screen: Screen) {
        if (this.infoSlide?.screen === screen) return;
        const {kind}=screen;
        const version=++screen.version;
        if (screen === this.infoScreen && this.projectInfo) {
            const {paint,canvas,texture} = this.activeSurface(screen);
            paintProjectInfo(paint,canvas.width,canvas.height,this.projectInfo,this.infoLabels);
            screen.material.map = texture;
            texture.needsUpdate = true;
            return;
        }
        const render=(image?:CanvasImageSource)=>{
            if (!this.active || version !== screen.version) return;
            // Do not upload a sharp placeholder for a remote image that hasn't finished.
            const surface=this.focused===screen && kind==='photos' && !image ? screen.preview : this.activeSurface(screen,image);
            const {paint:c,canvas,texture}=surface;
            const {width:w,height:h}=canvas;
            const head=kind==='reviews'?h*.17:0;
            const body=Math.round(h*exhibitBody);
            c.fillStyle='#19202c'; c.fillRect(0,0,w,h);
            if (image) {
                const {w:iw,h:ih}=size(image);
                const r=fittedImage(iw,ih,w,body);
                c.drawImage(image,r.x,r.y,r.w,r.h);
            }
            const comment = this.reviews[screen.current];
            const currentCount = this.count(screen);
            c.textAlign = 'center'; c.textBaseline='middle';
            if (kind === 'reviews') {
                const finish=c.createLinearGradient(0,0,0,head);
                finish.addColorStop(0,'#2c4255'); finish.addColorStop(1,'#213143');
                c.fillStyle=finish; c.fillRect(0,0,w,head);
                c.fillStyle='#7798ac'; c.fillRect(w*.055,head-1,w*.89,1);
                c.fillStyle='#c5e2ef';
                c.font='bold '+Math.floor(Math.min(h*.088,w*.12))+'px system-ui';
                c.fillText(this.labels.reviews,w/2,head/2,w*.88);
                c.fillStyle='#f1f5f8';
                c.font=Math.floor(Math.min(h*.071,w*.075))+'px system-ui';
                c.textAlign='left';
                if (comment) {
                    c.fillText(comment.name,w*.06,h*.255,w*.88);
                    const words=comment.body.trim().split(/\s+/), lines:string[]=[];
                    let line='';
                    for (const word of words) {
                        if (lines.length > 4) break;
                        if(line && (c.measureText(line+' '+word).width>w*.88)) { lines.push(line); line=''; }
                        line+=(line?' ':'')+word;
                    }
                    if(line) lines.push(line);
                    lines.slice(0,4).forEach((value,i)=>c.fillText(value+(i===3&&lines.length>4?'…':''),w*.06,h*(.36+i*.104),w*.88));
                } else c.fillText(this.reviewMessage(),w*.06,h*.44,w*.88);
            } else if (!image) {
                c.font=Math.floor(h*.078)+'px system-ui';
                c.fillText(currentCount ? this.labels.loading : this.labels.unavailable,w/2,body/2,w*.9);
            }
            const narrow=w/h<.85;
            const pager=currentCount>1?(screen.current+1)+' / '+currentCount:'';
            const middle=kind==='photos' ? this.labels.enlarge : comment ? this.labels.read : this.labels.add;
            const caption=narrow?(pager||(kind==='photos'?'+':this.labels.read)):(middle+(pager?' · '+pager:''));
            paintExhibitFooter(c,w,h,caption,kind,currentCount>1);
            screen.material.map=texture;
            texture.needsUpdate=true;
        };
        if (kind === 'reviews') {render();return;}
        const shot = this.photos[screen.current];
        const cached = shot?.url ? screenshotCache.peek(shot.url) : undefined;
        render(cached ?? shot?.image);
        if (shot?.url && !cached) void this.getImage(shot).then(render);
    }

    private open(s: Screen) {
        if (this.controller.walkingInside || this.controller.interiorBuildingId !== this.id) return;
        if (photoMode()==='scene') {
            // Focus the frame even if the image has not arrived yet.
            if (this.focusFrame(s)) return;
            if (photoViewSetting()==='scene') {
                warnAlert(document.querySelector<HTMLElement>('#city-photo-view')?.dataset.focusUnavailable ?? 'Camera approach is unavailable here');
                return;
            }
        }
        this.openDialog(s);
    }

    private focusFrame(screen: Screen): boolean {
        if (this.focused) return true;
        const eye = this.viewerCamera;
        if (!(eye instanceof T.PerspectiveCamera)) return false;
        const mesh = screen.mesh;
        mesh.geometry.computeBoundingBox();
        const bounds = mesh.geometry.boundingBox;
        if (!bounds) return false;
        const center = mesh.localToWorld(bounds.getCenter(new T.Vector3()));
        const axis = new T.Vector3().subVectors(center,eye.position);
        const distance = axis.length();
        if (distance < .25) return false;
        axis.normalize();
        const dimensions = exhibitWorldDimensions(mesh);
        if (!dimensions || dimensions.width < .01 || dimensions.height < .01) return false;
        const {width,height}=dimensions;

        // Only move along the actual line of sight. Check both shoulders and above/below the eye
        // so the motion cannot go through the Lava diorama, rails, or window/wall geometry.
        let obstacleDistance = Infinity;
        const lateral = new T.Vector3().crossVectors(axis,eye.up).normalize();
        const vertical = new T.Vector3().crossVectors(lateral,axis).normalize();
        const ray = new T.Raycaster();
        const origin = new T.Vector3();
        const blockers: T.Object3D[] = [];
        this.building.traverseVisible(node=>{
            if(node === mesh || node.userData.projectWindowPreview) return;
            if(node instanceof T.Mesh) blockers.push(node);
        });
        for (const [x,y] of [[0,0],[.20,0],[-.20,0],[0,.20],[0,-.20]]) {
            origin.copy(eye.position).addScaledVector(lateral,x).addScaledVector(vertical,y);
            ray.set(origin,axis);
            ray.far=Math.min(distance-.15,3.0);
            const hit = ray.intersectObjects(blockers,false)[0];
            if (hit) obstacleDistance = Math.min(obstacleDistance,hit.distance);
        }
        const authored=projectExhibitPath(this.id,String(screen.mesh.userData.media_for));
        const points=authored && authored.floor===this.floor
            ? authored.points.map(p=>this.building.localToWorld(new T.Vector3().fromArray(p))) : undefined;
        const pathStart = authored && points && points.length>=2 && points[0].distanceToSquared(eye.position)<.06;
        const pathLook = pathStart ? this.building.localToWorld(new T.Vector3().fromArray(authored.lookAt)) : undefined;
        const angle=Math.max(height/1.36,width/(1.42*Math.max(.25,eye.aspect)));
        const pathFov=pathLook && points ? T.MathUtils.radToDeg(2*Math.atan(angle/points.at(-1)!.distanceTo(pathLook))) : Infinity;
        const usePath=!!pathLook && pathFov<=projectExhibitMaxFov;
        let position:T.Vector3;
        let fov:number;
        let lookAt=center;
        if(usePath) {
            position=points!.at(-1)!;
            lookAt=pathLook;
            fov=Math.max(20,pathFov);
        } else {
            const frame=exhibitView(distance,width,height,eye.aspect,eye.fov,obstacleDistance);
            position=eye.position.clone().addScaledVector(axis,frame.travel);
            fov=frame.fov;
        }
        if (!this.controller.focusExhibit(position,lookAt,fov,()=>{
            this.infoSlide?.cancel();
            this.focused=undefined;
            this.infoScreen=undefined;
            this.infoPhoto=undefined;
            this.infoClosing=false;
            this.releaseSharp(screen);
            this.paintScreen(screen);
            this.focusBar?.remove();
            this.focusBar=undefined;
            if(this.toolbar) this.toolbar.hidden=false;
        },usePath?points!.slice(1,-1):undefined)) return false;
        this.focused=screen;
        this.paintScreen(screen);
        if(this.toolbar) this.toolbar.hidden=true;
        this.refreshFocusBar();
        return true;
    }

    private refreshFocusBar() {
        const screen=this.focused;
        if(!screen) return;
        if(!this.focusBar) {
            this.focusBar=document.createElement('nav');
            this.focusBar.className='city-exhibit-controls city-exhibit-focus';
            this.focusBar.setAttribute('aria-label',screen.kind==='photos'?this.labels.photos:this.labels.reviews);
            (document.getElementById('city-interior-controls') ?? document.body).append(this.focusBar);
        }
        const back=button(this.labels.close,()=>this.closeFocusedCard(),'btn city-control city-control--close');
        if (screen === this.infoScreen) {
            this.focusBar.setAttribute('aria-label', this.infoLabels.about);
            this.focusBar.replaceChildren(back, button(this.infoLabels.full, () => this.openAboutDialog(),
                'btn city-control city-control--about'));
            return;
        }
        const full=button(screen.kind==='photos'?this.labels.enlarge:this.labels.read,()=>this.openDialog(screen),
            screen.kind === 'photos' ? 'btn city-control city-control--gallery' : 'btn city-control city-control--reviews');
        this.focusBar.replaceChildren(back);
        const count=this.count(screen);
        if(count>1) {
            const left=button('‹',()=>this.turn(screen,-1)), right=button('›',()=>this.turn(screen,1));
            left.setAttribute('aria-label',this.labels.previous);
            right.setAttribute('aria-label',this.labels.next);
            const page=document.createElement('span');
            page.textContent=(screen.current+1)+' / '+count;
            this.focusBar.append(left,page,right);
        }
        this.focusBar.append(full);
    }

    private openDialog(s: Screen) {
        if (this.mediaDialog?.element.open || this.controller.walkingInside ||
            this.controller.interiorBuildingId !== this.id) return;
        this.mediaDialog?.element.remove();
        this.mediaDialog = undefined;
        const dialog = document.createElement('dialog');
        dialog.className = 'city-exhibit-dialog city-exhibit-fullscreen' +
            (s.kind==='reviews'?' city-review-fullscreen':' city-photo-fullscreen');
        dialog.setAttribute('aria-label', s.kind === 'photos' ? this.labels.photos : this.labels.reviews);
        const photo = s.kind==='photos';
        const close = button('', () => dialog.close(), 'city-media-close');
        close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14m0-14L5 19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        close.setAttribute('aria-label',this.labels.close);
        if (photo) {
            for(const position of ['previous','next']) {
                const frame=document.createElement('div');
                frame.className='city-photo-side city-photo-side--'+position;
                frame.setAttribute('aria-hidden','true');
                dialog.append(frame);
            }
        } else {
            const wall=document.createElement('div');
            wall.className='city-review-wall';
            wall.setAttribute('aria-hidden','true');
            for(let i=0;i<6;i++) wall.append(document.createElement('span'));
            dialog.append(wall);
        }
        const body = document.createElement('div');
        body.className = 'city-exhibit-dialog-body';
        dialog.append(close,body);
        document.body.append(dialog);
        this.mediaDialog={element:dialog,body,rail:s.kind==='photos'?'photo':'review',screen:s};
        dialog.addEventListener('close', () => {
            if (this.mediaDialog?.element === dialog) {
                this.mediaDialog=undefined;
                this.controller.setPhotoOverlay(false);
            }
            dialog.remove();
        }, {once:true});
        dialog.addEventListener('click', event => { if (event.target===dialog) dialog.close(); });
        dialog.addEventListener('keydown', event=>{
            if (event.target instanceof HTMLTextAreaElement) return;
            if (photo && (event.key==='ArrowLeft'||event.key==='ArrowRight')) {
                event.preventDefault();
                this.turn(s,event.key==='ArrowLeft'?-1:1);
            }
        });
        dialog.showModal();
        this.controller.setPhotoOverlay(true);
        this.refreshMedia();
    }
    private photoMedia(source: CanvasImageSource, decorative=false): HTMLImageElement|HTMLCanvasElement {
        if(source instanceof HTMLImageElement) {
            const media=document.createElement('img');
            media.crossOrigin='anonymous'; media.src=source.src; media.alt=decorative?'':this.labels.photos;
            return media;
        }
        const media=document.createElement('canvas'), {w,h}=size(source);
        media.width=w; media.height=h; media.getContext('2d')?.drawImage(source,0,0);
        if(!decorative) media.setAttribute('aria-label',this.labels.photos);
        return media;
    }

    private paintAdjacentPhotos(dialog: HTMLDialogElement, page: number, current: HTMLElement) {
        for(const [step,side] of [[-1,'previous'],[1,'next']] as const) {
            const frame=dialog.querySelector('.city-photo-side--'+side);
            if (!frame) continue;
            if (this.photos.length<2) { frame.replaceChildren(); continue; }
            const shot=this.photos[modulo(page+step,this.photos.length)];
            void this.getImage(shot).then(image=>{
                if(!this.active || !current.isConnected || dialog.querySelector('.city-photo-current')!==current) return;
                if(image) frame.replaceChildren(this.photoMedia(image,true));
                else frame.replaceChildren();
            });
        }
    }

    private refreshMedia(direction=0) {
        const view=this.mediaDialog, s=view?.screen;
        if(!view||!s) return;
        const photo=s.kind==='photos';
        const previous=photo ? view.body.querySelector<HTMLElement>('.city-photo-current') : null;
        const active=document.activeElement;
        const pressed=active && view.body.contains(active) ? active.getAttribute('aria-label') : null;
        const title=document.createElement('h2');
        title.textContent=photo?this.labels.photos:this.labels.reviews;
        const controls=document.createElement('div');
        controls.className='city-exhibit-pager';
        const count=this.count(s);
        if(photo && count>1) {
            const at=document.createElement('span');
            at.textContent=(s.current+1)+' / '+count;
            at.setAttribute('aria-live','polite');
            controls.append(button(photo?'←':'‹',()=>this.turn(s,-1)),at,button(photo?'→':'›',()=>this.turn(s,1)));
            controls.firstElementChild?.setAttribute('aria-label',this.labels.previous);
            controls.lastElementChild?.setAttribute('aria-label',this.labels.next);
        }
        const body=document.createElement('section');
        body.className=photo?'city-photo-stage':'city-review-stream';
        const previousStream=view.body.querySelector<HTMLElement>('.city-review-stream');
        view.body.replaceChildren(title,body,controls);
        if(!photo) controls.remove();
        if (pressed) Array.from(controls.querySelectorAll('button')).find(b=>b.getAttribute('aria-label')===pressed)?.focus({preventScroll:true});
        if(photo) {
            const page=s.current, shot=this.photos[page];
            if (previous && shot) {
                previous.getAnimations().forEach(animation=>animation.cancel());
                body.append(previous);
            } else body.textContent=shot?this.labels.loading:this.labels.unavailable;
            void this.getImage(shot).then(img=>{
                if(!this.active||!body.isConnected||!shot) return;
                if(!img) {body.textContent=this.labels.missing;return;}
                const media=this.photoMedia(img);
                media.className='city-exhibit-enlarged city-photo-current';
                this.paintAdjacentPhotos(view.element,page,media);
                if (!previous || !direction || matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    body.replaceChildren(media);
                    return;
                }
                previous.classList.remove('city-photo-current');
                previous.setAttribute('aria-hidden','true');
                body.append(media);
                const sign=Math.sign(direction);
                const duration=380, easing='cubic-bezier(.27,.65,.26,1)';
                const slide=(el:HTMLElement, from:number, to:number)=>el.animate([
                    {transform:'translateX('+from+'%)'},{transform:'translateX('+to+'%)'},
                ],{duration,easing});
                void slide(previous,0,-sign*105).finished.then(()=>previous.remove(),()=>previous.remove());
                slide(media,sign*105,0);
            });
        } else {
            body.tabIndex=0;
            body.setAttribute('aria-label',this.labels.reviews);
            if (this.reviews.length) {
                const list=document.createElement('ul');
                list.className='city-review-list';
                this.reviews.forEach(review=>{
                    const message=document.createElement('li');
                    message.className='city-review-bubble';
                    const author=document.createElement('strong');
                    author.textContent=review.name;
                    const paragraph=document.createElement('p');
                    paragraph.className='city-exhibit-review';
                    paragraph.textContent=review.body;
                    message.append(author,paragraph);
                    list.append(message);
                });
                body.append(list);
                const selected=list.children[s.current];
                if(previousStream) body.scrollTop=previousStream.scrollTop;
                else if(selected && s.current>0) body.scrollTop=selected.getBoundingClientRect().top-body.getBoundingClientRect().top;
            } else {
                const status=document.createElement('p');
                status.className='city-review-empty';
                status.setAttribute('role','status');
                status.textContent=this.reviewMessage();
                body.append(status);
            }
            const link=document.createElement('a');
            link.className='btn btn-outline-light';
            link.textContent=this.allowPost?this.labels.signIn:this.labels.add;
            link.href=this.writeUrl; link.target='_blank'; link.rel='noopener';
            const actions=document.createElement('div');
            actions.className='city-exhibit-pager';
            if(this.allowPost) actions.append(button(this.labels.add,()=>this.showForm(actions)));
            actions.append(link);
            view.body.append(actions);
        }
    }

    private showForm(parent: HTMLElement) {
        if(parent.nextElementSibling?.matches('form')) return;
        const form=document.createElement('form'), text=document.createElement('textarea');
        const status=document.createElement('p'), post=document.createElement('button');
        form.className='city-exhibit-form';
        text.setAttribute('aria-label',this.labels.comment);
        text.placeholder=this.labels.comment;
        text.required=true;text.minLength=2;text.maxLength=2000;
        text.rows=4;
        status.setAttribute('role','status');
        post.type='submit';post.className='btn btn-light';post.textContent=this.labels.send;
        form.append(text,post,status);parent.after(form);
        text.focus();
        form.addEventListener('submit',async e=>{
            e.preventDefault();
            const body=text.value.trim();
            if(body.length<2||this.pendingPost||!this.active) return;
            this.pendingPost=true;post.disabled=true;text.readOnly=true;
            status.textContent=this.labels.posting;
            try {
                await postOfficialComment(this.project,body);
                text.value='';
                await this.fetchReviews();
                const note=document.createElement('p');
                note.textContent=this.labels.sent;note.setAttribute('role','status');
                this.mediaDialog?.body.querySelector('.city-review-stream')?.append(note);
            } catch {status.textContent=this.labels.missing+' · '+this.labels.signIn;}
            finally {this.pendingPost=false;post.disabled=false;text.readOnly=false;}
        });
    }

    dispose() {
        this.active=false;
        this.abort.abort();
        this.infoSlide?.cancel();
        const hadDialog = !!(this.mediaDialog || this.infoDialog);
        this.mediaDialog?.element.close();
        this.infoDialog?.close();
        this.toolbar?.remove();
        this.focusBar?.remove();
        if (hadDialog) this.controller.setPhotoOverlay(false);
        this.restore.forEach(f=>f());
    }
}
