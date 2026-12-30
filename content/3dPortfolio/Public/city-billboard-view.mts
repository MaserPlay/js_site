import type { PerspectiveCamera, Vector3 } from 'three';
import type { CityCameraController } from './camera.mjs';
import { photoMode } from './city-project-shell-data.mjs';

export type BannerCard = { title: string; description: string; button: string; link?: string; image?: string; background?: string; accent?: string };
type Panel = { center: Vector3; normal: Vector3; width: number; height: number };

export function frameBillboard(panel: Panel, aspect: number) {
    if (!Number.isFinite(aspect) || aspect < .85) return;
    const fov = 42;
    const halfHeight = Math.max(panel.height / .64, panel.width / (.78 * aspect)) / 2;
    const distance = halfHeight / Math.tan(fov * Math.PI / 360);
    const position = panel.center.clone().addScaledVector(panel.normal, distance * 1.08);
    // Stay above traffic signals at roadside sites without making the artwork edge-on.
    position.y += distance * .64;
    return { position, fov };
}

function button(text: string, click: () => void, label = text): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'btn btn-sm btn-dark';
    node.textContent = text;
    node.setAttribute('aria-label',label);
    node.addEventListener('click', click);
    return node;
}

export class CityBillboardReader {
    private active = false;
    readonly labels = document.querySelector<HTMLElement>('#city-billboard-labels')?.dataset ?? {};
    get opened() { return this.active; }

    constructor(private readonly camera: PerspectiveCamera, private readonly controller: CityCameraController) {}

    open(cards: readonly BannerCard[], start: number, select: (index: number) => void,
        panel?: Panel, restoreFocus?: HTMLElement): boolean {
        if (this.active || (!this.controller.canInteractOverview && !this.controller.canInteractStreet)) return false;
        let index = start;
        const labels = this.labels;
        const closeText = labels.close ?? 'Close';
        const content = document.createElement('section');
        const title = document.createElement('h2');
        title.id = 'city-billboard-title';
        const description = document.createElement('p');
        const illustration = document.createElement('img');
        illustration.alt = '';
        illustration.className = 'city-billboard-icon';
        illustration.decoding = 'async';
        const backdrop = document.createElement('img');
        backdrop.alt = '';
        backdrop.className = 'city-billboard-backdrop';
        backdrop.decoding = 'async';
        for (const asset of [illustration,backdrop]) asset.addEventListener('error',()=>{ asset.hidden = true; });
        const action = document.createElement('a');
        action.className = 'btn btn-light city-banner-action city-control';
        action.target = '_blank';
        action.rel = 'noopener noreferrer';
        const count = document.createElement('span');
        count.setAttribute('aria-live','polite');
        function paint(fullscreen: boolean) {
            const card = cards[index];
            title.textContent = card.title;
            description.textContent = card.description;
            if (fullscreen) {
                for (const [asset,source] of [[illustration,card.image],[backdrop,card.background]] as const) {
                    asset.hidden = !source;
                    if (source) asset.setAttribute('src', source);
                    else asset.removeAttribute('src');
                }
                content.classList.toggle('city-billboard-has-icon',!!card.image);
                content.style.setProperty('--city-billboard-accent',card.accent ?? '#a6cfc4');
            }
            count.textContent = (index + 1) + ' / ' + cards.length;
            action.textContent = card.button || labels.open || 'Open link';
            action.hidden = !card.link;
            if (card.link) action.href = card.link;
            else action.removeAttribute('href');
            const channel = !!card.link && /^https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i.test(action.href);
            action.classList.toggle('city-control--channel', channel);
            action.classList.toggle('city-control--about', !channel);
        }
        let close: () => void = () => {};
        const closeButton = button(closeText, () => close());
        closeButton.classList.add('city-control', 'city-control--close');
        const nav = document.createElement('nav');
        nav.className = 'city-billboard-pager';
        nav.setAttribute('aria-label',labels.banners ?? 'Banners');
        let fullscreen = false;
        const turn = (step: number) => {
            if (cards.length < 2) return;
            index = (index + step + cards.length) % cards.length;
            select(index);
            paint(fullscreen);
        };
        if (cards.length > 1) nav.append(
            button('‹', () => turn(-1), labels.previous ?? 'Previous banner'),
            count, button('›', () => turn(1), labels.next ?? 'Next banner'));
        const onKey = (event: KeyboardEvent) => {
            if (cards.length < 2 || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            turn(event.key === 'ArrowLeft' ? -1 : 1);
        };
        if (panel && this.controller.canInteractOverview && photoMode() === 'scene' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const framing = frameBillboard(panel, this.camera.aspect);
            const clear = () => {
                content.remove();
                window.removeEventListener('keydown', onKey);
                this.active = false;
                restoreFocus?.focus();
            };
            if (framing && this.controller.focusCitySign(framing.position, panel.center, framing.fov, clear)) {
                this.active = true;
                close = () => this.controller.closeExhibitFocus();
                content.className = 'city-exhibit-controls city-exhibit-focus city-billboard-focus';
                content.setAttribute('aria-label',labels.details ?? 'Banner details');
                content.append(closeButton, action, nav);
                paint(false);
                document.body.append(content);
                window.addEventListener('keydown',onKey);
                closeButton.focus({preventScroll:true});
                return true;
            }
        }
        fullscreen = true;
        const dialog = document.createElement('dialog');
        dialog.className = 'city-exhibit-dialog city-exhibit-fullscreen city-billboard-dialog';
        dialog.setAttribute('aria-labelledby',title.id);
        close = () => dialog.close();
        closeButton.className = 'city-media-close';
        closeButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14m0-14L5 19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        content.className = 'city-billboard-body';
        const copy = document.createElement('div');
        copy.className = 'city-billboard-copy';
        action.className = 'btn city-banner-action city-billboard-cta';
        copy.append(title,description,action);
        content.append(backdrop,copy,illustration);
        dialog.append(closeButton, content, nav);
        paint(true);
        dialog.addEventListener('keydown', onKey);
        dialog.addEventListener('close', () => {
            this.controller.setPhotoOverlay(false);
            this.active = false;
            dialog.remove();
            restoreFocus?.focus();
        }, {once:true});
        document.body.append(dialog);
        dialog.showModal();
        this.active = true;
        this.controller.setPhotoOverlay(true);
        closeButton.focus({preventScroll:true});
        return true;
    }
}
