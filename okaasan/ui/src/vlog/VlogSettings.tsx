import React, { useEffect, useState } from 'react';
import { Box, Input, Text } from '@chakra-ui/react';
import type { ArticleInstance } from '../components/article/article';
import { TOPICS, formatTimestamp, parseTimestamp, youtubeId } from './vlog';

const selectStyle = { width: "100%", fontSize: "0.875rem", padding: "4px 6px", borderRadius: "4px", border: "1px solid #CBD5E0" };

/** Field that edits one extension key, saved on blur */
const ExtensionField: React.FC<{
    article: ArticleInstance;
    label: string;
    name: string;
    placeholder?: string;
    type?: string;
    format?: (value: any) => string;
    parse?: (text: string) => any;
    invalid?: (text: string) => boolean;
}> = ({ article, label, name, placeholder, type, format = v => v ?? "", parse = t => t || null, invalid }) => {
    const value = article.def.extension?.[name];
    const [text, setText] = useState(format(value));
    useEffect(() => setText(format(value)), [value]);

    const isInvalid = !!text && !!invalid?.(text);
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
                    const next = parse(text);
                    if (next !== (value ?? null)) article.updateExtension({ [name]: next });
                }}
            />
        </Box>
    );
};

export const VlogSettings: React.FC<{ article: ArticleInstance; kind: string }> = ({ article, kind }) => {
    if (kind === "episode") {
        return (
            <>
                <ExtensionField article={article} label="Date" name="date" type="date" />
                <ExtensionField
                    article={article}
                    label="YouTube video"
                    name="youtube"
                    placeholder="https://youtu.be/…"
                    invalid={t => youtubeId(t) === null}
                />
            </>
        );
    }

    const timestamp = {
        format: formatTimestamp,
        parse: parseTimestamp,
        invalid: (t: string) => parseTimestamp(t) === null,
        placeholder: "12:34",
    };
    return (
        <>
            <Box mt={3}>
                <Text fontSize="sm" mb={1}>Topic</Text>
                <select
                    value={article.def.extension?.topic ?? ""}
                    onChange={e => article.updateExtension({ topic: e.target.value || null })}
                    style={selectStyle}
                >
                    <option value="">— none —</option>
                    {TOPICS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
            </Box>
            <ExtensionField article={article} label="Starts at" name="start" {...timestamp} />
            <ExtensionField article={article} label="Ends at" name="end" {...timestamp} />
        </>
    );
};
