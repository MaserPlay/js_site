import * as T from 'three';
import { catalogDescription } from './project-info.mjs';
import type { CityCameraController } from './camera.mjs';
import { CityBillboardReader, type BannerCard } from './city-billboard-view.mjs';

// Surveyed on the Stage 1 export: the posts are in the setback, not the walking or driving lanes.
export const billboardSites = [
    { id: 'arrival-west', at: [-9, .18, -8] as const, yaw: .58 },
    { id: 'avenue-east', at: [9.5, .18, -62] as const, yaw: -.75 },
    { id: 'arrival-east', at: [9, .18, -8] as const, yaw: -.58 },
    { id: 'avenue-west', at: [-9.5, .18, -62] as const, yaw: .75 },
] as const;
const origin = 'https://maserplay.ru';
const framePadding = .16;
const canvasWidth = 672, canvasHeight = 402;
const billboardWidth = 6.8; // Largest round size with room at all four surveyed setbacks.
export const billboardPanel = { width: billboardWidth, height: billboardWidth * canvasHeight / canvasWidth, bottom: 1.58 } as const;
const { width: faceWidth, height: faceHeight, bottom } = billboardPanel;
const centreY = bottom + faceHeight / 2;
export const billboardFrameWidth = faceWidth + framePadding;
const pitchMs = 18000;
const artDistanceSquared = 34 * 34;

type BoardFeed = BannerCard & { order: number; accent: string };

export function distributeBillboards<T>(cards: readonly T[], maxBoards = billboardSites.length): T[][] {
    const boards = Array.from({length: Math.min(cards.length, maxBoards)}, () => [] as T[]);
    if (boards.length) cards.forEach((card, index) => boards[index % boards.length].push(card));
    return boards;
}

function trustedURL(raw: unknown, image = false): string | undefined {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 2000) return;
    try {
        const url = new URL(raw, origin);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return;
        if (image) {
            const filename = /^\/upload\/([a-z0-9][a-z0-9_-]{0,80}\.(webp|png|jpe?g|avif))$/i.exec(url.pathname)?.[1];
            if (url.origin === origin || url.hostname === 'maserplay.ru') {
                if (filename) return origin + '/upload/' + encodeURIComponent(filename);
            }
            return;
        }
        if (url.hostname === 'maserplay.ru') url.protocol = 'https:';
        if (url.protocol === 'https:') return url.href;
    } catch { /* malformed URL: leave a readable, static card */ }
}

export function cityBannerFeed(payload: unknown): BoardFeed[] {
    if (!Array.isArray(payload)) return [];
    return payload.slice(0, 40).flatMap((row, i) => {
        if (!row || typeof row !== 'object') return [];
        const title = catalogDescription(row.title).replace(/\s+/g,' ').slice(0,145);
        if (!title) return [];
        return [{
            order: Number.isSafeInteger(row.order) ? row.order : i,
            title,
            description: catalogDescription(row.description).replace(/\s+/g,' ').slice(0,500),
            button: catalogDescription(row.button).replace(/\s+/g,' ').slice(0,75),
            link: trustedURL(row.linkUrl),
            image: trustedURL(row.image, true),
            background: trustedURL(row.backgroundImage, true),
            accent: row.type === 'YouTube' ? '#ffa58f' : '#a6cfc4',
        }];
    }).sort((a,b) => a.order - b.order);
}

export async function loadCityBanners(locale: string, request: typeof fetch = globalThis.fetch): Promise<BoardFeed[]> {
    const language = /^en(?:-[a-zA-Z0-9]+)*$/i.test(locale) ? 'en' : 'ru';
    try {
        const response = await request(origin + '/api/banners', {
            headers: { 'Accept-Language': language }, credentials: 'omit', redirect: 'error',
            signal: AbortSignal.timeout(7000),
        });
        return response.ok ? cityBannerFeed(await response.json()) : [];
    } catch { return []; }
}

function photo(url: string): Promise<HTMLImageElement | undefined> {
    return new Promise(resolve => {
        const image = new Image();
        const finish = (result?: HTMLImageElement) => {
            clearTimeout(timer);
            image.onload = image.onerror = null;
            if(!result)image.removeAttribute('src');
            resolve(result);
        };
        const timer = setTimeout(() => finish(), 6000);
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.onload = () => finish(image);
        image.onerror = () => finish();
        image.src = url;
    });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
    const words = text.split(' ').filter(Boolean);
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
        const joined = line ? line + ' ' + word : word;
        if (line && ctx.measureText(joined).width > width) {
            if (lines.length === max - 1) {
                while (line.length && ctx.measureText(line + '…').width > width) line = line.slice(0,-1).trimEnd();
                lines.push(line + '…');
                return lines;
            }
            lines.push(line);
            line = word;
        } else line = joined;
    }
    if (line) lines.push(line);
    return lines;
}

