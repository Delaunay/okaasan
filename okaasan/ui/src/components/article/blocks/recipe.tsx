import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BlockBase, BlockDef, MarkdownGeneratorContext, EmptyBlockPlaceholder } from "../base";
import { Box, Button, Flex, Heading, Image, Input, Stack, Text, Badge } from '@chakra-ui/react';
import { recipeAPI } from '../../../services/api';
import type { RecipeData } from '../../../services/type';
import { convertIngredients } from '../../../utils/unit_cvt';
import type { ConvertedIngredient, UnitSystem } from '../../../utils/unit_cvt';

export interface RecipeBlockData {
    recipe_id?: number;
    // Hide the steps when the article already walks through them
    hide_instructions?: boolean;
}

export interface RecipeBlockDef extends BlockDef {
    kind: "recipe";
    data: RecipeBlockData;
}

/** Embeds a recipe from the recipe book by id */
export class RecipeBlock extends BlockBase {
    static kind = "recipe";

    static {
        this.register();
    }

    component(mode: string): React.ReactNode {
        if (!this.def.data.recipe_id) {
            return <EmptyBlockPlaceholder icon="🍲" label="Recipe" hint="Pick a recipe via settings" />;
        }
        return <RecipeCard recipeId={this.def.data.recipe_id} hideInstructions={this.def.data.hide_instructions} />;
    }

    settingForm(): React.ReactNode {
        return <RecipePicker
            value={this.def.data}
            onChange={(data) => {
                this.def.data = data;
                this.article._updateBlock(this, this.def);
            }} />
    }

    is_md_representable(): boolean {
        return false;
    }

    as_markdown(ctx: MarkdownGeneratorContext): string {
        return "";
    }
}

function formatMinutes(minutes?: number): string | null {
    if (!minutes) return null;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? `${h}h${m ? ` ${m}min` : ""}` : `${m}min`;
}

function formatQuantity(quantity: number | undefined, unit: string | undefined): string {
    if (!quantity) return unit ?? "";
    // Keep 2 significant decimals for small amounts, fewer for large ones
    const rounded = quantity >= 100 ? Math.round(quantity)
        : quantity >= 10 ? Math.round(quantity * 10) / 10
        : quantity >= 0.1 ? Math.round(quantity * 100) / 100
        : Number(quantity.toPrecision(1));
    return [rounded, unit === "unit" ? "" : unit].filter(Boolean).join(" ");
}

const TIME_UNITS: Record<string, string> = { s: "s", m: "min", h: "h" };

/** Recipe step commands (@flour{2}, $temp{180}{C}, $time{40m}) as plain
 * text; Cook Mode renders them interactively */
export function plainInstruction(text: string, temperatureUnit: 'C' | 'F' = 'C'): string {
    return text
        .replace(/@([a-zA-Z0-9_]+)(?:\{[^}]+\})?/g, (_, name) => name.replace(/_/g, " "))
        .replace(/\$temp\{([0-9.]+)\}\{([CF])\}/g, (_, value, unit) => {
            let degrees = Number(value);
            if (unit !== temperatureUnit) {
                degrees = unit === 'C' ? degrees * 9 / 5 + 32 : (degrees - 32) * 5 / 9;
            }
            return `${Math.round(degrees)}°${temperatureUnit}`;
        })
        .replace(/\$time\{([0-9.]+)([mhs])\}/g, (_, n, unit) => `${n} ${TIME_UNITS[unit]}`);
}

// Small per-device preferences; storage can be unavailable (private mode)
function loadSetting<T>(key: string, fallback: T): T {
    try {
        const stored = localStorage.getItem(key);
        return stored === null ? fallback : JSON.parse(stored);
    } catch {
        return fallback;
    }
}

function saveSetting(key: string, value: unknown) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch { /* not persisted, still works for this visit */ }
}

type Units = 'original' | UnitSystem;
const UNIT_CHOICES: Array<[Units, string]> = [['original', 'Original'], ['metric', 'Metric'], ['us_customary', 'US']];
const UNITS_KEY = 'recipe:units';

// Cook Mode lives with the full recipe editor: only load it when opened
const InstructionSlideshow = lazy(() =>
    import('../../recipes/Recipe').then(m => ({ default: m.InstructionSlideshow }))
);

