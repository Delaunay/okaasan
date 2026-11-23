// The vlog's pages, shared by the public site (VlogApp, read-only) and the
// Vlog Studio inside okaasan (VlogStudio: drafts, editing, new posts).
//
// Styling: colours only come from the --vlog-* variables of vlog.css, through
// its classes or var(--vlog-...). Don't use Chakra colour props here.
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Routes, Route, Link, NavLink, useParams } from 'react-router-dom';
import { Box, Flex, Grid, Heading, Image, Spinner, Stack, Table, Text } from '@chakra-ui/react';
import { ColorModeButton } from '@/components/ui/color-mode';
import { recipeAPI } from '../services/api';
import Article from '../components/article/article';
import { RecipeCard } from '../components/article/blocks/recipe';
import type { ArticleDef } from '../components/article/base';
import { HeartRateChart, TrendChart, TrendPoint } from './charts';
import {
    ActivityDetail, ActivitySummary, RecipeInfo, SPORTS, Sport, activityType, formatDistance, formatDuration,
    formatSpeed, paceOf, speedOf, sportOf, toArticleDef, youtubeEmbedUrl, youtubeId,
} from './vlog';
import './vlog.css';

export const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || "Vlog";

// ---- Public site or studio ------------------------------------------------

export interface VlogMode {
    /** Studio: drafts are listed, posts are editable */
    studio: boolean;
    /** Where the vlog's routes are mounted: "" for the public site */
    base: string;
    /** Studio: the edit panel shown above a post */
    editPanel?: React.FC<{ activity: ActivityDetail; onSaved: () => void }>;
}

const ModeContext = createContext<VlogMode>({ studio: false, base: "" });
export const VlogModeProvider = ModeContext.Provider;
export const useVlogMode = () => useContext(ModeContext);

/** Path inside the vlog, e.g. to("/cookbook") */
export function useVlogTo(): (path: string) => string {
    const { base } = useVlogMode();
    return (path: string) => (base && path === "/" ? base : base + path);
}

// ---- Data -----------------------------------------------------------------

// The index is one small file: fetch it once and share it between pages.
// The studio refreshes it after each change.
let activitiesPromise: Promise<ActivitySummary[]> | null = null;
const activitiesListeners = new Set<() => void>();

export function refreshActivities() {
    activitiesPromise = null;
    activitiesListeners.forEach(listener => listener());
}

export function useActivities(): ActivitySummary[] | null {
    const [activities, setActivities] = useState<ActivitySummary[] | null>(null);
    const [version, setVersion] = useState(0);
    useEffect(() => {
        const listener = () => setVersion(v => v + 1);
        activitiesListeners.add(listener);
        return () => { activitiesListeners.delete(listener); };
    }, []);
    useEffect(() => {
        let live = true;
        activitiesPromise ??= recipeAPI.getVlogActivities();
        activitiesPromise.then(a => live && setActivities(a)).catch(() => live && setActivities([]));
        return () => { live = false; };
    }, [version]);
    return activities;
}

export function useLoad<T>(load: () => Promise<T>, deps: any[]): T | null {
    const [value, setValue] = useState<T | null>(null);
    useEffect(() => {
        let live = true;
        setValue(null);
        load().then(v => live && setValue(v));
        return () => { live = false; };
    }, deps);
    return value;
}

// ---- Small pieces ---------------------------------------------------------

export const Loading = () => <Flex justify="center" py={16}><Spinner size="lg" color="var(--vlog-accent)" /></Flex>;

export const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Text fontSize="sm" className="vlog-muted">{children}</Text>
);

/** kind: an activity type ("running", "cooking"), "new" or "draft" */
export const Badge: React.FC<{ kind: string; children: React.ReactNode }> = ({ kind, children }) => (
    <span className="vlog-badge" data-kind={kind}>{children}</span>
);

const TypeBadge: React.FC<{ type?: string | null }> = ({ type }) => {
    const t = activityType(type);
    if (!t) return null;
    return <Badge kind={t.key}>{t.label}</Badge>;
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
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", borderRadius: "var(--vlog-radius)" }}
            />
        </Box>
    );
};