export function billboardCopyLayout(ctx: CanvasRenderingContext2D, card: BannerCard, hasArt: boolean) {
    const titleWidth = hasArt ? 445 : canvasWidth-72;
    ctx.font = '700 41px system-ui';
    const title = wrap(ctx,card.title,titleWidth,2);
    const bodyWidth = hasArt ? 450 : canvasWidth-72;
    const start = 137 + (title.length-1)*47, step = 27;
    const hasAction = Boolean(card.link && card.button);
    const actionTop = canvasHeight - 60;
    const lastBaseline = hasAction ? actionTop - 20 : canvasHeight - 34;
    ctx.font = '500 22px system-ui';
    const body = wrap(ctx,card.description,bodyWidth,Math.max(1,Math.floor((lastBaseline-start)/step)+1));
    return {title,titleWidth,body,bodyWidth,start,step,actionTop,hasAction};
}

function overlay(ctx: CanvasRenderingContext2D, image: HTMLImageElement,
    x: number, y: number, width: number, height: number, cover: boolean): void {
    const scale = (cover ? Math.max : Math.min)(width/image.naturalWidth, height/image.naturalHeight);
    const w = image.naturalWidth*scale, h = image.naturalHeight*scale;
    ctx.drawImage(image, x+(width-w)/2, y+(height-h)/2, w, h);
}

type Board = { turn(): void; visit(eye: T.Vector3): void; interaction: MouseInteractible };
function makeBoard(site: typeof billboardSites[number], group: T.Group, cards: readonly BoardFeed[],
    picture: (url: string) => Promise<HTMLImageElement | undefined>, reader: CityBillboardReader): Board | undefined {
    const frame = new T.Group();
    frame.name = 'City billboard · '+site.id;
    frame.position.fromArray(site.at);
    frame.rotation.y = site.yaw;

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth; canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;

    const metal = new T.MeshStandardMaterial({ color:0x303a44, roughness:.74, metalness:.26 });
    const backing = new T.Mesh(new T.BoxGeometry(billboardFrameWidth, faceHeight + framePadding, .135),metal);
    backing.position.y = centreY;
    frame.add(backing);
    const pole = new T.BoxGeometry(.115, bottom, .145);
    for (const x of [-.35 * faceWidth, .35 * faceWidth]) {
        const foot = new T.Mesh(pole,metal);
        foot.position.set(x,bottom/2,0);
        frame.add(foot);
    }
    const panel = new T.PlaneGeometry(faceWidth,faceHeight);
    const ink = new T.MeshBasicMaterial({ map:texture, toneMapped:false });
    const front = new T.Mesh(panel,ink), back = new T.Mesh(panel,ink);
    front.position.set(0,centreY,.069);
    back.position.set(0,centreY,-.069);
    back.rotation.y = Math.PI;
    frame.add(front,back);
    group.add(frame);

    let page = 0;
    let version = 0;
    const raycaster = new T.Raycaster();
    let artworkArmed = false;
    let requestArtwork: (() => void) | undefined;
    const worldCenter = new T.Vector3();
    function pickFace(ray: T.Ray): T.Intersection | undefined {
        if (reader.opened || !group.visible) return;
        for (let parent = group.parent; parent; parent = parent.parent) if (!parent.visible) return;
        raycaster.ray.copy(ray);
        return raycaster.intersectObjects([front,back],false)[0];
    }
    function visit(eye: T.Vector3): void {
        if (artworkArmed) return;
        backing.getWorldPosition(worldCenter);
        if (worldCenter.distanceToSquared(eye) > artDistanceSquared) return;
        artworkArmed = true;
        requestArtwork?.();
    }
    function set(card: BoardFeed): void {
        frame.userData.cityBannerTitle = card.title;
        frame.userData.cityBannerLink = card.link;
        const request = ++version;
        let art: HTMLImageElement | undefined, bg: HTMLImageElement | undefined;
        function paint(): void {
            if (request !== version || !ctx) return;
            const w = canvas.width, h = canvas.height;
            ctx.fillStyle = '#132431'; ctx.fillRect(0,0,w,h);
            if (bg) overlay(ctx,bg,0,0,w,h,true);
            const shade = ctx.createLinearGradient(0,0,w,0);
            shade.addColorStop(0,'rgba(9,18,28,.98)');
            shade.addColorStop(.64,'rgba(9,18,28,.90)');
            shade.addColorStop(1,'rgba(9,18,28,.42)');
            ctx.fillStyle = shade; ctx.fillRect(0,0,w,h);
            ctx.fillStyle = card.accent; ctx.fillRect(36,37,44,4);
            ctx.textBaseline = 'middle';
            const layout = billboardCopyLayout(ctx,card,!!art);
            ctx.fillStyle = '#fff6e8'; ctx.font = '700 41px system-ui';
            layout.title.forEach((line,i) => ctx.fillText(line,36,82+i*47,layout.titleWidth));
            ctx.fillStyle = '#eef1f4'; ctx.font = '500 22px system-ui';
            layout.body.forEach((line,i) => ctx.fillText(line,36,layout.start+i*layout.step,layout.bodyWidth));
            if (art) overlay(ctx,art,498,96,137,156,false);
            if (layout.hasAction) {
                ctx.font = '650 22px system-ui';
                const pill = Math.min(570,ctx.measureText(card.button).width+61);
                ctx.fillStyle = card.accent;
                ctx.beginPath(); ctx.roundRect(36,layout.actionTop,pill,32,8); ctx.fill();
                ctx.fillStyle = '#17222b'; ctx.fillText(card.button+'   ›',50,layout.actionTop+17,pill-27);
            }
            frame.userData.cityBannerArtwork = { image: !!art, background: !!bg };
            texture.needsUpdate = true;
        }
        paint();
        requestArtwork = () => {
            requestArtwork = undefined;
            if (card.image) void picture(card.image).then(img => { art=img; paint(); });
            if (card.background) void picture(card.background).then(img => { bg=img; paint(); });
        };
        if (artworkArmed) requestArtwork();
    }
    const select = (index: number) => {
        if (index === page && version) return;
        page = index;
        set(cards[page]);
    };
    select(0);
    frame.userData.cityBannerPages = cards.length;
    const interaction = {
        streetSign: true,
        isHovered: (ray:T.Ray) => pickFace(ray) !== undefined,
        pickDistance: (ray: T.Ray) => pickFace(ray)?.distance,
        onClicked(ray:T.Ray) {
            const hit = pickFace(ray);
            if (!hit) return false;
            const face = hit.object;
            return reader.open(cards, page, select, {
                center: face.getWorldPosition(new T.Vector3()),
                normal: face.getWorldDirection(new T.Vector3()),
                width: faceWidth, height: faceHeight,
            });
        },
    };
    return {turn: () => select((page + 1) % cards.length), visit, interaction};
}

