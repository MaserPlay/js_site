// Adaptive city rendering developed with ChatGPT assistance.
export const cityQualityTiers = [
    { scale: 1, shadows: true, shadowHz: 30, shadowSize: 1024, shadowRange: 38 },
    { scale: 1, shadows: true, shadowHz: 12, shadowSize: 1024, shadowRange: 38 },
    { scale: 0.85, shadows: true, shadowHz: 8, shadowSize: 512, shadowRange: 32 },
    { scale: 0.7, shadows: true, shadowHz: 5, shadowSize: 512, shadowRange: 26 },
    { scale: 0.65, shadows: false, shadowHz: 5, shadowSize: 512, shadowRange: 26 },
] as const;

export interface CityGraphicsSettings {
    scale: number;
    shadows: boolean;
    shadowHz: number;
    shadowSize: number;
    shadowRange: number;
    shadowStrength: number;
    ambient: number;
    moon: number;
    street: number;
    rooms: number;
}

export const defaultCityGraphics: Readonly<CityGraphicsSettings> = {
    ...cityQualityTiers[0], shadowStrength: 0.85, ambient: 1, moon: 1, street: 1, rooms: 1,
};

function maximumCityGraphics(base: CityGraphicsSettings): CityGraphicsSettings {
    // Match the physical display up to 2x; higher DPRs cost disproportionately more fill rate.
    const scale = Math.max(1, Math.min(2, globalThis.devicePixelRatio || 1));
    return { ...base, scale, shadows: true, shadowHz: 60, shadowSize: 2048, shadowRange: 55 };
}

export function cityGraphicsForTier(manual: CityGraphicsSettings, tier: number): CityGraphicsSettings {
    const preset = cityQualityTiers[tier] ?? cityQualityTiers[0];
    return { ...manual, ...preset, shadows: manual.shadows && preset.shadows };
}

export interface CityFrameStats {
    fps: number;
    p90Ms: number;
    maxMs: number;
}

// Driven by monotonic real time, never by simulation speed. Windows reduce the
// impact of single cold shader compilations and avoid oscillating on VSYNC.
export class CityQualityGovernor {
    tier = 0;
    stats: CityFrameStats | undefined;
    private previous: number | undefined;
    private samples: number[] = [];
    private elapsed = 0;
    private slow = 0;
    private fast = 0;
    private nextRise = 0;

    resetWindow(): void {
        this.previous = undefined;
        this.samples.length = 0;
        this.elapsed = this.slow = this.fast = 0;
    }

    restart(): void {
        this.resetWindow();
        this.stats = undefined;
        this.tier = 0;
        this.nextRise = 0;
    }

    sample(now: number, active: boolean, automatic: boolean, target: 30 | 60): boolean {
        if (!active || !Number.isFinite(now)) {
            this.resetWindow();
            return false;
        }
        const previous = this.previous;
        this.previous = now;
        if (previous === undefined || previous >= now) return false;
        const ms = now - previous;
        this.samples.push(ms);
        this.elapsed += ms;
        if (this.elapsed < 2000 || this.samples.length < 8) return false;

        const sorted = this.samples.sort((a, b) => a - b);
        const p90Ms = sorted[Math.ceil(sorted.length * 0.9) - 1]!;
        const maxMs = sorted[sorted.length - 1]!;
        const fps = sorted.length * 1000 / this.elapsed;
        this.stats = { fps, p90Ms, maxMs };
        this.samples.length = 0;
        this.elapsed = 0;
        if (!automatic) {
            this.slow = this.fast = 0;
            return false;
        }
        // A single frozen frame is reported via maxMs, but cannot lower quality.
        const budget = 1000 / target;
        if (p90Ms > budget * 1.28) {
            this.slow++;
            this.fast = 0;
            if (this.slow >= 2 && this.tier < cityQualityTiers.length - 1) {
                this.tier++;
                this.nextRise = now + 24000;
                this.resetWindow();
                return true;
            }
        } else if (p90Ms <= budget * 1.12 && fps >= target * 0.9) {
            this.slow = 0;
            this.fast++;
            if (this.fast >= 6 && now >= this.nextRise && this.tier > 0) {
                this.tier--;
                this.resetWindow();
                this.nextRise = now + 16000;
                return true;
            }
        } else {
            this.slow = this.fast = 0;
        }
        return false;
    }
}

