// Standalone site for the vlog companion blog, built with VITE_SITE=vlog
// (okaasan static --site vlog). Read-only: activities are written in okaasan.
import React, { useEffect, useMemo, useState } from 'react';
import { HashRouter as Router, Routes, Route, Link, NavLink, useParams } from 'react-router-dom';
import {
    ChakraProvider, createSystem, defaultConfig, Badge, Box, Button, Flex, Grid, Heading, Image, Spinner, Stack, Table, Text,
} from '@chakra-ui/react';
import { ColorModeProvider } from "@/components/ui/color-mode";
import { VegaProvider } from '../contexts/VegaContext';
import { recipeAPI } from '../services/api';
import Article from '../components/article/article';
import { RecipeCard } from '../components/article/blocks/recipe';
import type { ArticleDef } from '../components/article/base';
import { HeartRateChart, TrendChart, TrendPoint } from './charts';
import { setupOffline } from './offline';
import {
    ActivityDetail, ActivitySummary, RecipeInfo, SPORTS, Sport, activityType, formatDistance, formatDuration,
    formatSpeed, paceOf, speedOf, sportOf, toArticleDef, youtubeEmbedUrl, youtubeId,
} from './vlog';

const system = createSystem(defaultConfig);
const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || "Vlog";

setupOffline();

// The index is one small file, fetch it once for every page
let activitiesPromise: Promise<ActivitySummary[]> | null = null;
function useActivities(): ActivitySummary[] | null {
    const [activities, setActivities] = useState<ActivitySummary[] | null>(null);
    useEffect(() => {
        activitiesPromise ??= recipeAPI.getVlogActivities();
        activitiesPromise.then(setActivities).catch(() => setActivities([]));
    }, []);
    return activities;
}

function useLoad<T>(load: () => Promise<T>, deps: any[]): T | null {
    const [value, setValue] = useState<T | null>(null);
    useEffect(() => {
        setValue(null);
        load().then(setValue);
    }, deps);
    return value;
}

const Loading = () => <Flex justify="center" py={16}><Spinner size="lg" /></Flex>;
const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Text fontSize="sm" color="var(--muted-text)">{children}</Text>
);

const TypeBadge: React.FC<{ type?: string | null }> = ({ type }) => {
    const t = activityType(type);
    if (!t) return null;
    return <Badge colorPalette={t.color} variant="subtle">{t.label}</Badge>;
};

const YouTube: React.FC<{ video?: string | null }> = ({ video }) => {
    const id = youtubeId(video);
    if (!id) return null;
    return (
        <Box position="relative" width="100%" paddingBottom="56.25%" mb={6}>
            <iframe
                src={youtubeEmbedUrl(id)}
                title="YouTube video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", borderRadius: "8px" }}
            />
        </Box>
    );
};

const Thumbnail: React.FC<{ video?: string | null; fallback?: string | null }> = ({ video, fallback }) => {
    const id = youtubeId(video);
    const src = id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : fallback ? recipeAPI.imagePath(fallback) : null;
    if (!src) return null;
    return <Image src={src} alt="" width={{ base: "100%", sm: "200px" }} aspectRatio={16 / 9} objectFit="cover" borderRadius="md" flexShrink={0} />;
};

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
    <Box border="1px solid" borderColor="var(--border-color)" borderRadius="md" px={3} py={2}>
        <Muted>{label}</Muted>
        <Text fontSize="xl" fontWeight="semibold">{value}</Text>
    </Box>
);

const StatGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Grid templateColumns="repeat(auto-fill, minmax(140px, 1fr))" gap={3} mb={6}>{children}</Grid>
);

function oneLine(activity: ActivitySummary): string {
    if (activity.sport) {
        const sport = sportOf(activity.type);
        return [formatDistance(activity.sport.distance_m), formatDuration(activity.sport.duration_s), formatSpeed(activity.sport, sport)]
            .filter(Boolean).join(" · ");
    }
    if (activity.recipe) return activity.recipe.title;
    return "";
}

