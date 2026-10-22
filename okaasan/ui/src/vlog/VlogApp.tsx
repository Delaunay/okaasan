// Standalone site for the vlog companion blog, built with VITE_SITE=vlog
// (okaasan static --site vlog). Read-only: content is written in okaasan.
import React, { useEffect, useState } from 'react';
import { HashRouter as Router, Routes, Route, Link, useParams, useSearchParams } from 'react-router-dom';
import { ChakraProvider, createSystem, defaultConfig, Badge, Box, Flex, Heading, Image, Spinner, Stack, Text } from '@chakra-ui/react';
import { ColorModeProvider } from "@/components/ui/color-mode";
import { recipeAPI } from '../services/api';
import Article from '../components/article/article';
import type { ArticleDef } from '../components/article/base';
import {
    ChapterSummary, EpisodeSummary, TOPICS, formatTimestamp, toArticleDef, topicOf, youtubeEmbedUrl, youtubeId,
} from './vlog';

const system = createSystem(defaultConfig);
const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || "Vlog";

// The index is one small file, fetch it once for every page
let episodesPromise: Promise<EpisodeSummary[]> | null = null;
function useEpisodes(): EpisodeSummary[] | null {
    const [episodes, setEpisodes] = useState<EpisodeSummary[] | null>(null);
    useEffect(() => {
        episodesPromise ??= recipeAPI.getVlogEpisodes();
        episodesPromise.then(setEpisodes).catch(() => setEpisodes([]));
    }, []);
    return episodes;
}

function useArticle(id: number): ArticleDef | null {
    const [article, setArticle] = useState<ArticleDef | null>(null);
    useEffect(() => {
        setArticle(null);
        recipeAPI.getArticle(id).then(a => setArticle(toArticleDef(a)));
    }, [id]);
    return article;
}

const TopicBadge: React.FC<{ topic?: string | null }> = ({ topic }) => {
    const t = topicOf(topic);
    if (!t) return null;
    return <Badge colorPalette={t.color} variant="subtle">{t.label}</Badge>;
};

const YouTube: React.FC<{ video?: string | null; start?: number | null; end?: number | null }> = ({ video, start, end }) => {
    const id = youtubeId(video);
    if (!id) return null;
    return (
        <Box position="relative" width="100%" paddingBottom="56.25%" mb={6}>
            <iframe
                key={`${id}-${start}-${end}`}
                src={youtubeEmbedUrl(id, start, end)}
                title="YouTube video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", borderRadius: "8px" }}
            />
        </Box>
    );
};

const Loading = () => <Flex justify="center" py={16}><Spinner size="lg" /></Flex>;

const ChapterRow: React.FC<{ chapter: ChapterSummary; showEpisode?: boolean }> = ({ chapter, showEpisode }) => (
    <Flex as={Link} {...{ to: `/chapter/${chapter.id}` }} gap={3} align="baseline" py={1} _hover={{ textDecoration: "underline" }}>
        {chapter.start !== null && (
            <Text fontFamily="mono" fontSize="sm" color="var(--muted-text)" minW="56px">{formatTimestamp(chapter.start)}</Text>
        )}
        <Text flex="1">{chapter.title}</Text>
        {showEpisode && <Text fontSize="sm" color="var(--muted-text)">{chapter.episode.date}</Text>}
        <TopicBadge topic={chapter.topic} />
    </Flex>
);

const TopicFilter: React.FC<{ active: string | null }> = ({ active }) => {
    const chip = (key: string | null, label: string) => (
        <Link key={label} to={key ? `/?topic=${key}` : "/"}>
            <Badge size="lg" variant={active === key ? "solid" : "outline"} colorPalette={topicOf(key)?.color ?? "gray"}>
                {label}
            </Badge>
        </Link>
    );
    return (
        <Flex gap={2} wrap="wrap" mb={6}>
            {chip(null, "Everything")}
            {TOPICS.map(t => chip(t.key, t.label))}
        </Flex>
    );
};

