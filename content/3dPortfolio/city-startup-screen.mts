export function cityStartupScreen(document: Pick<Document, 'getElementById'>): { reveal: () => void; fail: () => void } {
    const element = document.getElementById('city-loading');
    const canvas = document.getElementById('canvas');
    const settle = (state: 'ready' | 'error') => {
        if (!element || element.dataset.state !== 'loading') return;
        element.dataset.state = state;
        canvas?.setAttribute('aria-busy', 'false');
        if (state === 'ready') element.setAttribute('aria-hidden', 'true');
    };
    return { reveal: () => settle('ready'), fail: () => settle('error') };
}
