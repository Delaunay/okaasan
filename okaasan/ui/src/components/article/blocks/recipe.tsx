import React, { useEffect, useState } from 'react';
import { BlockBase, BlockDef, MarkdownGeneratorContext, EmptyBlockPlaceholder } from "../base";
import { Box, Flex, Heading, Image, Input, Stack, Text, Badge } from '@chakra-ui/react';
import { recipeAPI } from '../../../services/api';
import type { RecipeData } from '../../../services/type';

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

function formatQuantity(ingredient: { quantity?: number; unit?: string }): string {
    if (!ingredient.quantity) return ingredient.unit ?? "";
    const quantity = Number.isInteger(ingredient.quantity)
        ? ingredient.quantity
        : Math.round(ingredient.quantity * 100) / 100;
    return [quantity, ingredient.unit].filter(Boolean).join(" ");
}

export const RecipeCard: React.FC<{ recipeId: number; hideInstructions?: boolean }> = ({ recipeId, hideInstructions }) => {
    const [recipe, setRecipe] = useState<RecipeData | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setError(null);
        recipeAPI.getRecipe(recipeId)
            .then(r => { if (!cancelled) setRecipe(r); })
            .catch(e => { if (!cancelled) setError(String(e?.message ?? e)); });
        return () => { cancelled = true; };
    }, [recipeId]);

    if (error) {
        return <EmptyBlockPlaceholder icon="🍲" label="Recipe unavailable" hint={error} />;
    }
    if (!recipe) {
        return <Text color="var(--muted-text)">Loading recipe…</Text>;
    }

    const times = [
        ["Prep", formatMinutes(recipe.prep_time)],
        ["Cook", formatMinutes(recipe.cook_time)],
    ].filter(([, v]) => v);
    const image = recipe.images?.[0];

    return (
        <Box border="1px solid" borderColor="var(--border-color)" borderRadius="lg" overflow="hidden" bg="var(--card-bg)">
            {image && (
                <Image src={recipeAPI.imagePath(image)} alt={recipe.title} width="100%" maxH="320px" objectFit="cover" />
            )}
            <Box p={4}>
                <Heading size="md">{recipe.title}</Heading>
                {recipe.description && <Text mt={1} color="var(--muted-text)">{recipe.description}</Text>}

                <Flex gap={2} mt={2} wrap="wrap">
                    {times.map(([label, value]) => (
                        <Badge key={label} variant="subtle">{label} {value}</Badge>
                    ))}
                    {recipe.servings ? <Badge variant="subtle">{recipe.servings} servings</Badge> : null}
                </Flex>

                <Flex gap={6} mt={4} direction={{ base: "column", md: "row" }}>
                    {!!recipe.ingredients?.length && (
                        <Box flex="1" minW="200px">
                            <Heading size="sm" mb={2}>Ingredients</Heading>
                            <Stack as="ul" gap={1} pl={4} listStyleType="disc">
                                {recipe.ingredients.map((ingredient, i) => (
                                    <li key={ingredient.id ?? i}>
                                        <Text as="span" fontWeight="medium">{formatQuantity(ingredient)}</Text>{" "}
                                        {ingredient.name}
                                    </li>
                                ))}
                            </Stack>
                        </Box>
                    )}

                    {!hideInstructions && !!recipe.instructions?.length && (
                        <Box flex="2">
                            <Heading size="sm" mb={2}>Steps</Heading>
                            <Stack as="ol" gap={2} pl={4} listStyleType="decimal">
                                {recipe.instructions.map((step, i) => (
                                    <li key={i}>
                                        <Text>{step.description}</Text>
                                        {step.duration && <Text fontSize="sm" color="var(--muted-text)">{step.duration}</Text>}
                                    </li>
                                ))}
                            </Stack>
                        </Box>
                    )}
                </Flex>
            </Box>
        </Box>
    );
};

const RecipePicker: React.FC<{ value: RecipeBlockData; onChange: (data: RecipeBlockData) => void }> = ({ value, onChange }) => {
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
        <Stack gap={3}>
            <Text fontSize="sm">Selected recipe id: {value.recipe_id ?? "none"}</Text>
            <Input placeholder="Search recipes…" value={query} onChange={e => setQuery(e.target.value)} />
            <Stack gap={1}>
                {results.map(r => (
                    <Box
                        key={r.id}
                        px={2}
                        py={1}
                        borderRadius="md"
                        cursor="pointer"
                        bg={r.id === value.recipe_id ? "var(--block-hover)" : undefined}
                        _hover={{ bg: "var(--block-hover)" }}
                        onClick={() => onChange({ ...value, recipe_id: r.id })}
                    >
                        {r.name}
                    </Box>
                ))}
            </Stack>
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
};