const Servings: React.FC<{ value: number; onChange: (n: number) => void }> = ({ value, onChange }) => (
    <Flex align="center" gap={2}>
        <Text fontSize="sm">Servings</Text>
        <Button size="xs" variant="outline" aria-label="Fewer servings" onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1}>−</Button>
        <Text fontWeight="semibold" minW="2ch" textAlign="center">{value}</Text>
        <Button size="xs" variant="outline" aria-label="More servings" onClick={() => onChange(value + 1)}>+</Button>
    </Flex>
);

const UnitChoice: React.FC<{ value: Units; onChange: (u: Units) => void }> = ({ value, onChange }) => (
    <Flex gap={1} role="radiogroup" aria-label="Units">
        {UNIT_CHOICES.map(([key, label]) => (
            <Button
                key={key}
                size="xs"
                variant={value === key ? "solid" : "outline"}
                role="radio"
                aria-checked={value === key}
                onClick={() => onChange(key)}
            >
                {label}
            </Button>
        ))}
    </Flex>
);

export const RecipeCard: React.FC<{ recipeId: number; hideInstructions?: boolean }> = ({ recipeId, hideInstructions }) => {
    const [recipe, setRecipe] = useState<RecipeData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [cooking, setCooking] = useState(false);
    const [servings, setServings] = useState(1);
    const [units, setUnits] = useState<Units>(() => loadSetting(UNITS_KEY, 'original'));
    const [converted, setConverted] = useState<Record<number, ConvertedIngredient>>({});
    // Shopping list: indices of the ingredients already in the basket
    const basketKey = `recipe:basket:${recipeId}`;
    const [basket, setBasket] = useState<number[]>(() => loadSetting(basketKey, []));

    useEffect(() => {
        let cancelled = false;
        setError(null);
        recipeAPI.getRecipe(recipeId)
            .then(r => {
                if (cancelled) return;
                setRecipe(r);
                setServings(r.servings || 1);
            })
            .catch(e => { if (!cancelled) setError(String(e?.message ?? e)); });
        return () => { cancelled = true; };
    }, [recipeId]);

    useEffect(() => {
        if (!recipe?.ingredients?.length || units === 'original') {
            setConverted({});
            return;
        }
        let cancelled = false;
        convertIngredients(recipe.ingredients, units).then(c => { if (!cancelled) setConverted(c); });
        return () => { cancelled = true; };
    }, [recipe, units]);

    if (error) {
        return <EmptyBlockPlaceholder icon="🍲" label="Recipe unavailable" hint={error} />;
    }
    if (!recipe) {
        return <Text color="var(--muted-text)">Loading recipe…</Text>;
    }

    const multiplier = servings / (recipe.servings || 1);
    const temperatureUnit = units === 'us_customary' ? 'F' : 'C';
    const ingredients = recipe.ingredients ?? [];
    const times = [
        ["Prep", formatMinutes(recipe.prep_time)],
        ["Cook", formatMinutes(recipe.cook_time)],
    ].filter(([, v]) => v);
    const image = recipe.images?.[0];

    const chooseUnits = (u: Units) => {
        setUnits(u);
        saveSetting(UNITS_KEY, u);
    };
    const toggleBasket = (index: number) => {
        const next = basket.includes(index) ? basket.filter(i => i !== index) : [...basket, index];
        setBasket(next);
        saveSetting(basketKey, next);
    };

    return (
        <Box border="1px solid" borderColor="var(--border-color)" borderRadius="lg" overflow="hidden" bg="var(--card-bg)">
            {image && (
                <Image src={recipeAPI.imagePath(image)} alt={recipe.title} width="100%" maxH="320px" objectFit="cover" />
            )}
            <Box p={4}>
                <Flex justify="space-between" align="start" gap={3}>
                    <Heading size="md">{recipe.title}</Heading>
                    {!!recipe.instructions?.length && (
                        <Button size="sm" variant="outline" flexShrink={0} onClick={() => setCooking(true)}>
                            ▶ Cook Mode
                        </Button>
                    )}
                </Flex>
                {recipe.description && <Text mt={1} color="var(--muted-text)">{recipe.description}</Text>}

                {times.length > 0 && (
                    <Flex gap={2} mt={2} wrap="wrap">
                        {times.map(([label, value]) => (
                            <Badge key={label} variant="subtle">{label} {value}</Badge>
                        ))}
                    </Flex>
                )}

                <Flex gap={4} mt={4} wrap="wrap" align="center">
                    <Servings value={servings} onChange={setServings} />
                    <UnitChoice value={units} onChange={chooseUnits} />
                </Flex>

                <Flex gap={6} mt={4} direction={{ base: "column", md: "row" }}>
                    {ingredients.length > 0 && (
                        <Box flex="1" minW="200px">
                            <Flex justify="space-between" align="baseline" mb={2}>
                                <Heading size="sm">Ingredients</Heading>
                                {basket.length > 0 && (
                                    <Button size="xs" variant="ghost" onClick={() => { setBasket([]); saveSetting(basketKey, []); }}>
                                        {basket.length}/{ingredients.length} · clear
                                    </Button>
                                )}
                            </Flex>
                            <Stack gap={1}>
                                {ingredients.map((ingredient, i) => {
                                    const shown = converted[i] ?? { quantity: ingredient.quantity, unit: ingredient.unit };
                                    const done = basket.includes(i);
                                    return (
                                        <label key={ingredient.id ?? i} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline", cursor: "pointer" }}>
                                            <input type="checkbox" checked={done} onChange={() => toggleBasket(i)} />
                                            <Text as="span" textDecoration={done ? "line-through" : undefined} color={done ? "var(--muted-text)" : undefined}>
                                                <Text as="span" fontWeight="medium">
                                                    {formatQuantity(shown.quantity && shown.quantity * multiplier, shown.unit)}
                                                </Text>{" "}
                                                {ingredient.name}
                                            </Text>
                                        </label>
                                    );
                                })}
                            </Stack>
                        </Box>
                    )}

                    {!hideInstructions && !!recipe.instructions?.length && (
                        <Box flex="2">
                            <Heading size="sm" mb={2}>Steps</Heading>
                            <Stack as="ol" gap={2} pl={4} listStyleType="decimal">
                                {recipe.instructions.map((step, i) => (
                                    <li key={i}>
                                        <Text>{plainInstruction(step.description, temperatureUnit)}</Text>
                                        {step.duration && <Text fontSize="sm" color="var(--muted-text)">{step.duration}</Text>}
                                    </li>
                                ))}
                            </Stack>
                        </Box>
                    )}
                </Flex>
            </Box>

            {cooking && (
                <Suspense fallback={null}>
                    <InstructionSlideshow
                        instructions={recipe.instructions}
                        ingredients={ingredients}
                        multiplier={multiplier}
                        convertedIngredients={converted}
                        preferredTemperatureUnit={temperatureUnit}
                        onClose={() => setCooking(false)}
                    />
                </Suspense>
            )}
        </Box>
    );
};