const Thumbnail: React.FC<{ video?: string | null; fallback?: string | null }> = ({ video, fallback }) => {
    const id = youtubeId(video);
    const src = id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : fallback ? recipeAPI.imagePath(fallback) : null;
    if (!src) {
        return <Box width={{ base: "100%", sm: "200px" }} aspectRatio={16 / 9} flexShrink={0} bg="var(--vlog-surface)" borderRadius="var(--vlog-radius-sm)" />;
    }
    return <Image src={src} alt="" width={{ base: "100%", sm: "200px" }} aspectRatio={16 / 9} objectFit="cover" borderRadius="var(--vlog-radius-sm)" flexShrink={0} />;
};

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
    <Box className="vlog-stat">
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
// a wall of "New". Not used in the studio.
const SEEN_KEY = 'vlog:seen';
let sessionNewIds: Set<number> | null = null;

function useNewIds(): Set<number> {
    const { studio } = useVlogMode();
    const activities = useActivities();
    return useMemo(() => {
        if (studio || !activities) return new Set<number>();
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
    }, [activities, studio]);
}

export const ActivityRow: React.FC<{ activity: ActivitySummary; isNew?: boolean }> = ({ activity, isNew }) => {
    const to = useVlogTo();
    return (
        <Flex gap={4} direction={{ base: "column", sm: "row" }} className="vlog-row" asChild>
            <Link to={to(`/activity/${activity.id}`)}>
                <Thumbnail video={activity.youtube} fallback={activity.recipe?.image} />
                <Box flex="1" minW="0">
                    <Flex gap={2} align="center" wrap="wrap">
                        <Muted>{activity.date}</Muted>
                        <TypeBadge type={activity.type} />
                        {!activity.public && <Badge kind="draft">Draft</Badge>}
                        {isNew && <Badge kind="new">New</Badge>}
                    </Flex>
                    <Heading size="md" my={1}>{activity.title}</Heading>
                    <Muted>{oneLine(activity)}</Muted>
                </Box>
            </Link>
        </Flex>
    );
};

// ---- Pages ----------------------------------------------------------------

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
                {recipe.calories.partial && <Text as="span" fontSize="xs" fontWeight="normal" className="vlog-muted"> (some ingredients not counted)</Text>}
            </>}
        />
    );
};

const CookingPanel: React.FC<{ recipe: RecipeInfo }> = ({ recipe }) => {
    const to = useVlogTo();
    return (
        <>
            {recipe.calories && <StatGrid><Calories recipe={recipe} /></StatGrid>}
            <Box mb={8}>
                <RecipeCard recipeId={recipe.id} />
                <Box mt={2}><Link className="vlog-link" to={to(`/cookbook/${recipe.id}`)}><Text fontSize="sm">In the cookbook →</Text></Link></Box>
            </Box>
        </>
    );
};

const ActivityPage: React.FC = () => {
    const { studio, editPanel: EditPanel } = useVlogMode();
    const id = Number(useParams().id);
    // Bumped by the studio's edit panel: reload the stats, keep the body
    // editor as it is (it saves on its own)
    const [version, setVersion] = useState(0);
    const activity = useLoad(() => recipeAPI.getVlogActivity(id), [id, version]);
    const article = useLoad<ArticleDef>(() => recipeAPI.getArticle(id).then(toArticleDef), [id]);

    if (!activity || !article) return <Loading />;
    return (
        <>
            {EditPanel && <EditPanel activity={activity} onSaved={() => { setVersion(v => v + 1); refreshActivities(); }} />}
            <Flex gap={2} align="center" wrap="wrap">
                <Muted>{activity.date}</Muted>
                <TypeBadge type={activity.type} />
                {!activity.public && <Badge kind="draft">Draft</Badge>}
            </Flex>
            <Heading size="2xl" mt={1} mb={4}>{activity.title}</Heading>
            <YouTube video={activity.youtube} />
            {activity.sport && <SportPanel activity={activity} />}
            {activity.recipe && <CookingPanel recipe={activity.recipe} />}
            <Article
                key={id}
                article={article}
                options={{ readonly: !studio, hideTitle: true, hideSidePanel: true }}
            />
        </>
    );
};

