const __ = (()=>{
    const localeCache = new Map<string, string>();
    const pending = new Map<string[], Promise<LocaleResponse>>();

    interface LocaleResponse {
        [code: string]: string;
    }

    interface TranslateOptions {
        throwOnError?: boolean;
    }

    function translate(code: string, options?: TranslateOptions): Promise<string>;
    function translate(code: string[], options?: TranslateOptions): Promise<LocaleResponse>;

    function translate(code: string | string[], options?: TranslateOptions): Promise<string | LocaleResponse> {
        const lang = getLocale();

        const formatKey = (lang:string, code:string) => `${lang}:${code}`

        const generateFallback = (code:string) => `*${code}*`

        const throwOnError = options?.throwOnError == true

        const tryGetLocaleOrNull = (code:string) => {
            const key = formatKey(lang, code)
            if (localeCache.has(key)) {
                return Promise.resolve(localeCache.get(key)!);
            }

            try {
                const localStorageKey = localStorage.getItem(key)
                if (localStorageKey != null) {
                    localeCache.set(key, localStorageKey);
                    return Promise.resolve(localStorageKey!);
                }
            } catch (e) {
                console.warn("Failed to get cached locale:", e);
            }

            for (const [keys, promise] of pending) {
                const index = keys.indexOf(key);

                if (index !== -1) {
                    const almostResult = promise.then(values => values?.[code] ?? generateFallback(code));
                    return throwOnError
                        ? almostResult
                        : almostResult.catch(() => generateFallback(code));
                }
            }
            return null
        }
        
        const result = Object.fromEntries(
            Array.isArray(code) ? code.map((c) => [c, tryGetLocaleOrNull(c)]) : [[code, tryGetLocaleOrNull(code)]]
        )

        const findByRequest = Object.entries(result).filter(([, value]) => value === null);

        if (findByRequest.length > 0) {
            const requestCodes = findByRequest.map(([k, v]) => k)
            const requestKeys = requestCodes.map((v) => formatKey(lang, v))
            const request = new Promise<LocaleResponse>((resolve, reject) => {
                $.ajax({
                    url: "/api/locale",
                    traditional: true,
                    data: {
                        code: requestCodes,
                        lang
                    },
                    dataType: "json"
                })
                .done((data: LocaleResponse) => {
                    for (const [code, translation] of Object.entries(data)) {
                        const key = formatKey(lang, code);
                        localeCache.set(key, translation);
                        try {
                            localStorage.setItem(key, translation);
                        } catch (e) {
                            console.warn("Failed to cache locale:", e);
                        }
                    }
                    
                    pending.delete(requestKeys);
                    resolve(data)
                })
                .fail((err: unknown) => {
                    pending.delete(requestKeys);
                    console.error(err)
                    reject(err)
                });
            });

            pending.set(requestKeys, request);
            requestCodes.forEach((reqCode) => {
                result[reqCode] = request.then((req) => req?.[reqCode] ?? generateFallback(reqCode));
                if (!throwOnError) {
                    result[reqCode] = result[reqCode].catch(() => generateFallback(reqCode))
                }
            })
        }
        return Array.isArray(code) ? 
        Promise.all(
                Object.entries(result).map(async ([key, promise]) => [
                    key,
                    await promise
                ])
            )
            .then(entries => Object.fromEntries(entries))
        : result[code]!
    };
    return translate;
})()

function formatString(
    template: string,
    ...args: (string | number)[]
): string {
    return template.replace(/\$(\d+)/g, (match, index: string) =>
        args[Number(index) - 1]?.toString() ?? match
    );
}