/** Search box listing matching recipes; clicking one selects it */
export const RecipeSearch: React.FC<{ selectedId?: number; onSelect: (id: number) => void }> = ({ selectedId, onSelect }) => {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<Array<{ id: number; name: string }>>([]);

    useEffect(() => {
        if (query.trim().length < 2) {
            setResults([]);
            return;
        }
        const timeout = setTimeout(() => {
            recipeAPI.searchIngredients(query.trim())
                .then(found => setResults(found.filter(r => r.type === "recipe")))
                .catch(() => setResults([]));
        }, 250);
        return () => clearTimeout(timeout);
    }, [query]);

    return (
        <Stack gap={1}>
            <Input size="sm" placeholder="Search recipes…" value={query} onChange={e => setQuery(e.target.value)} />
            {results.map(r => (
                <Box
                    key={r.id}
                    px={2}
                    py={1}
                    fontSize="sm"
                    borderRadius="md"
                    cursor="pointer"
                    bg={r.id === selectedId ? "var(--block-hover)" : undefined}
                    _hover={{ bg: "var(--block-hover)" }}
                    onClick={() => onSelect(r.id)}
                >
                    {r.name}
                </Box>
            ))}
        </Stack>
    );
};

const RecipePicker: React.FC<{ value: RecipeBlockData; onChange: (data: RecipeBlockData) => void }> = ({ value, onChange }) => (
    <Stack gap={3}>
        <Text fontSize="sm">Selected recipe id: {value.recipe_id ?? "none"}</Text>
        <RecipeSearch selectedId={value.recipe_id} onSelect={id => onChange({ ...value, recipe_id: id })} />
        <label style={{ fontSize: "0.875rem" }}>
            <input
                type="checkbox"
                checked={!!value.hide_instructions}
                onChange={e => onChange({ ...value, hide_instructions: e.target.checked })}
            />{" "}
            Hide steps
        </label>
    </Stack>
);