/** Everything about one sport: totals, progress over time, every session */
const SportPage: React.FC = () => {
    const to = useVlogTo();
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
                        <Heading size="sm" mb={2}>{title} <Text as="span" fontWeight="normal" className="vlog-muted">({unit})</Text></Heading>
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
                            <Table.Cell><Link className="vlog-link" to={to(`/activity/${a.id}`)}>{a.title}</Link></Table.Cell>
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
    const to = useVlogTo();
    const cookbook = useCookbook();
    if (!cookbook) return <Loading />;
    return (
        <>
            <Heading size="2xl" mb={4}>Cookbook</Heading>
            {cookbook.length === 0 && <Muted>Nothing cooked yet.</Muted>}
            <Grid templateColumns="repeat(auto-fill, minmax(220px, 1fr))" gap={5}>
                {cookbook.map(({ recipe, activities }) => (
                    <Link key={recipe.id} to={to(`/cookbook/${recipe.id}`)}>
                        <Box className="vlog-card" overflow="hidden" height="100%">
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
    const to = useVlogTo();
    const id = Number(useParams().recipeId);
    const cookbook = useCookbook();
    if (!cookbook) return <Loading />;
    const entry = cookbook.find(e => e.recipe.id === id);
    if (!entry) return <Muted>Recipe not found.</Muted>;

    return (
        <>
            <Link className="vlog-link" to={to("/cookbook")}><Text fontSize="sm">← Cookbook</Text></Link>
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

// ---- Frame ----------------------------------------------------------------

export const Nav: React.FC<{ extra?: React.ReactNode }> = ({ extra }) => {
    const to = useVlogTo();
    const newCount = useNewIds().size;
    const links: Array<[string, string]> = [
        ["/", newCount ? `Activities (${newCount} new)` : "Activities"],
        ...SPORTS.map(s => [`/sport/${s.key}`, s.plural] as [string, string]),
        ["/cookbook", "Cookbook"],
    ];
    return (
        <Flex gap={5} mb={8} wrap="wrap" align="center">
            {links.map(([path, label]) => (
                <NavLink key={path} to={to(path)} end={path === "/"} className="vlog-nav-link">
                    {label}
                </NavLink>
            ))}
            <Flex ml="auto" gap={2} align="center">
                {extra}
                <ColorModeButton color="var(--vlog-text-muted)" />
            </Flex>
        </Flex>
    );
};

/**
 * The page frame. Also puts the theme on <body> while mounted, so the page
 * background and Chakra's portals (tooltips, menus) use the vlog palette.
 */
export const Shell: React.FC<{ top?: React.ReactNode; navExtra?: React.ReactNode; children: React.ReactNode }> = ({ top, navExtra, children }) => {
    useEffect(() => {
        document.body.classList.add('vlog');
        return () => document.body.classList.remove('vlog');
    }, []);
    const to = useVlogTo();
    return (
        <Box className="vlog">
            {top}
            <Box maxW="900px" mx="auto" px={4} py={{ base: 4, md: 8 }} minW="0" overflowX="hidden">
                <Heading size="2xl" mb={3}><Link to={to("/")}>{SITE_TITLE}</Link></Heading>
                <Nav extra={navExtra} />
                {children}
            </Box>
        </Box>
    );
};

/** The vlog's routes, relative so they work at the root and under /vlog-studio */
export const VlogRoutes: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
    <Routes>
        <Route index element={<Feed />} />
        <Route path="activity/:id" element={<ActivityPage />} />
        <Route path="sport/:sport" element={<SportPage />} />
        <Route path="cookbook" element={<Cookbook />} />
        <Route path="cookbook/:recipeId" element={<CookbookRecipe />} />
        {children}
    </Routes>
);