function getLocale(): string {
    const cookie = document.cookie.match(/lang=([^;]+)/);
    const lang = cookie?.[1];

    return !lang || lang === "auto_locale"
        ? navigator.language
        : lang;
};
function setupFullscreen(
    fullscreenButton: string,
    fullscreenexitButton: string,
    fullscreenDiv: string
): void {

    const el = $(fullscreenDiv)[0] as HTMLElement;

    if (!el.requestFullscreen) {
        $(fullscreenButton).remove();
        $(fullscreenexitButton).hide();
        return;
    }

    const changeHandlerCallback = () => {
        if (document.fullscreenElement) {
            $(fullscreenButton).hide();
            $(fullscreenexitButton).show();
        } else {
            $(fullscreenexitButton).hide();
            $(fullscreenButton).show();
        }
    };

    document.addEventListener("fullscreenchange", changeHandlerCallback);

    $(fullscreenButton).on("click", () => {
        el.requestFullscreen();
    });

    $(fullscreenexitButton).on("click", () => {
        document.exitFullscreen();
    });
};
function escapeHtml(str:string) {
    return String(str)
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/`/g, '&#x60;');
}
type ThemeMode = 'auto' | 'light' | 'dark';
type Theme = Exclude<ThemeMode, 'auto'>;
type ThemeState = Readonly<{ mode: ThemeMode; effective: Theme }>;
type ThemeListener = (state: ThemeState) => void;

// Only these three public browser bindings remain global; implementation details stay in the closure.
var { theme, setTheme, onThemeChanged } = (() => {
    const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    const themeListeners = new Set<ThemeListener>();

    function normalizeThemeMode(value: string | null | undefined): ThemeMode | undefined {
        if (value === 'auto_theme' || value === 'auto') return 'auto';
        return value === 'light' || value === 'dark' ? value : undefined;
    }

    function readThemeMode(): ThemeMode {
        const value = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith('theme='))?.slice(6);
        return normalizeThemeMode(value) ?? 'auto';
    }

    function resolveTheme(mode: ThemeMode): ThemeState {
        return Object.freeze({ mode, effective: mode === 'auto' ? (themeMedia.matches ? 'dark' : 'light') : mode });
    }

    let currentTheme = resolveTheme(readThemeMode());

    /** Selected preference and the actual theme together. */
    function theme(): ThemeState {
        return currentTheme;
    }

    function updateTheme(mode: ThemeMode): void {
        const previous = currentTheme;
        const next = resolveTheme(mode);
        currentTheme = next;
        document.documentElement.setAttribute('data-bs-theme', next.effective);

        const icon = document.getElementById('theme-change');
        icon?.classList.remove('bi-patch-question-fill', 'bi-display', 'bi-sun-fill', 'bi-moon-fill');
        icon?.classList.add(next.mode === 'auto' ? 'bi-display' : next.mode === 'light' ? 'bi-sun-fill' : 'bi-moon-fill');
        for (const option of document.querySelectorAll<HTMLElement>('.scChngThm')) {
            const active = normalizeThemeMode(option.getAttribute('val')) === next.mode;
            option.classList.toggle('active', active);
            if (active) option.setAttribute('aria-current', 'true');
            else option.removeAttribute('aria-current');
        }

        if (previous.mode !== next.mode || previous.effective !== next.effective) {
            for (const listener of [...themeListeners]) {
                if (!themeListeners.has(listener)) continue;
                try { listener(next); }
                catch (error) { console.error('Theme change listener failed:', error); }
            }
        }
    }

    /** Changes preference and Bootstrap appearance immediately, without reloading. */
    function setTheme(mode: ThemeMode): void {
        if (mode !== 'auto' && mode !== 'light' && mode !== 'dark') return;
        document.cookie = mode === 'auto'
            ? 'theme=; Max-Age=0; path=/; SameSite=Lax'
            : `theme=${mode}; path=/; SameSite=Lax`;
        updateTheme(mode);
    }

    /** Subscribes to actual preference/effective changes; returns an unsubscribe function. */
    function onThemeChanged(listener: ThemeListener, emitCurrent = false): () => void {
        const added = !themeListeners.has(listener);
        themeListeners.add(listener);
        if (emitCurrent && added) listener(theme());
        return () => { themeListeners.delete(listener); };
    }

    updateTheme(theme().mode);
    themeMedia.addEventListener('change', () => {
        if (theme().mode === 'auto') updateTheme('auto');
    });

    $('.scChngThm').off('click.siteTheme').on('click.siteTheme', function () {
        const mode = normalizeThemeMode($(this).attr('val'));
        if (mode) setTheme(mode);
        return false;
    });

    return { theme, setTheme, onThemeChanged };
})();

(() => {

    $('.scChngLang').on('click', function () {
        const lang = $(this).attr("val")

        document.cookie = lang === "auto_locale"
            ? "lang=; Max-Age=0; path=/"
            : `lang=${lang}; path=/`;

        document.location.reload();
        return false;
    });

    for (const popover of document.getElementsByClassName("popovers_cls")) {
        new bootstrap.Popover(popover as Element);
    }

})();