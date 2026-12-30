// Adaptive city rendering developed with ChatGPT assistance.
const maximumCityTier = { scale: 1, shadows: true, shadowHz: 60, shadowSize: 2048, shadowRange: 55 } as const;

const noShadowsTier = 2;

export const cityQualityTiers = [
    // Auto preserves full spatial shadow quality, but updates moving silhouettes at 30 Hz.
    { ...maximumCityTier, shadowHz: 30, scale: null },
    { scale: null, shadows: true, shadowHz: 10, shadowSize: 1024, shadowRange: 38 },
    { scale: null, shadows: false, shadowHz: 10, shadowSize: 1024, shadowRange: 38 },
    { scale: 0.85, shadows: false, shadowHz: 10, shadowSize: 1024, shadowRange: 38 },
    { scale: 0.65, shadows: false, shadowHz: 5, shadowSize: 512, shadowRange: 26 },
] as const;

const mobileCityTiers = [
    { scale: 0.9, shadows: true, shadowHz: 8, shadowSize: 512, shadowRange: 30, transmissionScale: 0.5, fogDistance: 124 },
    { scale: 0.9, shadows: true, shadowHz: 5, shadowSize: 512, shadowRange: 24, transmissionScale: 0.5, fogDistance: 124 },
    { scale: 0.9, shadows: false, shadowHz: 5, shadowSize: 512, shadowRange: 24, transmissionScale: 0.5, fogDistance: 124 },
    { scale: 0.65, shadows: false, shadowHz: 5, shadowSize: 512, shadowRange: 24, transmissionScale: 0.4, fogDistance: 87 },
    { scale: 0.5, shadows: false, shadowHz: 5, shadowSize: 512, shadowRange: 24, transmissionScale: 0.4, fogDistance: 71 },
] as const;