// Posts published since the reader's last visit, worked out once per visit.
// A first visit marks everything as read, so a new reader isn't greeted by
// a wall of "New".
const SEEN_KEY = 'vlog:seen';
let sessionNewIds: Set<number> | null = null;

function useNewIds(): Set<number> {
    const activities = useActivities();
    return useMemo(() => {
        if (!activities) return new Set<number>();
        if (sessionNewIds === null) {
            const ids = activities.map(a => a.id);
            let seen: number[] | null = null;
            try {
                const stored = localStorage.getItem(SEEN_KEY);
                seen = stored ? JSON.parse(stored) : null;
                localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
            } catch { /* no storage: nothing is ever new */ }
            sessionNewIds = new Set(seen ? ids.filter(id => !seen!.includes(id)) : []);
        }
        return sessionNewIds;
    }, [activities]);
}

const ActivityRow: React.FC<{ activity: ActivitySummary; isNew?: boolean }> = ({ activity, isNew }) => (
    <Flex gap={4} direction={{ base: "column", sm: "row" }} asChild>
        <Link to={`/activity/${activity.id}`}>
            <Thumbnail video={activity.youtube} fallback={activity.recipe?.image} />
            <Box flex="1" minW="0">
                <Flex gap={2} align="center">
                    <Muted>{activity.date}</Muted>
                    <TypeBadge type={activity.type} />
                    {isNew && <Badge colorPalette="blue" variant="solid">New</Badge>}
                </Flex>
                <Heading size="md" my={1}>{activity.title}</Heading>
                <Muted>{oneLine(activity)}</Muted>
            </Box>
        </Link>
    </Flex>
);

const Feed: React.FC = () => {
    const activities = useActivities();
    const newIds = useNewIds();
    if (!activities) return <Loading />;
    if (activities.length === 0) return <Muted>Nothing here yet.</Muted>;
    return (
        <Stack gap={6}>
            {activities.map(a => <ActivityRow key={a.id} activity={a} isNew={newIds.has(a.id)} />)}
        </Stack>
    );
};

const SportPanel: React.FC<{ activity: ActivityDetail }> = ({ activity }) => {
    const stats = activity.sport;
    const sport = sportOf(activity.type);
    return (
        <>
            {stats && (
                <StatGrid>
                    <Stat label="Distance" value={formatDistance(stats.distance_m)} />
                    <Stat label="Time" value={formatDuration(stats.duration_s)} />
                    <Stat label={sport?.speed === "speed" ? "Speed" : "Pace"} value={formatSpeed(stats, sport)} />
                    {stats.avg_hr && <Stat label="Avg heart rate" value={`${Math.round(stats.avg_hr)} bpm`} />}
                    {stats.calories && <Stat label="Calories" value={`${Math.round(stats.calories)} kcal`} />}
                    {stats.elevation_gain_m && <Stat label="Elevation" value={`${Math.round(stats.elevation_gain_m)} m`} />}
                    {activity.weight && <Stat label="Weight" value={`${activity.weight} kg`} />}
                </StatGrid>
            )}
            {activity.heart_rate.length > 1 && (
                <Box mb={8}>
                    <Heading size="sm" mb={2}>Heart rate</Heading>
                    <HeartRateChart samples={activity.heart_rate} />
                </Box>
            )}
        </>
    );
};

const Calories: React.FC<{ recipe: RecipeInfo }> = ({ recipe }) => {
    if (!recipe.calories) return null;
    return (
        <Stat
            label="Calories per serving"
            value={<>
                {recipe.calories.partial ? "≥ " : "≈ "}{recipe.calories.per_serving} kcal
                {recipe.calories.partial && <Text as="span" fontSize="xs" fontWeight="normal" color="var(--muted-text)"> (some ingredients not counted)</Text>}
            </>}
        />
    );
};

