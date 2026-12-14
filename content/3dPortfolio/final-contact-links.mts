import * as T from 'three';
import type { CityCameraController } from './camera.mjs';

type Link = { type: string; href: string };
const buildingId = 'building.avenue.08';
const kinds: Readonly<Record<string, string>> = { TELEGRAM:'Telegram', GITHUB:'GitHub', YOUTUBE:'YouTube', VK:'VK' };

export function addFinalContactLinks(room: T.Object3D, camera: T.PerspectiveCamera,
    controller: CityCameraController): (() => void) | undefined {
    let name: string | undefined;
    room.traverse(node => {
        if (node.userData.web_role === 'final-contact-links') name = node.userData.surface_name;
    });
    const surface = name ? room.getObjectByName(name) : undefined;
    const canvas = document.querySelector<HTMLCanvasElement>('#canvas');
    const template = document.querySelector<HTMLElement>('#city-contact-labels');
    if (!(surface instanceof T.Mesh) || !canvas || !template) return;
    const label = template.dataset;
    const canvasText = document.createElement('canvas');
    canvasText.width = 2016; canvasText.height = 240;
    const ctx = canvasText.getContext('2d');
    if (!ctx) return;
    const texture = new T.CanvasTexture(canvasText);
    texture.colorSpace = T.SRGBColorSpace;
    texture.flipY = false;
    const old = surface.material;
    surface.material = new T.MeshBasicMaterial({ map:texture, toneMapped:false });

    const list = document.createElement('button');
    list.type = 'button';
    list.className = 'btn btn-sm btn-dark city-contact-access';
    list.textContent = label.links ?? 'Links';
    list.hidden = true;
    document.body.append(list);
    const stop = new AbortController();
    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    let links: Link[] = [], page = 0;
    const featuredLinks = () => links.filter(link => link.type !== 'DOCS');
    let dialog: HTMLDialogElement | undefined;
    let down: { x:number; y:number } | undefined;

    function nameFor(type: string): string {
        if (type === 'MAIL') return label.email ?? 'Email';
        if (type === 'DOCS') return label.docs ?? 'API documentation';
        return kinds[type] ?? type;
    }
    function paint(status: string): void {
        if (!ctx) return;
        const w = canvasText.width, h = canvasText.height;
        ctx.fillStyle = '#192c28'; ctx.fillRect(0,0,w,h);
        ctx.strokeStyle = '#cfb17d'; ctx.lineWidth = 2; ctx.strokeRect(10,10,w-20,h-20);
        ctx.fillStyle = '#ffeed5'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const contacts = featuredLinks();
        const active = (contacts.length ? contacts : links).slice(page * 3, page * 3 + 3);
        if (!active.length) {
            ctx.font = '650 54px system-ui'; ctx.fillText(status || label.links || 'Links',w/2,h/2,w*.9);
        } else {
            const step = Math.min(570, (w - 120) / active.length);
            active.forEach((link,i) => {
                const x = w/2 + (i-(active.length-1)/2)*step;
                ctx.fillStyle = '#dec795'; ctx.fillRect(x-step/2+12,32,step-24,124);
                ctx.fillStyle = '#20302d'; ctx.font = '650 58px system-ui';
                ctx.fillText(nameFor(link.type),x,94,step-54);
            });
            ctx.fillStyle = '#ffeed5'; ctx.font = '520 34px system-ui';
            const pages = Math.ceil(contacts.length / 3);
            const hint = label.open ?? 'View all links';
            ctx.fillText(pages > 1 ? hint + '  ·  ' + (page + 1) + ' / ' + pages : hint,w/2,200,w*.86);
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
            const cards = featuredLinks();
            const pages = Math.ceil(cards.length / 3);
            const pageNumber = document.createElement('span');
            pageNumber.setAttribute('aria-live','polite');
            const drawPage = () => {
                row.replaceChildren(...cards.slice(page * 3, page * 3 + 3).map(anchorFor));
                pageNumber.textContent = (page + 1) + ' / ' + pages;
                paint('');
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
            const docs = links.filter(link => link.type === 'DOCS');
            if (docs.length) {
                const extras = document.createElement('nav');
                extras.className = 'city-project-info-links';
                extras.append(...docs.map(anchorFor));
                section.append(extras);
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
    canvas.addEventListener('click', event => {
        if (!down || controller.interiorBuildingId !== buildingId || controller.walkingInside ||
            Math.hypot(event.clientX-down.x,event.clientY-down.y) > 6) return;
        const rect = canvas.getBoundingClientRect();
        pointer.set((event.clientX - rect.x)/rect.width*2-1, 1-(event.clientY-rect.y)/rect.height*2);
        raycaster.setFromCamera(pointer,camera);
        if (raycaster.intersectObject(surface).length) openLinks();
    }, {signal:stop.signal});
    paint('');
    const offReady = controller.onRoomReady(buildingId, () => {
        list.hidden = false;
        void fetch('/api/city/links',{credentials:'omit', signal:AbortSignal.any([stop.signal, AbortSignal.timeout(6000)])}).then(r => r.ok ? r.json() : [])
            .then((rows: unknown) => {
                if (stop.signal.aborted) return;
                links = Array.isArray(rows) ? rows.filter((row): row is Link =>
                    !!row && typeof row.type === 'string' && /^[A-Z][A-Z_]{1,39}$/.test(row.type) &&
                    typeof row.href === 'string' &&
                    (row.type === 'MAIL' ? /^mailto:[\w.+-]+@[\w.-]+$/.test(row.href) : row.href.startsWith('https://'))) : [];
                paint(label.unavailable ?? 'Links are unavailable');
            }).catch(() => { if (!stop.signal.aborted) paint(label.unavailable ?? 'Links are unavailable'); });
    });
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