type CityGraphicsListener = (settings: Readonly<CityGraphicsSettings>) => void;

class CityGraphicsState {
    private listener?: CityGraphicsListener;
    constructor(public settings: Readonly<CityGraphicsSettings>) {}

    register(listener: CityGraphicsListener): void {
        this.listener = listener;
        listener(this.settings);
    }

    apply(settings: Readonly<CityGraphicsSettings>): void {
        this.settings = settings;
        this.listener?.(settings);
    }
}

const cities = new WeakMap<object, CityGraphicsState>();

export function observeCityGraphics(scene: object, listener: CityGraphicsListener): void {
    cities.get(scene)?.register(listener);
}

type ResolutionRenderer = { getPixelRatio(): number; setPixelRatio(value: number): void };

export function installCityGraphics(
    scene: object,
    renderer: ResolutionRenderer,
    root: HTMLElement | null,
) {
    const governor = new CityQualityGovernor();
    const settings = { ...defaultCityGraphics };
    const mode = root?.querySelector<HTMLSelectElement>('[data-city-auto]');
    const target = root?.querySelector<HTMLSelectElement>('[data-city-target]');
    const manual = root?.querySelector<HTMLFieldSetElement>('[data-city-manual]');
    const stats = root?.querySelector<HTMLOutputElement>('[data-city-frame-stats]');
    const fpsDisplay = root?.closest('#debug')?.querySelector<HTMLElement>('#debug-fps');
    const state = new CityGraphicsState(settings);
    cities.set(scene, state);

    const visitorMode = document.querySelector<HTMLSelectElement>("#city-public-quality");
    const storageKey = "city-visitor-quality";
    if (visitorMode) {
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved === "economy" || saved === "maximum") visitorMode.value = saved;
        } catch { /* a private window can still change this session */ }
    }
    const automatic = () => mode ? mode.value === "auto"
        : visitorMode?.value !== "economy" && visitorMode?.value !== "maximum";
    const apply = () => {
        const effective = visitorMode?.value === "maximum" ? maximumCityGraphics(settings)
            : visitorMode?.value === "economy" ? cityGraphicsForTier(settings, cityQualityTiers.length - 1)
            : automatic() ? cityGraphicsForTier(settings, governor.tier) : { ...settings };
        if (effective.scale !== renderer.getPixelRatio()) renderer.setPixelRatio(effective.scale);
        state.apply(effective);
        if (manual) manual.disabled = automatic();
        if (root) root.dataset.cityQualityTier = automatic() ? String(governor.tier) : 'manual';
    };

    for (const input of root?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-city-setting]') ?? []) {
        const key = input.dataset.citySetting as keyof CityGraphicsSettings;
        if (!Object.hasOwn(settings, key)) continue;
        input.addEventListener('change', () => {
            if (key === 'shadows') settings.shadows = (input as HTMLInputElement).checked;
            else {
                const value = Number(input.value);
                if (Number.isFinite(value)) settings[key] = value;
            }
            apply();
        });
    }
    const changeMode = () => {
        governor.restart();
        apply();
    };
    visitorMode?.addEventListener("change", () => {
        try { localStorage.setItem(storageKey, visitorMode.value); } catch { /* current session still applies */ }
        changeMode();
    });
    mode?.addEventListener('change', changeMode);
    target?.addEventListener('change', changeMode);
    document.addEventListener('visibilitychange', () => governor.resetWindow());
    apply();

    let reported: CityFrameStats | undefined;
    return {
        pauseSampling(): void { governor.resetWindow(); },
        update(now: number): void {
            if (governor.sample(now, !document.hidden, automatic(), target?.value === '30' ? 30 : 60)) apply();
            if (governor.stats && reported !== governor.stats) {
                reported = governor.stats;
                const summary = automatic() ? String(governor.tier + 1) + '/' + cityQualityTiers.length : '—';
                if (stats) stats.value = summary + ' · ' + reported.p90Ms.toFixed(1) + ' / ' + reported.maxMs.toFixed(0) + ' ms';
                if (fpsDisplay) fpsDisplay.textContent = reported.fps.toFixed(1);
            }
        },
    };
}
