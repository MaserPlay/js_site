import type { CityCameraController } from './camera.mjs';

const storageKey = 'city-transition-speed';

export function cityTransitionSpeed(value: string | null): 1 | 1.5 | 2 {
    return value === '1.5' ? 1.5 : value === '2' ? 2 : 1;
}

export function installTransitionSpeedSetting(camera: Pick<CityCameraController, 'setTransitionSpeed'>): void {
    const input = document.querySelector<HTMLSelectElement>('#city-transition-speed');
    if (!input) return;
    try { input.value = String(cityTransitionSpeed(localStorage.getItem(storageKey))); }
    catch { /* The preference still works without storage. */ }
    camera.setTransitionSpeed(cityTransitionSpeed(input.value));
    input.addEventListener('change', () => {
        const speed = cityTransitionSpeed(input.value);
        camera.setTransitionSpeed(speed);
        try { localStorage.setItem(storageKey, String(speed)); } catch { /* Keep the current selection. */ }
    });
}