export async function installCityBillboards(city: T.Object3D,
    addInteractible: (item: MouseInteractible) => void,
    track: (root: T.Object3D) => void,
    bindFrame: (update: (eye: T.Vector3) => void) => void, camera: T.PerspectiveCamera,
    controller: CityCameraController,background:<V>(job:()=>Promise<V>)=>Promise<V>=job=>job()): Promise<void> {
    const locale = typeof getLocale === 'function' ? getLocale() : document.documentElement.lang;
    const cards = await background(()=>loadCityBanners(locale));
    if (!cards.length) return;

    const group = new T.Group();
    group.name = 'City billboards';
    const pictures = new Map<string,Promise<HTMLImageElement | undefined>>();
    const picture = (url: string) => {
        let pending = pictures.get(url);
        if (!pending) {
            pending = background(()=>photo(url));
            if (pictures.size >= 12) pictures.delete(pictures.keys().next().value!);
            pictures.set(url,pending);
        }
        return pending;
    };
    const reader = new CityBillboardReader(camera, controller);
    const boards = distributeBillboards(cards).flatMap((deck,index) => {
        const board = makeBoard(billboardSites[index], group, deck, picture, reader);
        if (board) addInteractible(board.interaction);
        return board ? [board] : [];
    });
    if (!boards.length) return;
    city.add(group);
    track(group);
    // The canvas cannot receive individual keyboard focus; use the same reader through buttons.
    const links = document.createElement('nav');
    links.className = 'city-billboard-links';
    links.setAttribute('aria-label', reader.labels.banners ?? 'Banners');
    cards.forEach((card,index) => {
        const action = document.createElement('button');
        action.type = 'button';
        action.textContent = card.title;
        action.className = 'btn btn-sm btn-dark d-block';
        action.addEventListener('click', () => reader.open(cards, index, () => {}, undefined, action));
        links.append(action);
    });
    document.body.append(links);

    let next = performance.now() + pitchMs;
    bindFrame(eye => {
        if (document.hidden) return;
        for (const board of boards) board.visit(eye);
        if (reader.opened || cards.length <= boards.length || performance.now() < next) return;
        next = performance.now() + pitchMs;
        for (const board of boards) board.turn();
    });
}