const CookingPanel: React.FC<{ recipe: RecipeInfo }> = ({ recipe }) => (
    <>
        {recipe.calories && <StatGrid><Calories recipe={recipe} /></StatGrid>}
        <Box mb={8}>
            <RecipeCard recipeId={recipe.id} />
            <Box mt={2}><Link to={`/cookbook/${recipe.id}`}><Muted>In the cookbook →</Muted></Link></Box>
        </Box>
    </>
);

const ActivityPage: React.FC = () => {
    const id = Number(useParams().id);
    const activity = useLoad(() => recipeAPI.getVlogActivity(id), [id]);
    const article = useLoad<ArticleDef>(() => recipeAPI.getArticle(id).then(toArticleDef), [id]);

    if (!activity || !article) return <Loading />;
    return (
        <>
            <Flex gap={2} align="center"><Muted>{activity.date}</Muted><TypeBadge type={activity.type} /></Flex>
            <Heading size="2xl" mt={1} mb={4}>{activity.title}</Heading>
            <YouTube video={activity.youtube} />
            {activity.sport && <SportPanel activity={activity} />}
            {activity.recipe && <CookingPanel recipe={activity.recipe} />}
            <Article key={id} article={article} options={{ readonly: true, hideTitle: true }} />
        </>
    );
};

