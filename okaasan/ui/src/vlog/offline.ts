// Installed app: register the service worker (configured in vite.config.ts)
// and fill its caches so the cookbook works without a connection.
import { registerSW } from 'virtual:pwa-register';
import { recipeAPI, staticApiUrl } from '../services/api';

const WARMED_KEY = 'vlog:offline-warmed';
const DAY = 24 * 3600 * 1000;

function lastWarmed(): number {
    try {
        return Number(localStorage.getItem(WARMED_KEY)) || 0;
    } catch {
        return 0;
    }
}

function markWarmed() {
    try {
        localStorage.setItem(WARMED_KEY, String(Date.now()));
    } catch { /* warms again next launch */ }
}

/** Resolves once the service worker handles this page's requests */
function controlled(): Promise<void> {
    if (navigator.serviceWorker.controller) return Promise.resolve();
    return new Promise(resolve => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
    });
}

async function fetchAll(urls: string[], concurrency = 6) {
    const queue = [...urls];
    const worker = async () => {
        for (let url = queue.shift(); url; url = queue.shift()) {
            // Failures are fine: those pages just need a connection
            await fetch(url).catch(() => undefined);
        }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
}

async function warmCaches() {
    await controlled();

    // Code and data this page loaded before the worker was in control
    const loaded = performance.getEntriesByType('resource')
        .map(entry => entry.name)
        .filter(url => url.startsWith(location.origin));

    // The cookbook, unit tables and recipe photos, listed by the static build
    let listed: string[] = [];
    try {
        const offline = await fetch(staticApiUrl('/vlog/offline')).then(r => r.json());
        listed = [
            ...offline.api.map((endpoint: string) => encodeURI(staticApiUrl(endpoint))),
            ...offline.uploads.map((path: string) => encodeURI(recipeAPI.imagePath(path))),
        ];
    } catch {
        return;
    }

    await fetchAll([...new Set([...loaded, ...listed])]);
    markWarmed();
}

export function setupOffline() {
    if (!('serviceWorker' in navigator)) return;
    registerSW({ immediate: true });
    if (Date.now() - lastWarmed() > DAY) {
        warmCaches();
    }
}
