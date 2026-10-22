// Shared definitions for the vlog companion blog (see server/articles/vlog.py)
import type { Article, ArticleBlock } from '../services/type';
import type { ArticleDef, BlockDef } from '../components/article/base';

export interface Topic {
    key: string;
    label: string;
    color: string;
}

export const TOPICS: Topic[] = [
    { key: "projects",  label: "Projects",  color: "blue" },
    { key: "languages", label: "Languages", color: "purple" },
    { key: "cooking",   label: "Cooking",   color: "orange" },
    { key: "fitness",   label: "Fitness",   color: "green" },
];

export function topicOf(key?: string | null): Topic | undefined {
    return TOPICS.find(t => t.key === key);
}

export interface EpisodeRef {
    id: number;
    title: string;
    date: string | null;
}

export interface ChapterSummary {
    id: number;
    title: string;
    tags: string[];
    topic: string | null;
    start: number | null;
    end: number | null;
    episode: EpisodeRef;
}

export interface EpisodeSummary extends EpisodeRef {
    youtube: string | null;
    tags: string[];
    chapters: ChapterSummary[];
}

/** "1:02:03", "12:34" or "754" -> seconds */
export function parseTimestamp(value: string): number | null {
    const text = value.trim();
    if (!text) return null;
    const parts = text.split(":").map(Number);
    if (parts.some(p => isNaN(p) || p < 0)) return null;
    return parts.reduce((total, part) => total * 60 + part, 0);
}

/** seconds -> "12:34" or "1:02:03" (the format YouTube chapters use) */
export function formatTimestamp(seconds?: number | null): string {
    if (seconds === null || seconds === undefined) return "";
    const s = Math.floor(seconds % 60);
    const m = Math.floor(seconds / 60) % 60;
    const h = Math.floor(seconds / 3600);
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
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

export function youtubeEmbedUrl(id: string, start?: number | null, end?: number | null): string {
    const params = new URLSearchParams({ rel: "0" });
    if (start) params.set("start", String(Math.floor(start)));
    if (end) params.set("end", String(Math.floor(end)));
    return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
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
