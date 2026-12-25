import * as T from 'three';
import type { CityCameraController } from './camera.mjs';

type Link = { type: string; href: string };
const buildingId = 'building.avenue.08';
const cardsPerPage = 4;
const cardTop = .14, cardBottom = .86;

type Tile = { left: number; right: number; index: number };
export function layoutCafeCards(count: number, page: number) {
    const pages = Math.ceil(count / cardsPerPage);
    const start = page * cardsPerPage;
    const visible = Math.max(0, Math.min(cardsPerPage, count - start));
    const area = pages > 1 ? .81 : .96;
    const step = visible ? Math.min(.25, area / visible) : 0;
    const cards: Tile[] = Array.from({length:visible},(_,i) => {
        const left = .5 - visible * step / 2 + i * step;
        return {left:left+.006, right:left+step-.006, index:start+i};
    });
    return {pages,cards};
}

export function cafeBoardAction(count: number, page: number, u: number, v: number):
    { card: number } | { turn: -1 | 1 } | undefined {
    if (v < cardTop || v > cardBottom) return;
    const {pages,cards} = layoutCafeCards(count,page);
    const tile = cards.find(({left,right}) => u >= left && u <= right);
    if (tile) return { card: tile.index };
    if (pages > 1 && u >= .02 && u <= .08) return { turn: -1 };
    if (pages > 1 && u >= .92 && u <= .98) return { turn: 1 };
}
const kinds: Readonly<Record<string, string>> = { TELEGRAM:'Telegram', GITHUB:'GitHub', YOUTUBE:'YouTube', VK:'VK' };