const Home: React.FC = () => {
    const episodes = useEpisodes();
    const [params] = useSearchParams();
    const topic = params.get("topic");

    if (!episodes) return <Loading />;

    // A topic shows its chapters as standalone posts, otherwise group by day
    if (topic) {
        const chapters = episodes.flatMap(e => e.chapters).filter(c => c.topic === topic);
        return (
            <>
                <TopicFilter active={topic} />
                {chapters.length === 0 && <Text color="var(--muted-text)">Nothing here yet.</Text>}
                <Stack gap={1}>
                    {chapters.map(c => <ChapterRow key={c.id} chapter={c} showEpisode />)}
                </Stack>
            </>
        );
    }

    return (
        <>
            <TopicFilter active={null} />
            {episodes.length === 0 && <Text color="var(--muted-text)">Nothing here yet.</Text>}
            <Stack gap={8}>
                {episodes.map(episode => {
                    const id = youtubeId(episode.youtube);
                    return (
                        <Flex key={episode.id} gap={4} direction={{ base: "column", sm: "row" }}>
                            {id && (
                                <Link to={`/episode/${episode.id}`}>
                                    <Image
                                        src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`}
                                        alt=""
                                        width={{ base: "100%", sm: "240px" }}
                                        borderRadius="md"
                                    />
                                </Link>
                            )}
                            <Box flex="1" minW="0">
                                <Text fontSize="sm" color="var(--muted-text)">{episode.date}</Text>
                                <Heading size="md" mb={2}>
                                    <Link to={`/episode/${episode.id}`}>{episode.title}</Link>
                                </Heading>
                                {episode.chapters.map(c => <ChapterRow key={c.id} chapter={c} />)}
                            </Box>
                        </Flex>
                    );
                })}
            </Stack>
        </>
    );
};

const ChapterBody: React.FC<{ id: number }> = ({ id }) => {
    const article = useArticle(id);
    if (!article) return <Loading />;
    return <Article key={id} article={article} options={{ readonly: true }} />;
};

const EpisodePage: React.FC = () => {
    const id = Number(useParams().id);
    const episodes = useEpisodes();
    const intro = useArticle(id);

    if (!episodes || !intro) return <Loading />;
    const episode = episodes.find(e => e.id === id);
    if (!episode) return <Text>Episode not found.</Text>;

    return (
        <>
            <Text fontSize="sm" color="var(--muted-text)">{episode.date}</Text>
            <Article key={id} article={intro} options={{ readonly: true }} />
            <YouTube video={episode.youtube} />

            <Stack gap={1} mb={10}>
                {episode.chapters.map(c => <ChapterRow key={c.id} chapter={c} />)}
            </Stack>

            <Stack gap={12}>
                {episode.chapters.map(c => (
                    <Box key={c.id} borderTop="1px solid" borderColor="var(--border-color)" pt={6}>
                        <Flex gap={2} mb={2} align="center">
                            <TopicBadge topic={c.topic} />
                            <Link to={`/chapter/${c.id}`}>
                                <Text fontSize="sm" color="var(--muted-text)">
                                    {c.start !== null ? `Watch from ${formatTimestamp(c.start)}` : "Open"} →
                                </Text>
                            </Link>
                        </Flex>
                        <ChapterBody id={c.id} />
                    </Box>
                ))}
            </Stack>
        </>
    );
};

const ChapterPage: React.FC = () => {
    const id = Number(useParams().id);
    const episodes = useEpisodes();

    if (!episodes) return <Loading />;
    const episode = episodes.find(e => e.chapters.some(c => c.id === id));
    if (!episode) return <Text>Chapter not found.</Text>;

    const index = episode.chapters.findIndex(c => c.id === id);
    const chapter = episode.chapters[index];
    const previous = episode.chapters[index - 1];
    const next = episode.chapters[index + 1];

    return (
        <>
            <Flex gap={2} align="center" mb={4} wrap="wrap">
                <Link to={`/episode/${episode.id}`}>
                    <Text fontSize="sm" color="var(--muted-text)">← {episode.title} · {episode.date}</Text>
                </Link>
                <TopicBadge topic={chapter.topic} />
            </Flex>

            <YouTube video={episode.youtube} start={chapter.start} end={chapter.end} />
            <ChapterBody id={id} />

            <Flex justify="space-between" mt={10} gap={4}>
                <Box>{previous && <Link to={`/chapter/${previous.id}`}>← {previous.title}</Link>}</Box>
                <Box>{next && <Link to={`/chapter/${next.id}`}>{next.title} →</Link>}</Box>
            </Flex>
        </>
    );
};

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <Box minH="100vh" bg="var(--card-bg)">
        <Box maxW="860px" mx="auto" px={4} py={{ base: 4, md: 8 }}>
            <Heading size="2xl" mb={6}><Link to="/">{SITE_TITLE}</Link></Heading>
            {children}
        </Box>
    </Box>
);

const VlogApp: React.FC = () => (
    <ChakraProvider value={system}>
        <ColorModeProvider>
            <Router>
                <Shell>
                    <Routes>
                        <Route path="/" element={<Home />} />
                        <Route path="/episode/:id" element={<EpisodePage />} />
                        <Route path="/chapter/:id" element={<ChapterPage />} />
                    </Routes>
                </Shell>
            </Router>
        </ColorModeProvider>
    </ChakraProvider>
);

export default VlogApp;
