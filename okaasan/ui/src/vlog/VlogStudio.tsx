// Vlog Studio: the vlog as readers will see it, plus drafts and editing.
// Mounted in okaasan at /#/vlog-studio (App.tsx, a HashRouter), on the live API, in the
// vlog's own theme rather than okaasan's layout.
//
//   /vlog-studio               feed, drafts included
//   /vlog-studio/new           new post
//   /vlog-studio/activity/:id  the post with its edit panel; the body is editable in place
import React, { useEffect, useState } from 'react';
import { Route, Link, useNavigate } from 'react-router-dom';
import { Box, Flex, Heading, Text } from '@chakra-ui/react';
import { VegaProvider } from '../contexts/VegaContext';
import { recipeAPI } from '../services/api';
import type { Article } from '../services/type';
import { VlogSettings } from './VlogSettings';
import type { ActivityDetail } from './vlog';
import { Loading, Muted, Shell, VlogModeProvider, VlogRoutes, refreshActivities, useLoad, useVlogTo } from './pages';

export const STUDIO_BASE = "/vlog-studio";

type SaveState = "idle" | "saving" | "saved" | "error";

const SaveStatus: React.FC<{ state: SaveState }> = ({ state }) => {
    if (state === "saving") return <Muted>Saving…</Muted>;
    if (state === "saved") return <Muted>Saved</Muted>;
    if (state === "error") return <Text className="vlog-error">Could not save</Text>;
    return null;
};

/** Above each post: what the post is, its links and whether it is published */
const EditPanel: React.FC<{ activity: ActivityDetail; onSaved: () => void }> = ({ activity, onSaved }) => {
    const loaded = useLoad<Article>(() => recipeAPI.getArticle(activity.id), [activity.id]);
    const [article, setArticle] = useState<Article | null>(null);
    const [title, setTitle] = useState("");
    const [state, setState] = useState<SaveState>("idle");

    useEffect(() => {
        if (!loaded) return;
        setArticle(loaded);
        setTitle(loaded.title ?? "");
    }, [loaded]);

    if (!article) return <Box className="vlog-panel" mb={8}><Loading /></Box>;

    const save = async (patch: Partial<Article>) => {
        setArticle(a => ({ ...a!, ...patch }));
        setState("saving");
        try {
            await recipeAPI.updateArticle(activity.id, patch);
            setState("saved");
            onSaved();
        } catch {
            setState("error");
        }
    };

    return (
        <Box className="vlog-panel" mb={8}>
            <Flex justify="space-between" align="center" gap={3} wrap="wrap">
                <Heading size="sm">Post settings</Heading>
                <Flex gap={3} align="center">
                    <SaveStatus state={state} />
                    <Link className="vlog-link" to={`/article?id=${activity.id}`}><Text fontSize="sm">Open in okaasan</Text></Link>
                    <button
                        className="vlog-button"
                        data-variant={article.public ? undefined : "primary"}
                        onClick={() => save({ public: !article.public })}
                    >
                        {article.public ? "Unpublish" : "Publish"}
                    </button>
                </Flex>
            </Flex>

            <Box mt={3}>
                <Text fontSize="sm" mb={1}>Title</Text>
                <input
                    className="vlog-input"
                    value={title}
                    maxLength={50}
                    onChange={e => setTitle(e.target.value)}
                    onBlur={() => title !== (article.title ?? "") && save({ title })}
                />
            </Box>
            <VlogSettings
                extension={article.extension}
                onChange={patch => save({ extension: { ...(article.extension ?? {}), ...patch } })}
            />
            <Box mt={4}>
                <Muted>
                    {article.public
                        ? "Published: it goes on the site at the next build (okaasan static --site vlog)."
                        : "Draft: only visible here."}
                    {" "}Write the post's text below the video, it saves as you type.
                </Muted>
            </Box>
        </Box>
    );
};

function today(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Everything a post needs in one form; it is created as a draft */
const NewPost: React.FC = () => {
    const to = useVlogTo();
    const navigate = useNavigate();
    const [title, setTitle] = useState("");
    const [extension, setExtension] = useState<Record<string, any>>({ type: "running", date: today() });
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const create = async () => {
        setBusy(true);
        setError(null);
        try {
            const post = await recipeAPI.createVlogActivity({ title: title.trim() || "Untitled", ...extension });
            refreshActivities();
            navigate(to(`/activity/${post.id}`));
        } catch (e: any) {
            setError(e?.message || "Could not create the post");
            setBusy(false);
        }
    };

    return (
        <>
            <Heading size="2xl" mb={4}>New post</Heading>
            <Box className="vlog-panel">
                <Text fontSize="sm" mb={1}>Title</Text>
                <input className="vlog-input" value={title} maxLength={50} autoFocus onChange={e => setTitle(e.target.value)} />
                <VlogSettings extension={extension} onChange={patch => setExtension(ext => ({ ...ext, ...patch }))} />
                <Flex mt={5} gap={3} align="center">
                    <button className="vlog-button" data-variant="primary" disabled={busy} onClick={create}>Create draft</button>
                    <Link to={to("/")} className="vlog-link"><Text fontSize="sm">Cancel</Text></Link>
                    {error && <Text className="vlog-error">{error}</Text>}
                </Flex>
            </Box>
        </>
    );
};

const StudioBar: React.FC = () => (
    <Box className="vlog-studio-bar">
        <Flex maxW="900px" mx="auto" px={4} py={2} gap={3} align="center" wrap="wrap">
            <Text fontWeight="semibold">Vlog Studio</Text>
            <Text>Preview with drafts. Readers see published posts after the next build.</Text>
            <Link to="/" style={{ marginLeft: "auto", textDecoration: "underline" }}>Back to okaasan</Link>
        </Flex>
    </Box>
);

const NewPostButton: React.FC = () => {
    const to = useVlogTo();
    return <Link to={to("/new")} className="vlog-button" data-variant="primary">+ New post</Link>;
};

const VlogStudio: React.FC = () => (
    <VegaProvider>
        <VlogModeProvider value={{ studio: true, base: STUDIO_BASE, editPanel: EditPanel }}>
            <Shell top={<StudioBar />} navExtra={<NewPostButton />}>
                <VlogRoutes>
                    <Route path="new" element={<NewPost />} />
                </VlogRoutes>
            </Shell>
        </VlogModeProvider>
    </VegaProvider>
);

export default VlogStudio;
