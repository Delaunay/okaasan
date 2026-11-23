// Shared definitions for the vlog companion blog (see server/articles/vlog.py)
import type { Article, ArticleBlock } from '../services/type';
import type { ArticleDef, BlockDef } from '../components/article/base';

export interface Sport {
    key: string;        // Garmin activity_type
    label: string;      // one activity
    plural: string;     // summary page
    color: string;
    // Runners read pace (min/km), cyclists read speed (km/h)
    speed: "pace" | "speed";
}

// Adding cycling is one line here
export const SPORTS: Sport[] = [
    { key: "running", label: "Run", plural: "Runs", color: "blue", speed: "pace" },
];

export interface ActivityType {
    key: string;
    label: string;
    color: string;
}

export const ACTIVITY_TYPES: ActivityType[] = [
    ...SPORTS.map(s => ({ key: s.key, label: s.label, color: s.color })),
    { key: "cooking", label: "Cooking", color: "orange" },
];

export function activityType(key?: string | null): ActivityType | undefined {
    return ACTIVITY_TYPES.find(t => t.key === key);
}

export function sportOf(key?: string | null): Sport | undefined {
    return SPORTS.find(s => s.key === key);
}

export interface SportStats {
    garmin_id: number;
    activity_type: string;
    start_time: string | null;
    duration_s: number | null;
    distance_m: number | null;
    calories: number | null;
    avg_hr: number | null;
    max_hr: number | null;
    elevation_gain_m: number | null;
    steps: number | null;
}

export interface RecipeInfo {
    id: number;
    title: string;
    image: string | null;
    servings: number | null;
    calories: { per_serving: number; partial: boolean } | null;
}

export interface ActivitySummary {
    id: number;
    title: string;
    type: string | null;
    date: string | null;
    youtube: string | null;
    weight: number | null;
    tags: string[];
    public: boolean;
    sport: SportStats | null;
    recipe: RecipeInfo | null;
}

export interface ActivityDetail extends ActivitySummary {
    // [seconds since start, bpm]
    heart_rate: Array<[number, number]>;
}

/** 2462 -> "41:02", 4000 -> "1:06:40" */
export function formatDuration(seconds?: number | null): string {
    if (!seconds) return "";
    const s = Math.round(seconds);
    const pad = (n: number) => String(n).padStart(2, "0");
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function formatDistance(meters?: number | null): string {
    return meters ? `${(meters / 1000).toFixed(2)} km` : "";
}

/** seconds per km, or null when it can't be computed */
export function paceOf(stats: SportStats): number | null {
    if (!stats.duration_s || !stats.distance_m) return null;
    return stats.duration_s / (stats.distance_m / 1000);
}

export function formatPace(secondsPerKm?: number | null): string {
    return secondsPerKm ? `${formatDuration(secondsPerKm)} /km` : "";
}

export function speedOf(stats: SportStats): number | null {
    if (!stats.duration_s || !stats.distance_m) return null;
    return (stats.distance_m / 1000) / (stats.duration_s / 3600);
}

export function formatSpeed(stats: SportStats, sport?: Sport): string {
    if (sport?.speed === "speed") {
        const speed = speedOf(stats);
        return speed ? `${speed.toFixed(1)} km/h` : "";
    }
    return formatPace(paceOf(stats));
}

/** Accepts a bare id or any of the usual youtube.com / youtu.be URLs */
export function youtubeId(value?: string | null): string | null {
    if (!value) return null;
    const text = value.trim();
    if (/^[\w-]{11}$/.test(text)) return text;
    try {
        const url = new URL(text);
        if (url.hostname.endsWith("youtu.be")) return url.pathname.slice(1) || null;
        if (url.searchParams.get("v")) return url.searchParams.get("v");
        const match = url.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{11})/);
        return match ? match[1] : null;
    } catch {
        return null;
    }
}

export function youtubeEmbedUrl(id: string): string {
    return `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
}

function toBlockDefs(blocks: ArticleBlock[]): BlockDef[] {
    return blocks.map((block, i) => ({
        id: block.id || 0,
        page_id: block.page_id || 0,
        parent_id: block.parent_id,
        sequence: block.sequence ?? i,
        kind: block.kind || 'text',
        data: block.data || {},
        extension: block.extension || {},
        children: block.children ? toBlockDefs(block.children) : [],
    }));
}

export function toArticleDef(article: Article): ArticleDef {
    return {
        id: article.id || 0,
        root_id: article.root_id || article.id || 0,
        parent_id: article.parent_id,
        title: article.title || 'Untitled',
        namespace: article.namespace || '',
        tags: article.tags || [],
        extension: article.extension || {},
        public: article.public ?? false,
        article_kind: article.article_kind ?? '',
        sequence: 0,
        blocks: toBlockDefs(article.blocks || []),
        orphans: [],
        children: [],
    };
}