export function cityUsesMobileGraphics(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** Controlled refraction comparison; maximum quality remains physical unless
 * the visitor explicitly supplies the diagnostic cheap-glass override. Auto uses
 * the cheaper tinted panes from the first frame, keeping a stable shader. */
export function cityDesktopGlassExperiment(search:string):'force'|'adaptive'|undefined {
    const params=new URLSearchParams(search);
    return params.get('city-glass')==='cheap'?'force':params.get('city-desktop-glass')==='0'?undefined:'adaptive';
}
/** Public visitors have no debug target input. Desktop aims at 60; mobile at 30. */
export function cityQualityTarget(mobile:boolean, explicit?:string):30|60 {
    return explicit==='30'?30:explicit==='60'?60:mobile?30:60;
}
export interface CityGraphicsSettings {
    scale: number;
    shadows: boolean;
    shadowHz: number;
    shadowSize: number;
    shadowRange: number;
    shadowStrength: number;
    transmissionScale?: number;
    simpleGlass?: boolean;
    fogDistance?: number;
    streetLightLimit?: number;
    roomLightLimit?: number;
    trafficEnabled?: boolean;
    transportEnabled?: boolean;
    pedestriansEnabled?: boolean;
    riverEconomy?: boolean;
    ambient: number;
    moon: number;
    street: number;
    rooms: number;
}

export const defaultCityGraphics: Readonly<CityGraphicsSettings> = {
    scale: 1, shadows: true, shadowHz: 30, shadowSize: 1024, shadowRange: 38, shadowStrength: 1, ambient: 1, moon: 1, street: 1, rooms: 1,
};

/** Keep the unshadowed night atmosphere in economy. With a real moon
 * map, shift some hemisphere fill to directional light so silhouettes remain
 * visible beneath buildings, not just on the walls. */
export function cityNightLightLevels(settings:Readonly<CityGraphicsSettings>) {
    const t=settings.shadows?Math.max(0,Math.min(1,settings.shadowStrength)):0;
    return {ambient:(.55-.19*t)*settings.ambient,moon:(.36+.32*t)*settings.moon};
}

export function cityShadowStatus(settings:Readonly<CityGraphicsSettings>,automatic:boolean,ru:boolean):string {
    if(settings.shadows&&settings.shadowStrength>0)return ru?'Тени: включены':'Shadows: on';
    return automatic?(ru?'Тени: отключены автоматически для FPS':'Shadows: reduced automatically for FPS')
        :(ru?'Тени: отключены':'Shadows: off');
}

function maximumCityGraphics(base: CityGraphicsSettings, deviceScale = globalThis.devicePixelRatio || 1): CityGraphicsSettings {
    // Match the physical display up to 2x; higher DPRs cost disproportionately more fill rate.
    const scale = Math.max(1, Math.min(2, deviceScale));
    return { ...base, ...maximumCityTier, scale };
}

export function cityGraphicsForTier(manual: CityGraphicsSettings, tier: number,
    deviceScale = globalThis.devicePixelRatio || 1, mobile = false): CityGraphicsSettings {
    if (mobile) {
        const preset = mobileCityTiers[tier] ?? mobileCityTiers[0];
        // Keep mobile Auto on one lighting shader across quality transitions.
        return { ...manual, ...preset, shadows: manual.shadows && preset.shadows,
            simpleGlass: true, streetLightLimit: 4, roomLightLimit: 2 };
    }
    const preset = cityQualityTiers[tier] ?? cityQualityTiers[0];
    const scale = preset.scale ?? maximumCityGraphics(manual, deviceScale).scale;
    return { ...manual, ...preset, scale, shadows: manual.shadows && preset.shadows };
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
    private recoveryTrialUntil = 0;

    constructor(private readonly mobile = false) {}

    resetWindow(): void {
        this.previous = undefined;
        this.samples.length = 0;
        this.elapsed = this.slow = this.fast = 0;
    }

    restart(): void {
        this.resetWindow();
        this.stats = undefined;
        this.tier = 0;
        this.nextRise = this.recoveryTrialUntil = 0;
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
        if (this.elapsed < (this.mobile ? 1250 : 2000) || this.samples.length < 8) return false;

        const sorted = this.samples.sort((a, b) => a - b);
        const p75Ms = sorted[Math.ceil(sorted.length * 0.75) - 1]!;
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
        // Require broad slowdown, not a single stall that only affects average FPS.
        const budget = 1000 / target;
        const tooSlow = p75Ms > budget * 1.28 || (fps < target * 0.94 && p75Ms > budget * 1.08);
        const severe = fps < target * 0.7 && p75Ms > budget * 1.35;
        const tierCount = this.mobile ? mobileCityTiers.length : cityQualityTiers.length;
        if (tooSlow) {
            this.slow++;
            this.fast = 0;
            if (this.slow >= 2 && this.tier < tierCount - 1) {
                // Under heavy load, skip straight to no shadows without blurring the scene.
                this.tier = severe && this.tier < noShadowsTier ? noShadowsTier : this.tier + 1;
                this.nextRise = now + (now < this.recoveryTrialUntil ? 48000 : 24000);
                this.recoveryTrialUntil = 0;
                this.resetWindow();
                return true;
            }
        } else if (p90Ms <= budget * 1.12 && fps >= target * 0.95) {
            this.slow = 0;
            this.fast++;
            if (this.fast >= 6 && now >= this.nextRise && this.tier > 0) {
                this.tier--;
                this.resetWindow();
                this.nextRise = now + 16000;
                this.recoveryTrialUntil = now + 12000;
                return true;
            }
        } else {
            this.slow = this.fast = 0;
        }
        return false;
    }
}

/** Only after Auto exhausts all quality tiers and stays severely slow. */
export class CityTrafficGovernor {
    private since?:number;
    private recoveredSince?:number;
    disabled=false;
    sample(now:number,eligible:boolean,fps:number):boolean {
        if(this.disabled){
            // Do not immediately restore traffic just because removing it improved FPS.
            // Auto must first recover above its minimum quality tier and sustain good FPS.
            if(eligible||!Number.isFinite(fps)||fps<28){this.recoveredSince=undefined;return false;}
            this.recoveredSince??=now;
            if(now-this.recoveredSince<16000)return false;
            this.disabled=false;this.reset();return true;
        }
        if(!eligible||!Number.isFinite(fps)||fps>=14){this.since=undefined;return false;}
        this.since??=now;
        if(now-this.since<6000)return false;
        this.disabled=true;return true;
    }
    reset():void{this.since=this.recoveredSince=undefined;}
    restart():void{this.disabled=false;this.reset();}
}

type CityGraphicsListener = (settings: Readonly<CityGraphicsSettings>) => void;

class CityGraphicsState {
    private readonly listeners = new Set<CityGraphicsListener>();
    constructor(public settings: Readonly<CityGraphicsSettings>) {}

    register(listener: CityGraphicsListener): void {
        this.listeners.add(listener);
        listener(this.settings);
    }

    apply(settings: Readonly<CityGraphicsSettings>): void {
        this.settings = settings;
        for (const listener of this.listeners) listener(settings);
    }
}

const cities = new WeakMap<object, CityGraphicsState>();

export function currentCityGraphics(scene: object): Readonly<CityGraphicsSettings> | undefined {
    return cities.get(scene)?.settings;
}

export function observeCityGraphics(scene: object, listener: CityGraphicsListener): void {
    cities.get(scene)?.register(listener);
}

type ResolutionRenderer = { getPixelRatio(): number; setPixelRatio(value: number): void; transmissionResolutionScale?: number };

export function installCityGraphics(
    scene: object,
    renderer: ResolutionRenderer,
    root: HTMLElement | null,
    setSimpleGlass?: (enabled: boolean) => void,
) {
    const mobile = cityUsesMobileGraphics();
    const desktopGlass=cityDesktopGlassExperiment(typeof location==='undefined'?'':location.search);
    const tierCount = mobile ? mobileCityTiers.length : cityQualityTiers.length;
    const governor = new CityQualityGovernor(mobile);
    const traffic = new CityTrafficGovernor();
    const settings = { ...defaultCityGraphics };
    const mode = root?.querySelector<HTMLSelectElement>('[data-city-auto]');
    const target = root?.querySelector<HTMLSelectElement>('[data-city-target]');
    const manual = root?.querySelector<HTMLFieldSetElement>('[data-city-manual]');
    const stats = root?.querySelector<HTMLOutputElement>('[data-city-frame-stats]');
    const fpsDisplay = root?.closest('#debug')?.querySelector<HTMLElement>('#debug-fps');
    const transport = root?.querySelector<HTMLInputElement>('[data-city-feature="transport"]');
    const pedestrians = root?.querySelector<HTMLInputElement>('[data-city-feature="pedestrians"]');
    const water = root?.querySelector<HTMLInputElement>('[data-city-feature="water"]');
    const countVehicles = root?.closest('#debug')?.querySelector<HTMLInputElement>('#starting-vehicles-count');
    const countPeople = root?.closest('#debug')?.querySelector<HTMLInputElement>('#pedestrian-count');
    const state = new CityGraphicsState(settings);
    cities.set(scene, state);

    const visitorMode = document.querySelector<HTMLSelectElement>("#city-public-quality");
    const qualityHelp = document.getElementById("city-quality-help");
    const shadowStatus = qualityHelp ? document.createElement("output") : undefined;
    if(shadowStatus){
        shadowStatus.className="city-shadow-status";
        shadowStatus.setAttribute("aria-live","polite");
        qualityHelp!.appendChild(shadowStatus);
    }
    const storageKey = "city-visitor-quality";
    if (visitorMode) {
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved === "economy" || saved === "maximum") visitorMode.value = saved;
        } catch { /* a private window can still change this session */ }
    }
    const automatic = () => visitorMode?.value !== "economy" && visitorMode?.value !== "maximum" &&
        (!mode || mode.value === "auto");
    const apply = () => {
        const effective = visitorMode?.value === "maximum" ? maximumCityGraphics(settings)
            : visitorMode?.value === "economy" ? cityGraphicsForTier(settings, tierCount - 1, undefined, mobile)
            : automatic() ? cityGraphicsForTier(settings, governor.tier, undefined, mobile) : { ...settings };
        if(!mobile&&(desktopGlass==='force'||desktopGlass==='adaptive'&&
            (visitorMode?.value==='economy'||automatic())))effective.simpleGlass=true;
        if(!mobile&&automatic()&&governor.tier===0&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('city-shadow-cadence')==='60') effective.shadowHz=60;
        if (effective.scale !== renderer.getPixelRatio()) renderer.setPixelRatio(effective.scale);
        renderer.transmissionResolutionScale = effective.transmissionScale ?? 1;
        setSimpleGlass?.(effective.simpleGlass === true);
        const visitorEconomy = !root && visitorMode?.value === "economy";
        const explicitTransport=transport?.checked ?? true, explicitPeople=pedestrians?.checked ?? true;
        if(countVehicles)countVehicles.disabled=!explicitTransport;
        if(countPeople)countPeople.disabled=!explicitPeople;
        state.apply({...effective,
            ...(root ? {transportEnabled:explicitTransport,pedestriansEnabled:explicitPeople} : {}),
            trafficEnabled: (root ? explicitTransport || explicitPeople : false) || (!root && !visitorEconomy && (!automatic() || !traffic.disabled)),
            // The river is off to the side: make it cheap on the first adaptive quality reduction.
            riverEconomy: root ? water?.checked === false : visitorEconomy || (automatic() && (governor.tier > 0 || traffic.disabled)),
        });
        if(shadowStatus){
            const message=cityShadowStatus(effective,automatic(),document.documentElement.lang.startsWith("ru"));
            if(shadowStatus.textContent!==message)shadowStatus.textContent=message;
        }
        if (manual) manual.disabled = automatic();
        if (root) root.dataset.cityQualityTier = automatic() ? String(governor.tier) : 'manual';
    };

    for (const input of root?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-city-setting]') ?? []) {
        const key = input.dataset.citySetting as keyof CityGraphicsSettings;
        if (!Object.hasOwn(settings, key)) continue;
        input.addEventListener('change', () => {
            if (key === 'shadows') settings.shadows = (input as HTMLInputElement).checked;
            else if (key !== 'simpleGlass' && key !== 'trafficEnabled' && key !== 'transportEnabled' && key !== 'pedestriansEnabled' && key !== 'riverEconomy') {
                const value = Number(input.value);
                if (Number.isFinite(value)) settings[key] = value;
            }
            apply();
        });
    }
    for(const input of [transport,pedestrians,water])input?.addEventListener('change',apply);
    const changeMode = () => {
        governor.restart();
        traffic.restart();
        apply();
    };
    visitorMode?.addEventListener("change", () => {
        try { localStorage.setItem(storageKey, visitorMode.value); } catch { /* current session still applies */ }
        changeMode();
    });
    mode?.addEventListener('change', changeMode);
    target?.addEventListener('change', changeMode);
    document.addEventListener('visibilitychange', () => { governor.resetWindow(); traffic.reset(); });
    apply();

    let reported: CityFrameStats | undefined;
    let firstVisibleFrame: number | undefined;
    return {
        pauseSampling(): void { governor.resetWindow(); traffic.reset(); },
        update(now: number): void {
            if (!document.hidden && firstVisibleFrame === undefined) firstVisibleFrame = now;
            // Deferred exterior art and cold shader work make the first few seconds unrepresentative.
            const warmedUp = firstVisibleFrame !== undefined && now - firstVisibleFrame >= (mobile ? 2500 : 2000);
            const goal = cityQualityTarget(mobile, target?.value);
            if (governor.sample(now, !document.hidden, automatic() && warmedUp, goal)) apply();
            if (governor.stats && reported !== governor.stats) {
                reported = governor.stats;
                if(!root&&automatic()&&warmedUp&&traffic.sample(now,governor.tier===tierCount-1,reported.fps))apply();
                const summary = automatic() ? String(governor.tier + 1) + '/' + tierCount : '—';
                if (stats) stats.value = summary + ' · ' + reported.p90Ms.toFixed(1) + ' / ' + reported.maxMs.toFixed(0) + ' ms';
                if (fpsDisplay) fpsDisplay.textContent = reported.fps.toFixed(1);
            }
        },
    };
}
