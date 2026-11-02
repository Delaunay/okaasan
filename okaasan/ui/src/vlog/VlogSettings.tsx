import React, { useEffect, useState } from 'react';
import { Box, Input, Stack, Text } from '@chakra-ui/react';
import type { ArticleInstance } from '../components/article/article';
import { RecipeSearch } from '../components/article/blocks/recipe';
import { recipeAPI } from '../services/api';
import { ACTIVITY_TYPES, SportStats, formatDistance, formatDuration, sportOf, youtubeId } from './vlog';

const selectStyle = { width: "100%", fontSize: "0.875rem", padding: "4px 6px", borderRadius: "4px", border: "1px solid #CBD5E0" };

/** Field that edits one extension key, saved on blur */
const ExtensionField: React.FC<{
    article: ArticleInstance;
    label: string;
    name: string;
    placeholder?: string;
    type?: string;
    parse?: (text: string) => any;
    invalid?: (text: string) => boolean;
}> = ({ article, label, name, placeholder, type, parse = t => t || null, invalid }) => {
    const value = article.def.extension?.[name];
    const [text, setText] = useState(value ?? "");
    useEffect(() => setText(value ?? ""), [value]);

    const isInvalid = !!text && !!invalid?.(String(text));
    return (
        <Box mt={3}>
            <Text fontSize="sm" mb={1}>{label}</Text>
            <Input
                size="sm"
                type={type}
                value={text}
                placeholder={placeholder}
                borderColor={isInvalid ? "red.400" : undefined}
                onChange={e => setText(e.target.value)}
                onBlur={() => {
                    if (isInvalid) return;
                    const next = parse(String(text));
                    if (next !== (value ?? null)) article.updateExtension({ [name]: next });
                }}
            />
        </Box>
    );
};

/** Garmin activities of this sport around the post's date */
const GarminPicker: React.FC<{ article: ArticleInstance; sport: string }> = ({ article, sport }) => {
    const date = article.def.extension?.date;
    const selected = article.def.extension?.garmin_id;
    const [options, setOptions] = useState<SportStats[] | null>(null);

    useEffect(() => {
        if (!date) return;
        setOptions(null);
        recipeAPI.getGarminActivitiesNear(sport, date).then(setOptions).catch(() => setOptions([]));
    }, [sport, date]);

    if (!date) {
        return <Text mt={3} fontSize="sm" color="var(--muted-text)">Set a date to pick the Garmin activity</Text>;
    }
    return (
        <Box mt={3}>
            <Text fontSize="sm" mb={1}>Garmin activity</Text>
            {options === null ? <Text fontSize="sm">Loading…</Text> : (
                <select
                    value={selected ?? ""}
                    onChange={e => article.updateExtension({ garmin_id: e.target.value ? Number(e.target.value) : null })}
                    style={selectStyle}
                >
                    <option value="">— none —</option>
                    {options.map(o => (
                        <option key={o.garmin_id} value={o.garmin_id}>
                            {o.start_time?.slice(0, 16).replace("T", " ")} · {formatDistance(o.distance_m)} · {formatDuration(o.duration_s)}
                        </option>
                    ))}
                </select>
            )}
            {options?.length === 0 && <Text fontSize="xs" mt={1} color="var(--muted-text)">Nothing within 3 days of {date}</Text>}
        </Box>
    );
};

export const VlogSettings: React.FC<{ article: ArticleInstance }> = ({ article }) => {
    const ext = article.def.extension ?? {};
    const sport = sportOf(ext.type);

    return (
        <>
            <Box mt={3}>
                <Text fontSize="sm" mb={1}>Activity</Text>
                <select
                    value={ext.type ?? ""}
                    onChange={e => article.updateExtension({ type: e.target.value || null })}
                    style={selectStyle}
                >
                    <option value="">— none —</option>
                    {ACTIVITY_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
            </Box>
            <ExtensionField article={article} label="Date" name="date" type="date" />
            <ExtensionField
                article={article}
                label="YouTube video"
                name="youtube"
                placeholder="https://youtu.be/…"
                invalid={t => youtubeId(t) === null}
            />

            {sport && (
                <>
                    <GarminPicker article={article} sport={sport.key} />
                    <ExtensionField
                        article={article}
                        label="Weight (kg)"
                        name="weight"
                        type="number"
                        parse={t => (t.trim() ? Number(t) : null)}
                        invalid={t => isNaN(Number(t)) || Number(t) <= 0}
                    />
                </>
            )}

            {ext.type === "cooking" && (
                <Stack mt={3} gap={1}>
                    <Text fontSize="sm">Recipe {ext.recipe_id ? `#${ext.recipe_id}` : "— none —"}</Text>
                    <RecipeSearch selectedId={ext.recipe_id} onSelect={id => article.updateExtension({ recipe_id: id })} />
                </Stack>
            )}
        </>
    );
};
