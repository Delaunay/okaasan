import React, { useEffect, useState } from 'react';
import { Box, Input, Stack, Text } from '@chakra-ui/react';
import { RecipeSearch } from '../components/article/blocks/recipe';
import { recipeAPI } from '../services/api';
import { ACTIVITY_TYPES, SportStats, formatDistance, formatDuration, sportOf, youtubeId } from './vlog';

// okaasan variables: the okaasan theme in the editor, the vlog theme in the studio (vlog.css)
const selectStyle = { width: "100%", fontSize: "0.875rem", padding: "4px 6px", borderRadius: "4px", border: "1px solid var(--border-color)", background: "var(--input-bg)", color: "inherit" };

type Extension = Record<string, any>;
type OnChange = (patch: Extension) => void;

/** Field that edits one extension key, saved on blur */
const ExtensionField: React.FC<{
    extension: Extension;
    onChange: OnChange;
    label: string;
    name: string;
    placeholder?: string;
    type?: string;
    parse?: (text: string) => any;
    invalid?: (text: string) => boolean;
}> = ({ extension, onChange, label, name, placeholder, type, parse = t => t || null, invalid }) => {
    const value = extension[name];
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
                bg="var(--input-bg)"
                borderColor={isInvalid ? "var(--delete-color)" : "var(--border-color)"}
                aria-invalid={isInvalid}
                onChange={e => setText(e.target.value)}
                onBlur={() => {
                    if (isInvalid) return;
                    const next = parse(String(text));
                    if (next !== (value ?? null)) onChange({ [name]: next });
                }}
            />
        </Box>
    );
};

/** Garmin activities of this sport around the post's date */
const GarminPicker: React.FC<{ extension: Extension; onChange: OnChange; sport: string }> = ({ extension, onChange, sport }) => {
    const date = extension.date;
    const selected = extension.garmin_id;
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
                    onChange={e => onChange({ garmin_id: e.target.value ? Number(e.target.value) : null })}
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

/** The vlog fields of an activity post: what it is, its video, and the
 * Garmin activity or recipe it is about. `onChange` gets the changed keys. */
export const VlogSettings: React.FC<{ extension?: Extension | null; onChange: OnChange }> = ({ extension, onChange }) => {
    const ext = extension ?? {};
    const field = { extension: ext, onChange };
    const sport = sportOf(ext.type);

    return (
        <>
            <Box mt={3}>
                <Text fontSize="sm" mb={1}>Activity</Text>
                <select
                    value={ext.type ?? ""}
                    onChange={e => onChange({ type: e.target.value || null })}
                    style={selectStyle}
                >
                    <option value="">— none —</option>
                    {ACTIVITY_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
            </Box>
            <ExtensionField {...field} label="Date" name="date" type="date" />
            <ExtensionField
                {...field}
                label="YouTube video"
                name="youtube"
                placeholder="https://youtu.be/…"
                invalid={t => youtubeId(t) === null}
            />

            {sport && (
                <>
                    <GarminPicker {...field} sport={sport.key} />
                    <ExtensionField
                        {...field}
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
                    <RecipeSearch selectedId={ext.recipe_id} onSelect={id => onChange({ recipe_id: id })} />
                </Stack>
            )}
        </>
    );
};
