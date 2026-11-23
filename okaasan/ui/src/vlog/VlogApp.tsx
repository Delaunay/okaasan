// Standalone site for the vlog companion blog, built with VITE_SITE=vlog
// (okaasan static --site vlog). Read-only: posts are written in the Vlog
// Studio (VlogStudio.tsx, /vlog-studio in okaasan). The pages are in pages.tsx.
import React, { useEffect, useState } from 'react';
import { HashRouter as Router } from 'react-router-dom';
import { ChakraProvider, createSystem, defaultConfig, Box } from '@chakra-ui/react';
import { ColorModeProvider } from "@/components/ui/color-mode";
import { VegaProvider } from '../contexts/VegaContext';
import { setupOffline } from './offline';
import { Muted, Shell, VlogModeProvider, VlogRoutes } from './pages';

const system = createSystem(defaultConfig);

setupOffline();

/** The browser's install prompt, when it offers one (Chrome, Edge, Android) */
function useInstallPrompt(): (() => void) | null {
    const [event, setEvent] = useState<any>(null);
    useEffect(() => {
        const offer = (e: Event) => {
            e.preventDefault();
            setEvent(e);
        };
        const installed = () => setEvent(null);
        window.addEventListener('beforeinstallprompt', offer);
        window.addEventListener('appinstalled', installed);
        return () => {
            window.removeEventListener('beforeinstallprompt', offer);
            window.removeEventListener('appinstalled', installed);
        };
    }, []);
    if (!event) return null;
    return () => {
        event.prompt();
        setEvent(null);
    };
}

// Safari never offers to install: say how, unless already installed
const IOS_HINT = /iPhone|iPad|iPod/.test(navigator.userAgent)
    && !(navigator as any).standalone
    && !window.matchMedia('(display-mode: standalone)').matches;

function useOnline(): boolean {
    const [online, setOnline] = useState(navigator.onLine);
    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);
    return online;
}

const OfflineBanner: React.FC = () => {
    const online = useOnline();
    if (online) return null;
    return (
        <Box mb={6} className="vlog-banner">
            You're offline. Recipes and posts you've opened still work; videos need a connection.
        </Box>
    );
};

const PublicSite: React.FC = () => {
    const install = useInstallPrompt();
    return (
        <Shell navExtra={install && <button className="vlog-button" onClick={install}>Install app</button>}>
            <OfflineBanner />
            <VlogRoutes />
            {IOS_HINT && (
                <Box mt={12}><Muted>Use it like an app: tap Share, then “Add to Home Screen”.</Muted></Box>
            )}
        </Shell>
    );
};

const VlogApp: React.FC = () => (
    <ChakraProvider value={system}>
        <ColorModeProvider>
            <VegaProvider>
                <VlogModeProvider value={{ studio: false, base: "" }}>
                    <Router>
                        <PublicSite />
                    </Router>
                </VlogModeProvider>
            </VegaProvider>
        </ColorModeProvider>
    </ChakraProvider>
);

export default VlogApp;