/** Everything about one sport: totals, progress over time, every session */
const SportPage: React.FC = () => {
    const sport = sportOf(useParams().sport) as Sport;
    const activities = useActivities();

    const sessions = useMemo(
        () => (activities ?? []).filter(a => a.type === sport?.key && a.sport).reverse(),
        [activities, sport],
    );

    if (!sport) return <Muted>Unknown sport.</Muted>;
    if (!activities) return <Loading />;
    if (sessions.length === 0) return <Muted>No {sport.plural.toLowerCase()} yet.</Muted>;

    const point = (a: ActivitySummary, value: number | null | undefined, label: string): TrendPoint[] =>
        value ? [{ date: a.date ?? "", title: a.title, value, label }] : [];

    const distance = sessions.flatMap(a => point(a, a.sport!.distance_m && a.sport!.distance_m / 1000, formatDistance(a.sport!.distance_m)));
    const speed = sessions.flatMap(a => sport.speed === "pace"
        ? point(a, paceOf(a.sport!), formatSpeed(a.sport!, sport))
        : point(a, speedOf(a.sport!), formatSpeed(a.sport!, sport)));
    const heartRate = sessions.flatMap(a => point(a, a.sport!.avg_hr, `${Math.round(a.sport!.avg_hr ?? 0)} bpm`));
    const weight = sessions.flatMap(a => point(a, a.weight, `${a.weight} kg`));

    const totalDistance = sessions.reduce((sum, a) => sum + (a.sport!.distance_m ?? 0), 0);
    const totalTime = sessions.reduce((sum, a) => sum + (a.sport!.duration_s ?? 0), 0);
    const best = sport.speed === "pace"
        ? Math.min(...speed.map(p => p.value))
        : Math.max(...speed.map(p => p.value));

    const charts: Array<[string, TrendPoint[], string, boolean?]> = [
        ["Distance", distance, "km"],
        [sport.speed === "pace" ? "Pace" : "Speed", speed, sport.speed === "pace" ? "min/km" : "km/h", sport.speed === "pace"],
        ["Average heart rate", heartRate, "bpm"],
        ["Weight", weight, "kg"],
    ];

    return (
        <>
            <Heading size="2xl" mb={4}>{sport.plural}</Heading>
            <StatGrid>
                <Stat label={sport.plural} value={sessions.length} />
                <Stat label="Distance" value={formatDistance(totalDistance)} />
                <Stat label="Time" value={formatDuration(totalTime)} />
                {speed.length > 0 && <Stat label={sport.speed === "pace" ? "Best pace" : "Best speed"} value={speed.find(p => p.value === best)?.label} />}
            </StatGrid>

            {/* One chart per measure: they don't share a scale */}
            <Grid templateColumns={{ base: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" }} gap={6} mb={8}>
                {charts.filter(([, points]) => points.length > 1).map(([title, points, unit, duration]) => (
                    <Box key={title}>
                        <Heading size="sm" mb={2}>{title} <Text as="span" fontWeight="normal" color="var(--muted-text)">({unit})</Text></Heading>
                        <TrendChart points={points} unit={unit} duration={duration} />
                    </Box>
                ))}
            </Grid>

            <Table.ScrollArea>
            <Table.Root size="sm" interactive>
                <Table.Header>
                    <Table.Row>
                        <Table.ColumnHeader>Date</Table.ColumnHeader>
                        <Table.ColumnHeader>{sport.label}</Table.ColumnHeader>
                        <Table.ColumnHeader textAlign="end">Distance</Table.ColumnHeader>
                        <Table.ColumnHeader textAlign="end">Time</Table.ColumnHeader>
                        <Table.ColumnHeader textAlign="end">{sport.speed === "pace" ? "Pace" : "Speed"}</Table.ColumnHeader>
                        <Table.ColumnHeader textAlign="end">Avg HR</Table.ColumnHeader>
                        <Table.ColumnHeader textAlign="end">Weight</Table.ColumnHeader>
                    </Table.Row>
                </Table.Header>
                <Table.Body>
                    {[...sessions].reverse().map(a => (
                        <Table.Row key={a.id}>
                            <Table.Cell>{a.date}</Table.Cell>
                            <Table.Cell><Link to={`/activity/${a.id}`}>{a.title}</Link></Table.Cell>
                            <Table.Cell textAlign="end">{formatDistance(a.sport!.distance_m)}</Table.Cell>
                            <Table.Cell textAlign="end">{formatDuration(a.sport!.duration_s)}</Table.Cell>
                            <Table.Cell textAlign="end">{formatSpeed(a.sport!, sport)}</Table.Cell>
                            <Table.Cell textAlign="end">{a.sport!.avg_hr ? Math.round(a.sport!.avg_hr) : ""}</Table.Cell>
                            <Table.Cell textAlign="end">{a.weight ? `${a.weight} kg` : ""}</Table.Cell>
                        </Table.Row>
                    ))}
                </Table.Body>
            </Table.Root>
            </Table.ScrollArea>
        </>
    );
};

/** Recipes cooked on the vlog, each with the videos it appears in */
function useCookbook() {
    const activities = useActivities();
    return useMemo(() => {
        if (!activities) return null;
        const byRecipe = new Map<number, { recipe: RecipeInfo; activities: ActivitySummary[] }>();
        for (const a of activities) {
            if (!a.recipe) continue;
            const entry = byRecipe.get(a.recipe.id) ?? { recipe: a.recipe, activities: [] };
            entry.activities.push(a);
            byRecipe.set(a.recipe.id, entry);
        }
        return [...byRecipe.values()].sort((x, y) => x.recipe.title.localeCompare(y.recipe.title));
    }, [activities]);
}

const Cookbook: React.FC = () => {
    const cookbook = useCookbook();
    if (!cookbook) return <Loading />;
    return (
        <>
            <Heading size="2xl" mb={4}>Cookbook</Heading>
            {cookbook.length === 0 && <Muted>Nothing cooked yet.</Muted>}
            <Grid templateColumns="repeat(auto-fill, minmax(220px, 1fr))" gap={5}>
                {cookbook.map(({ recipe, activities }) => (
                    <Link key={recipe.id} to={`/cookbook/${recipe.id}`}>
                        <Box border="1px solid" borderColor="var(--border-color)" borderRadius="lg" overflow="hidden" height="100%">
                            {recipe.image
                                ? <Image src={recipeAPI.imagePath(recipe.image)} alt="" aspectRatio={4 / 3} objectFit="cover" width="100%" />
                                : <Thumbnail video={activities[0].youtube} />}
                            <Box p={3}>
                                <Text fontWeight="semibold">{recipe.title}</Text>
                                <Muted>
                                    {[
                                        recipe.calories && `${recipe.calories.partial ? "≥" : "≈"} ${recipe.calories.per_serving} kcal / serving`,
                                        `${activities.length} video${activities.length > 1 ? "s" : ""}`,
                                    ].filter(Boolean).join(" · ")}
                                </Muted>
                            </Box>
                        </Box>
                    </Link>
                ))}
            </Grid>
        </>
    );
};

const CookbookRecipe: React.FC = () => {
    const id = Number(useParams().recipeId);
    const cookbook = useCookbook();
    if (!cookbook) return <Loading />;
    const entry = cookbook.find(e => e.recipe.id === id);
    if (!entry) return <Muted>Recipe not found.</Muted>;

    return (
        <>
            <Link to="/cookbook"><Muted>← Cookbook</Muted></Link>
            <Box mt={4} mb={4}>
                {entry.recipe.calories && <StatGrid><Calories recipe={entry.recipe} /></StatGrid>}
                <RecipeCard recipeId={id} />
            </Box>
            <Heading size="md" mt={8} mb={4}>Videos</Heading>
            <Stack gap={6}>
                {entry.activities.map(a => <ActivityRow key={a.id} activity={a} />)}
            </Stack>
        </>
    );
};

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

const Nav: React.FC = () => {
    const newCount = useNewIds().size;
    const install = useInstallPrompt();
    const links: Array<[string, string]> = [
        ["/", newCount ? `Activities (${newCount} new)` : "Activities"],
        ...SPORTS.map(s => [`/sport/${s.key}`, s.plural] as [string, string]),
        ["/cookbook", "Cookbook"],
    ];
    return (
        <Flex gap={5} mb={8} wrap="wrap">
            {links.map(([to, label]) => (
                <NavLink key={to} to={to} end={to === "/"}>
                    {({ isActive }) => (
                        <Text fontWeight={isActive ? "semibold" : "normal"} color={isActive ? undefined : "var(--muted-text)"}>{label}</Text>
                    )}
                </NavLink>
            ))}
            {install && <Button size="xs" variant="outline" ml="auto" onClick={install}>Install app</Button>}
        </Flex>
    );
};

const OfflineBanner: React.FC = () => {
    const online = useOnline();
    if (online) return null;
    return (
        <Box mb={6} px={3} py={2} borderRadius="md" bg="var(--block-hover)">
            <Text fontSize="sm">You're offline. Recipes and posts you've opened still work; videos need a connection.</Text>
        </Box>
    );
};

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Box minH="100vh" bg="var(--card-bg)">
        <Box maxW="900px" mx="auto" px={4} py={{ base: 4, md: 8 }} minW="0" overflowX="hidden">
            <Heading size="2xl" mb={3}><Link to="/">{SITE_TITLE}</Link></Heading>
            <Nav />
            <OfflineBanner />
            {children}
            {IOS_HINT && (
                <Box mt={12}><Muted>Use it like an app: tap Share, then “Add to Home Screen”.</Muted></Box>
            )}
        </Box>
    </Box>
);

const VlogApp: React.FC = () => (
    <ChakraProvider value={system}>
        <ColorModeProvider>
            <VegaProvider>
                <Router>
                    <Shell>
                        <Routes>
                            <Route path="/" element={<Feed />} />
                            <Route path="/activity/:id" element={<ActivityPage />} />
                            <Route path="/sport/:sport" element={<SportPage />} />
                            <Route path="/cookbook" element={<Cookbook />} />
                            <Route path="/cookbook/:recipeId" element={<CookbookRecipe />} />
                        </Routes>
                    </Shell>
                </Router>
            </VegaProvider>
        </ColorModeProvider>
    </ChakraProvider>
);

export default VlogApp;