const base = 'https://maserplay.ru';
export function publicContactLinks(data: unknown): { type: string; href: string }[] {
    if (!Array.isArray(data)) return [];
    const items: { type: string; href: string }[] = [];
    const seen = new Set<string>();
    for (const row of data.slice(0,40)) {
        const { type, uri } = row ?? {};
        if (typeof type !== 'string' || !/^[A-Z][A-Z_]{1,39}$/.test(type) || typeof uri !== 'string' || uri.length > 512) continue;
        let href: string;
        if (type === 'MAIL') {
            const address = uri.replace(/^mailto:/i,'');
            if (!/^[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(address)) continue;
            href = 'mailto:' + address;
        } else {
            let url: URL;
            try { url = new URL(uri, base); } catch { continue; }
            if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
            if ((type === 'GITHUB' && url.hostname !== 'github.com') ||
                (type === 'TELEGRAM' && url.hostname !== 't.me') ||
                (type === 'DOCS' && url.origin !== base)) continue;
            href = url.href;
        }
        if (!seen.has(href)) items.push({type,href});
        seen.add(href);
    }
    return items;
}

export async function loadCafeLinks(request: typeof fetch = globalThis.fetch): Promise<Link[]> {
    try {
        const response = await request(base + '/api/links.json', {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(3000)});
        if (!response.ok) return [];
        const rows: unknown = await response.json();
        return publicContactLinks(rows);
    } catch { return []; }
}

let cafeLinksRequest: Promise<Link[]> | undefined;
export function prepareCafeLinks(): Promise<Link[]> {
    return cafeLinksRequest ??= loadCafeLinks().then(links => {
        if (!links.length) cafeLinksRequest = undefined;
        return links;
    });
}

export function addFinalContactLinks(room: T.Object3D, camera: T.PerspectiveCamera,
    controller: CityCameraController, links: readonly Link[], entrySignal?: AbortSignal): (() => void) | undefined {
    let name: string | undefined;
    let aspect = 8.4;
    room.traverse(node => {
        if (node.userData.web_role !== 'final-contact-links') return;
        const { surface_name, width_m, height_m } = node.userData;
        if (typeof surface_name === 'string') name = surface_name;
        if (Number.isFinite(width_m) && Number.isFinite(height_m) && width_m > 0 && height_m > 0)
            aspect = Math.min(16, Math.max(2, width_m / height_m));
    });
    const surface = name ? room.getObjectByName(name) : undefined;
    const canvas = document.querySelector<HTMLCanvasElement>('#canvas');
    const template = document.querySelector<HTMLElement>('#city-contact-labels');
    if (!(surface instanceof T.Mesh) || !canvas || !template) return;
    const label = template.dataset;
    const canvasText = document.createElement('canvas');
    canvasText.width = 2016;
    canvasText.height = Math.round(canvasText.width / aspect);
    const ctx = canvasText.getContext('2d');
    if (!ctx) return;
    const texture = new T.CanvasTexture(canvasText);
    texture.colorSpace = T.SRGBColorSpace;
    texture.flipY = false;
    const old = surface.material;
    surface.material = new T.MeshBasicMaterial({ map:texture, toneMapped:false });

    const list = document.createElement('button');
    list.type = 'button';
    list.className = 'btn btn-sm btn-dark city-contact-access city-control city-control--links';
    list.textContent = label.links ?? 'Links';
    list.hidden = true;
    document.body.append(list);
    const stop = new AbortController();
    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    let page = 0;
    let dialog: HTMLDialogElement | undefined;
    let down: { x:number; y:number } | undefined;

    function nameFor(type: string): string {
        if (type === 'MAIL') return label.email ?? 'Email';
        if (type === 'DOCS') return label.docs ?? 'API documentation';
        return kinds[type] ?? type;
    }
    function paint(): void {
        if (!ctx) return;
        const w = canvasText.width, h = canvasText.height;
        ctx.fillStyle = '#192c28'; ctx.fillRect(0,0,w,h);
        ctx.strokeStyle = '#cfb17d'; ctx.lineWidth = 2; ctx.strokeRect(10,10,w-20,h-20);
        ctx.fillStyle = '#ffeed5'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const {pages,cards} = layoutCafeCards(links.length,page);
        if (!cards.length) {
            ctx.font = '650 ' + Math.round(h*.23) + 'px system-ui'; ctx.fillText(label.unavailable ?? 'Links are unavailable',w/2,h/2,w*.9);
        } else {
            cards.forEach(({left,right,index}) => {
                const width = (right-left)*w, x = left*w;
                ctx.fillStyle = '#dec795';
                ctx.fillRect(x,h*cardTop,width,h*(cardBottom-cardTop));
                ctx.fillStyle = '#20302d'; ctx.font = '650 ' + Math.round(h*.23) + 'px system-ui';
                ctx.fillText(nameFor(links[index].type),x+width/2,h/2,width-28);
            });
            if (pages > 1) {
                ctx.fillStyle = '#ffeed5'; ctx.font = '650 ' + Math.round(h*.30) + 'px system-ui';
                ctx.fillText('‹', w*.05, h/2);
                ctx.fillText('›', w*.95, h/2);
            }
        }
        texture.needsUpdate = true;
    }
    function openLinks(): void {
        if (dialog || controller.interiorBuildingId !== buildingId) return;
        const modal = document.createElement('dialog');
        dialog = modal;
        modal.className = 'city-exhibit-dialog city-project-info-dialog';
        modal.setAttribute('aria-label',label.links ?? 'Links');
        const section = document.createElement('section');
        section.className = 'city-exhibit-dialog-body city-project-info-body';
        const title = document.createElement('h2');
        title.textContent = label.links ?? 'Links';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'btn btn-sm btn-dark city-exhibit-close';
        close.textContent = label.close ?? 'Close';
        close.addEventListener('click', () => modal.close());
        section.append(title, close);
        if (!links.length) {
            const text = document.createElement('p');
            text.textContent = label.unavailable ?? 'Links are unavailable';
            section.append(text);
        } else {
            const row = document.createElement('nav');
            row.className = 'city-project-info-links';
            const anchorFor = ({type,href}: Link) => {
                const anchor = document.createElement('a');
                anchor.className = 'btn btn-light';
                anchor.textContent = nameFor(type);
                anchor.href = href;
                if (!href.startsWith('mailto:')) anchor.target = '_blank';
                anchor.rel = 'noopener noreferrer';
                return anchor;
            };
            const pages = Math.ceil(links.length / cardsPerPage);
            const pageNumber = document.createElement('span');
            pageNumber.setAttribute('aria-live','polite');
            const drawPage = () => {
                row.replaceChildren(...links.slice(page * cardsPerPage, (page + 1) * cardsPerPage).map(anchorFor));
                pageNumber.textContent = (page + 1) + ' / ' + pages;
                paint();
            };
            drawPage();
            if (pages > 1) {
                const pager = document.createElement('nav');
                pager.className = 'city-billboard-pager';
                for (const [step, text] of [[-1,'‹'],[1,'›']] as const) {
                    const arrow = document.createElement('button');
                    arrow.type = 'button';
                    arrow.className = 'btn btn-dark';
                    arrow.textContent = text;
                    arrow.setAttribute('aria-label',step === -1 ? label.previous ?? 'Previous' : label.next ?? 'Next');
                    arrow.addEventListener('click', () => { page = (page + step + pages) % pages; drawPage(); });
                    if (step === 1) pager.append(pageNumber);
                    pager.append(arrow);
                }
                section.append(pager);
            }
            section.append(row);
        }
        modal.append(section);
        modal.addEventListener('close', () => {
            controller.setPhotoOverlay(false);
            modal.remove();
            if (dialog === modal) dialog = undefined;
            if (document.activeElement === document.body) list.focus({preventScroll:true});
        }, {once:true});
        document.body.append(modal);
        modal.showModal();
        controller.setPhotoOverlay(true);
        close.focus({preventScroll:true});
    }
    list.addEventListener('click',openLinks,{signal:stop.signal});
    canvas.addEventListener('pointerdown', event => { down = {x:event.clientX,y:event.clientY}; }, {signal:stop.signal});
    function hitAction(event: MouseEvent) {
        if (!canvas || !surface || controller.interiorBuildingId !== buildingId || controller.walkingInside || dialog) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointer.set((event.clientX - rect.x)/rect.width*2-1, 1-(event.clientY-rect.y)/rect.height*2);
        raycaster.setFromCamera(pointer,camera);
        const uv = raycaster.intersectObject(surface)[0]?.uv;
        if (uv) return cafeBoardAction(links.length,page,uv.x,uv.y);
    }
    canvas.addEventListener('mousemove', event => {
        if (!event.buttons && controller.interiorBuildingId === buildingId && !controller.walkingInside)
            canvas.style.cursor = hitAction(event) ? 'pointer' : 'grab';
    }, {signal:stop.signal});
    canvas.addEventListener('click', event => {
        const pressed = down;
        down = undefined;
        if (!pressed || Math.hypot(event.clientX-pressed.x,event.clientY-pressed.y) > 6) return;
        const action = hitAction(event);
        if (!action) return;
        if ('turn' in action) {
            const pages = Math.ceil(links.length / cardsPerPage);
            page = (page + action.turn + pages) % pages;
            paint();
            return;
        }
        const {href} = links[action.card];
        if (href.startsWith('mailto:')) {
            const anchor = document.createElement('a');
            anchor.href = href;
            anchor.hidden = true;
            document.body.append(anchor);
            anchor.click();
            anchor.remove();
        } else window.open(href, '_blank', 'noopener,noreferrer');
    }, {signal:stop.signal});
    paint();
    // The board texture is complete before the first frame of the room handoff.
    const offReady = controller.onRoomReady(buildingId, () => { list.hidden = false; }, entrySignal);
    return () => {
        offReady();
        stop.abort();
        if (dialog) {dialog.remove(); dialog = undefined; controller.setPhotoOverlay(false);}
        list.remove();
        if (surface.material instanceof T.Material) surface.material.dispose();
        texture.dispose();
        surface.material = old;
    };
}
