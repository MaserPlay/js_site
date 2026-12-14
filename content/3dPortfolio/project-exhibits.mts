// Wall-mounted project media, developed with ChatGPT assistance.
import * as T from 'three';
import type { CityCameraController } from './camera.mjs';
import { exhibitBody, exhibitTexturePixels, openExhibitFrame, type ExhibitDimensions } from './project-panel-surfaces.mjs';
import { projectExhibitPath, projectExhibitMaxFov } from './project-exhibit-paths.mjs';
import { cityProjectInfo, fallbackProjectInfoLabels, localizedProjectInfoLabels, paintProjectInfo, type CityProjectInfo } from './project-info.mjs';

const apiOrigin = 'https://maserplay.ru';
const readAPI = '/api/city/reviews/';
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
export function photoMode(): PhotoMode {
    return preferredPhotoMode(document.querySelector<HTMLSelectElement>('#city-photo-view')?.value ?? null,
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
    if (count < 2 || uv.y < .82) return 0;
    return uv.x < .28 ? -1 : uv.x > .72 ? 1 : 0;
}

type Rail = 'photo' | 'review';
const modulo = (index: number, count: number) => count ? (index % count + count) % count : 0;
const size = (image: CanvasImageSource) => {
    const i = image as HTMLImageElement;
    return { w: i.naturalWidth || i.width, h: i.naturalHeight || i.height };
};

let catalogRequest: Promise<unknown> | undefined;
function loadCatalog() {
    return catalogRequest ??= fetch(apiOrigin + '/api/projects.json', {
        signal: AbortSignal.timeout(6000),
        credentials: 'omit',
    }).then(response => {
        if (!response.ok) throw Error('Project catalog unavailable');
        return response.json();
    }).catch(() => { catalogRequest = undefined; return []; });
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
    private readonly cached = new Map<string, Promise<HTMLImageElement | undefined>>();
    private readonly embeddedByPage = new Map<number, Shot>();
    private embedded: Shot[] = [];
    private photos: Shot[] = [];
    private reviews: Review[] = [];
    private reviewStatus: 'loading' | 'ready' | 'error' = 'loading';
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
    private archiveScreen?: Screen;
    private infoDialog?: HTMLDialogElement;
    private infoLabels = fallbackProjectInfoLabels(document.getElementById("city-project-info")?.dataset);

    constructor(private project: string, private room: T.Object3D, private building: T.Object3D,
        private viewerCamera: T.Camera, private controller: CityCameraController, private id: string) {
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
        this.setPhotos(this.embedded);
        for (const screen of this.screens) {
            if (screen.kind === 'reviews') this.paintScreen(screen);
        }
        // No network requests from outside, or from the loading/entry camera flight.
        this.restore.push(controller.onRoomReady(id, () => {
            this.installInputs();
            void loadCatalog().then(raw => {
                if (!this.active) return;
                const current = cityPhotoUrls(raw, project);
                if (current.length) this.setPhotos(current.map(url => ({url})));
                const locale = typeof getLocale === "function" ? getLocale() : document.documentElement.lang;
                const info = cityProjectInfo(raw, project, locale);
                if (!info) return;
                this.projectInfo = info;
                this.archiveScreen = this.aboutFrame(1);
                if (this.archiveScreen) this.paintScreen(this.archiveScreen);
                this.syncAboutControl();
                void localizedProjectInfoLabels(this.infoLabels).then(labels => {
                    if (!this.active) return;
                    this.infoLabels = labels;
                    this.syncAboutControl();
                    if (this.archiveScreen) this.paintScreen(this.archiveScreen);
                    if (this.infoScreen && this.infoScreen !== this.archiveScreen) this.paintScreen(this.infoScreen);
                    if (this.infoScreen) this.refreshFocusBar();
                });
            });
            void this.fetchReviews();
        }));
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
            if (first) bar.append(button(label, () => this.open(first)));
        }
        document.body.append(bar);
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
        const control = button(this.infoLabels.about, () => this.openAbout(), "btn btn-outline-light city-exhibit-about");
        this.toolbar.append(control);
    }

    private openAbout(): void {
        if (!this.projectInfo || this.focused || this.controller.walkingInside ||
            this.controller.interiorBuildingId !== this.id) return;
        const screen = this.aboutFrame(this.floor);
        if (screen && photoMode() === "scene") {
            this.infoScreen = screen;
            if (this.focusFrame(screen)) return;
            this.infoScreen = undefined;
        }
        this.openAboutDialog();
    }

    private openAboutDialog(): void {
        const info = this.projectInfo;
        if (!info || this.infoDialog || this.mediaDialog || this.controller.walkingInside ||
            this.controller.interiorBuildingId !== this.id) return;
        const dialog = document.createElement("dialog");
        dialog.className = "city-exhibit-dialog city-project-info-dialog";
        dialog.setAttribute("aria-label", this.infoLabels.about);
        const body = document.createElement("article");
        body.className = "city-exhibit-dialog-body city-project-info-body";
        const header = document.createElement("header");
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
            p.className = "city-exhibit-review";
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
        const close = button(this.labels.close, () => dialog.close());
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
                this.controller.closeExhibitFocus();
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
        const url = shot.url;
        let promise = this.cached.get(url);
        if (!promise) {
            promise = new Promise(resolve => {
                const image = new Image();
                image.crossOrigin = 'anonymous';
                image.decoding = 'async';
                const done = (ok: boolean) => { clearTimeout(timeout); resolve(ok ? image : undefined); };
                const timeout = window.setTimeout(() => done(false), 7000);
                image.onload = () => done(true);
                image.onerror = () => done(false);
                image.src = url;
            });
            this.cached.set(url,promise);
            if (this.cached.size > 12) this.cached.delete(this.cached.keys().next().value!);
        }
        return promise.then(image => image ?? shot.image);
    }
    private async fetchReviews() {
        try {
            const response = await fetch(readAPI + encodeURIComponent(this.project), {
                signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(6500)]), credentials:'same-origin'});
            if (!response.ok) throw Error('Reviews unavailable');
            this.acceptReviews(await response.json());
        } catch {
            if (this.active) { this.reviewStatus = 'error'; this.paintReviews(); }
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
        if (this.mediaDialog?.screen === s) this.refreshMedia();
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
            const archive = screen === this.archiveScreen && this.projectInfo?.archived;
            const banner = archive ? Math.round(h*.13) : 0;
            c.fillStyle='#19202c'; c.fillRect(0,0,w,h);
            if (image) {
                const {w:iw,h:ih}=size(image);
                const r=fittedImage(iw,ih,w,body-banner);
                c.drawImage(image,r.x,r.y+banner,r.w,r.h);
            }
            if (archive) {
                c.fillStyle = '#533922'; c.fillRect(0,0,w,banner);
                c.fillStyle = '#fff2cd'; c.textAlign = 'center'; c.textBaseline = 'middle';
                c.font = '600 '+Math.floor(Math.min(h*.074,w*.12))+'px system-ui';
                c.fillText(this.infoLabels.archive,w/2,banner/2,w*.9);
            }
            const comment = this.reviews[screen.current];
            const currentCount = this.count(screen);
            c.textAlign = 'center'; c.textBaseline='middle';
            c.fillStyle='#ffe1a1';
            if (kind === 'reviews') {
                c.fillStyle='#392b32'; c.fillRect(0,0,w,head);
                c.fillStyle='#ffe1a1';
                c.font='bold '+Math.floor(Math.min(h*.088,w*.12))+'px system-ui';
                c.fillText(this.labels.reviews,w/2,head/2,w*.88);
                c.fillStyle='#f9f4e7';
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
            c.fillStyle='#352a31'; c.fillRect(0,body,w,h-body);
            c.fillStyle='#ffe1a1'; c.font='bold '+Math.floor(Math.min(h*.077,w*.064))+'px system-ui'; c.textAlign='center';
            const narrow=w/h<.85;
            const pager=currentCount>1?(screen.current+1)+' / '+currentCount:'';
            const middle=kind==='photos' ? this.labels.enlarge : comment ? this.labels.read : this.labels.add;
            const caption=narrow?(pager||(kind==='photos'?'+':this.labels.read)):(middle+(pager?' · '+pager:''));
            // Avoid fillText(maxWidth) on the footer: Canvas would squeeze text horizontally.
            const measured=c.measureText(caption).width;
            if(measured>w*.57) c.font='bold '+Math.floor(Math.min(h*.077,w*.064)*w*.57/measured)+'px system-ui';
            c.fillText(caption,w/2,(body+h)/2);
            if(currentCount>1) {
                c.font='bold '+Math.floor(Math.min(h*.12,w*.13))+'px system-ui';
                c.fillText('‹',w*.13,(body+h)/2); c.fillText('›',w*.87,(body+h)/2);
            }
            screen.material.map=texture;
            texture.needsUpdate=true;
        };
        if (kind === 'reviews') {render();return;}
        const shot = this.photos[screen.current];
        render(shot?.image);
        if (shot?.url) void this.getImage(shot).then(render);
    }

    private open(s: Screen) {
        if (this.controller.walkingInside || this.controller.interiorBuildingId !== this.id) return;
        if (photoMode()==='scene' && (s.kind==='reviews'||this.count(s)) && this.focusFrame(s)) return;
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
        const scale = mesh.getWorldScale(new T.Vector3());
        const extents = bounds.getSize(new T.Vector3()).multiply(scale);
        const width = Math.hypot(extents.x,extents.z);
        const height = extents.y;
        if (width < .01 || height < .01) return false;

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
        const usePath=points && points.length>=2 && points[0].distanceToSquared(eye.position)<.06;
        let position:T.Vector3;
        let fov:number;
        let lookAt=center;
        if(usePath && authored) {
            position=points.at(-1)!;
            lookAt=this.building.localToWorld(new T.Vector3().fromArray(authored.lookAt));
            const angle=Math.max(height/1.36,width/(1.42*Math.max(.25,eye.aspect)));
            fov=T.MathUtils.radToDeg(2*Math.atan(angle/position.distanceTo(lookAt)));
            if(fov>projectExhibitMaxFov) return false;
            fov=Math.max(20,fov);
        } else {
            const frame=exhibitView(distance,width,height,eye.aspect,eye.fov,obstacleDistance);
            position=eye.position.clone().addScaledVector(axis,frame.travel);
            fov=frame.fov;
        }
        if (!this.controller.focusExhibit(position,lookAt,fov,()=>{
            this.focused=undefined;
            this.infoScreen=undefined;
            this.releaseSharp(screen);
            this.paintScreen(screen);
            this.focusBar?.remove();
            this.focusBar=undefined;
            if(this.toolbar) this.toolbar.hidden=false;
        },usePath?points.slice(1,-1):undefined)) return false;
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
            document.body.append(this.focusBar);
        }
        const back=button(this.labels.close,()=>this.controller.closeExhibitFocus());
        if (screen === this.infoScreen) {
            this.focusBar.setAttribute('aria-label', this.infoLabels.about);
            this.focusBar.replaceChildren(back,button(this.infoLabels.full,()=>this.openAboutDialog()));
            return;
        }
        const full=button(screen.kind==='photos'?this.labels.enlarge:this.labels.read,()=>this.openDialog(screen));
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
            (s.kind==='reviews'?' city-review-fullscreen':'');
        dialog.setAttribute('aria-label', s.kind === 'photos' ? this.labels.photos : this.labels.reviews);
        const close = button(this.labels.close, () => dialog.close());
        close.classList.add('city-exhibit-close');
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
            if (event.key==='ArrowLeft'||event.key==='ArrowRight') this.turn(s,event.key==='ArrowLeft'?-1:1);
        });
        dialog.showModal();
        this.controller.setPhotoOverlay(true);
        this.refreshMedia();
    }
    private refreshMedia() {
        const view=this.mediaDialog, s=view?.screen;
        if(!view||!s) return;
        const photo=s.kind==='photos';
        const title=document.createElement('h2');
        title.textContent=photo?this.labels.photos:this.labels.reviews;
        const controls=document.createElement('div');
        controls.className='city-exhibit-pager';
        const count=this.count(s);
        if(count>1) {
            const at=document.createElement('span');
            at.textContent=(s.current+1)+' / '+count;
            controls.append(button('‹',()=>this.turn(s,-1)),at,button('›',()=>this.turn(s,1)));
            controls.firstElementChild?.setAttribute('aria-label',this.labels.previous);
            controls.lastElementChild?.setAttribute('aria-label',this.labels.next);
        }
        const body=document.createElement('section');
        view.body.replaceChildren(title,body,controls);
        if(photo) {
            const shot=this.photos[s.current];
            body.textContent=shot?this.labels.loading:this.labels.unavailable;
            void this.getImage(shot).then(img=>{
                if(!this.active||!body.isConnected||!shot) return;
                if(!img) {body.textContent=this.labels.missing;return;}
                const media=document.createElement(img instanceof HTMLImageElement?'img':'canvas');
                media.className='city-exhibit-enlarged';
                if(media instanceof HTMLImageElement && img instanceof HTMLImageElement) {
                    media.crossOrigin='anonymous'; media.src=img.src; media.alt=this.labels.photos;
                } else if(media instanceof HTMLCanvasElement) {
                    const {w,h}=size(img); media.width=w;media.height=h;
                    media.getContext('2d')?.drawImage(img,0,0);
                    media.setAttribute('aria-label',this.labels.photos);
                }
                body.replaceChildren(media);
            });
        } else {
            const review=this.reviews[s.current];
            if (review) {
                const author=document.createElement('strong');
                author.textContent=review.name;
                const paragraph=document.createElement('p');
                paragraph.className='city-exhibit-review';
                paragraph.textContent=review.body;
                body.append(author,paragraph);
            } else body.textContent=this.reviewMessage();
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
                this.mediaDialog?.body.append(note);
            } catch {status.textContent=this.labels.missing+' · '+this.labels.signIn;}
            finally {this.pendingPost=false;post.disabled=false;text.readOnly=false;}
        });
    }

    dispose() {
        this.active=false;
        this.abort.abort();
        this.mediaDialog?.element.close();
        this.infoDialog?.close();
        this.toolbar?.remove();
        this.focusBar?.remove();
        this.controller.setPhotoOverlay(false);
        this.cached.clear();
        this.restore.forEach(f=>f());
    }
}
