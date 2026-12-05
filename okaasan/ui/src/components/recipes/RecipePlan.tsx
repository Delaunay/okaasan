import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import type { RecipeData, RecipeIngredient } from '../../services/type';
import { copyText } from '../../utils/clipboard';

// Plan mode: pick recipes from the list, then get a combined grocery checklist.
// Everything lives in localStorage so the plan survives navigating to a recipe
// and back, or reloading the page while shopping.

const STORAGE_KEY = 'recipe_plan';

export interface PlannedRecipe {
  id: number;
  title: string;
  count: number; // how many batches of this recipe
  ingredients: RecipeIngredient[];
}

interface PlanState {
  recipes: PlannedRecipe[];
  checked: string[]; // grocery item keys that were ticked off
}

const EMPTY: PlanState = { recipes: [], checked: [] };

const loadPlan = (): PlanState => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw);
    return { recipes: parsed.recipes ?? [], checked: parsed.checked ?? [] };
  } catch {
    return EMPTY;
  }
};

export const usePlan = () => {
  const [plan, setPlan] = useState<PlanState>(loadPlan);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
  }, [plan]);

  const countOf = useCallback(
    (id?: number) => plan.recipes.find(r => r.id === id)?.count ?? 0,
    [plan.recipes]
  );

  const add = useCallback((recipe: RecipeData) => {
    if (recipe.id === undefined) return;
    setPlan(p => {
      const existing = p.recipes.find(r => r.id === recipe.id);
      if (existing) {
        return { ...p, recipes: p.recipes.map(r => (r.id === recipe.id ? { ...r, count: r.count + 1 } : r)) };
      }
      const entry: PlannedRecipe = {
        id: recipe.id!,
        title: recipe.title,
        count: 1,
        ingredients: recipe.ingredients ?? [],
      };
      return { ...p, recipes: [...p.recipes, entry] };
    });
  }, []);

  const remove = useCallback((id: number) => {
    setPlan(p => ({
      ...p,
      recipes: p.recipes
        .map(r => (r.id === id ? { ...r, count: r.count - 1 } : r))
        .filter(r => r.count > 0),
    }));
  }, []);

  const toggleChecked = useCallback((key: string) => {
    setPlan(p => ({
      ...p,
      checked: p.checked.includes(key) ? p.checked.filter(k => k !== key) : [...p.checked, key],
    }));
  }, []);

  const uncheckAll = useCallback(() => setPlan(p => ({ ...p, checked: [] })), []);
  const clear = useCallback(() => setPlan(EMPTY), []);

  const total = plan.recipes.reduce((n, r) => n + r.count, 0);

  return { plan, total, countOf, add, remove, toggleChecked, uncheckAll, clear };
};

export type Plan = ReturnType<typeof usePlan>;

// ---------------------------------------------------------------------------
// Grocery list aggregation
// ---------------------------------------------------------------------------

interface GroceryItem {
  key: string;
  name: string;
  // quantity per unit; '' = no unit (e.g. "2 eggs"); null quantity = "some"
  amounts: Map<string, number | null>;
  recipes: string[];
}

const formatQty = (q: number) => {
  if (Number.isInteger(q)) return String(q);
  if (q >= 10) return String(Math.round(q));
  return String(Math.round(q * 100) / 100);
};

const formatAmounts = (amounts: Map<string, number | null>) =>
  Array.from(amounts.entries())
    .map(([unit, q]) => (q === null ? unit : `${formatQty(q)}${unit ? ` ${unit}` : ''}`))
    .filter(Boolean)
    .join(' + ');

/**
 * Ingredients to buy for one batch: a sub-recipe used as an ingredient is replaced by its own
 * ingredients (recursively), scaled by the quantity on the parent line, like the recipe page does.
 */
const expandIngredients = (ingredients: RecipeIngredient[], scale = 1, seen: number[] = []): RecipeIngredient[] =>
  ingredients.flatMap(ing => {
    const sub = ing.recipe as RecipeData | undefined;
    const subId = ing.ingredient_recipe_id;
    if (subId && sub?.ingredients?.length && !seen.includes(subId)) {
      return expandIngredients(sub.ingredients, scale * (ing.quantity || 1), [...seen, subId]);
    }
    return [{ ...ing, quantity: typeof ing.quantity === 'number' ? ing.quantity * scale : ing.quantity }];
  });

export const buildGroceryList = (recipes: PlannedRecipe[]): GroceryItem[] => {
  const items = new Map<string, GroceryItem>();

  for (const recipe of recipes) {
    for (const ing of expandIngredients(recipe.ingredients)) {
      if (!ing.name) continue;
      const key = ing.name.trim().toLowerCase();
      let item = items.get(key);
      if (!item) {
        item = { key, name: ing.name.trim(), amounts: new Map(), recipes: [] };
        items.set(key, item);
      }
      const unit = ing.unit?.trim() ?? '';
      if (typeof ing.quantity === 'number' && ing.quantity > 0) {
        const prev = item.amounts.get(unit);
        item.amounts.set(unit, (prev ?? 0) + ing.quantity * recipe.count);
      } else if (!item.amounts.has(unit)) {
        item.amounts.set(unit, null);
      }
      if (!item.recipes.includes(recipe.title)) item.recipes.push(recipe.title);
    }
  }

  return Array.from(items.values()).sort((a, b) => a.name.localeCompare(b.name));
};

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const RoundButton = ({
  label,
  onClick,
  primary,
}: {
  label: string;
  onClick: () => void;
  primary?: boolean;
}) => (
  <Box
    as="button"
    aria-label={label === '+' ? 'Add to plan' : 'Remove from plan'}
    onClick={(e: React.MouseEvent) => {
      // Cards are links to the recipe page — don't navigate.
      e.preventDefault();
      e.stopPropagation();
      onClick();
    }}
    w="36px"
    h="36px"
    borderRadius="full"
    bg={primary ? 'blue.500' : 'white'}
    color={primary ? 'white' : 'gray.800'}
    borderWidth="1px"
    borderColor={primary ? 'blue.500' : 'gray.300'}
    shadow="md"
    fontSize="xl"
    fontWeight="bold"
    lineHeight="1"
    display="flex"
    alignItems="center"
    justifyContent="center"
    cursor="pointer"
    _hover={{ transform: 'scale(1.08)' }}
    transition="transform 0.1s"
  >
    {label}
  </Box>
);

/** (+) / (−) overlay shown on a recipe card while in plan mode. */
export const PlanCardControls = ({ recipe, plan }: { recipe: RecipeData; plan: Plan }) => {
  const count = plan.countOf(recipe.id);
  return (
    <HStack position="absolute" top={2} right={2} gap={2} zIndex={1}>
      {count > 0 && (
        <>
          <RoundButton label="−" onClick={() => plan.remove(recipe.id!)} />
          <Box
            minW="36px"
            h="36px"
            px={2}
            borderRadius="full"
            bg="blue.500"
            color="white"
            fontWeight="bold"
            display="flex"
            alignItems="center"
            justifyContent="center"
            shadow="md"
          >
            ×{count}
          </Box>
        </>
      )}
      <RoundButton label="+" primary onClick={() => plan.add(recipe)} />
    </HStack>
  );
};

/**
 * Floating pill in the bottom-right corner, always on screen however long the list is
 * (bottom-left is the mobile menu button). The spacer keeps the last cards clear of it.
 */
export const PlanBar = ({ plan, onOpen }: { plan: Plan; onOpen: () => void }) => {
  if (plan.total === 0) return null;
  return (
    <>
      <Box h="72px" aria-hidden />
      <HStack
        position="fixed"
        bottom={4}
        right={4}
        zIndex={1000}
        maxW="calc(100vw - 96px)"
        bg="var(--card-bg-raised)"
        borderWidth="1px"
        borderColor="var(--border-color)"
        borderRadius="full"
        shadow="lg"
        px={5}
        py={2}
        gap={4}
      >
        <Text fontWeight="medium">
          {plan.total} recipe{plan.total > 1 ? 's' : ''} planned
        </Text>
        <Button colorScheme="blue" size="sm" borderRadius="full" onClick={onOpen}>
          Grocery list
        </Button>
      </HStack>
    </>
  );
};

/** Full-screen overlay with the planned recipes and the grocery checklist. */
export const GroceryListPanel = ({ plan, onClose }: { plan: Plan; onClose: () => void }) => {
  const items = useMemo(() => buildGroceryList(plan.plan.recipes), [plan.plan.recipes]);
  const checked = new Set(plan.plan.checked);
  const remaining = items.filter(i => !checked.has(i.key));
  const done = items.filter(i => checked.has(i.key));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = () => {
    const text = remaining.map(i => `- ${i.name}${i.amounts.size ? ` — ${formatAmounts(i.amounts)}` : ''}`).join('\n');
    void copyText(text).then(ok => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const renderItem = (item: GroceryItem) => {
    const isChecked = checked.has(item.key);
    const amounts = formatAmounts(item.amounts);
    return (
      <Box
        as="label"
        key={item.key}
        display="flex"
        alignItems="flex-start"
        gap={3}
        px={2}
        py={2}
        borderBottom="1px solid"
        borderColor="var(--border-color)"
        cursor="pointer"
        _hover={{ bg: 'var(--hover-bg)' }}
      >
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => plan.toggleChecked(item.key)}
          style={{ width: 20, height: 20, marginTop: 2, flexShrink: 0 }}
        />
        <Box flex="1" opacity={isChecked ? 0.5 : 1}>
          <HStack justify="space-between" align="baseline" gap={3}>
            <Text textDecoration={isChecked ? 'line-through' : undefined}>{item.name}</Text>
            {amounts && (
              <Text fontSize="sm" fontWeight="medium" whiteSpace="nowrap">
                {amounts}
              </Text>
            )}
          </HStack>
          {plan.plan.recipes.length > 1 && (
            <Text fontSize="xs" color="var(--muted-text)">
              {item.recipes.join(', ')}
            </Text>
          )}
        </Box>
      </Box>
    );
  };

  return (
    <Box position="fixed" inset={0} zIndex={1100} bg="blackAlpha.600" onClick={onClose}>
      <Box
        position="absolute"
        top={0}
        right={0}
        h="100%"
        w={{ base: '100%', md: '480px' }}
        bg="var(--card-bg-raised)"
        shadow="2xl"
        overflowY="auto"
        onClick={e => e.stopPropagation()}
      >
        <VStack align="stretch" gap={5} p={5}>
          <Flex justify="space-between" align="center">
            <Text fontSize="2xl" fontWeight="bold">Grocery list</Text>
            <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
          </Flex>

          {/* Planned recipes */}
          <Box>
            <Text fontSize="xs" color="var(--muted-text)" mb={2} textTransform="uppercase" letterSpacing="wide">
              Planned recipes
            </Text>
            {plan.plan.recipes.length === 0 ? (
              <Text color="var(--muted-text)">Nothing planned yet.</Text>
            ) : (
              <VStack align="stretch" gap={1}>
                {plan.plan.recipes.map(r => (
                  <HStack key={r.id} justify="space-between">
                    <Text>{r.title}</Text>
                    <HStack gap={1}>
                      <Button size="xs" variant="outline" onClick={() => plan.remove(r.id)}>−</Button>
                      <Text minW="28px" textAlign="center">×{r.count}</Text>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => plan.add({ id: r.id, title: r.title, ingredients: r.ingredients, instructions: [] })}
                      >
                        +
                      </Button>
                    </HStack>
                  </HStack>
                ))}
              </VStack>
            )}
          </Box>

          {/* Checklist */}
          {items.length > 0 && (
            <Box>
              <Flex justify="space-between" align="center" mb={2}>
                <Text fontSize="xs" color="var(--muted-text)" textTransform="uppercase" letterSpacing="wide">
                  To buy · {remaining.length} of {items.length} left
                </Text>
                <Button size="xs" variant="outline" onClick={copy}>{copied ? 'Copied!' : 'Copy'}</Button>
              </Flex>
              <VStack align="stretch" gap={0}>
                {remaining.map(renderItem)}
              </VStack>
              {done.length > 0 && (
                <>
                  <Flex justify="space-between" align="center" mt={4} mb={2}>
                    <Text fontSize="xs" color="var(--muted-text)" textTransform="uppercase" letterSpacing="wide">
                      Got it · {done.length}
                    </Text>
                    <Button size="xs" variant="ghost" onClick={plan.uncheckAll}>Uncheck all</Button>
                  </Flex>
                  <VStack align="stretch" gap={0}>
                    {done.map(renderItem)}
                  </VStack>
                </>
              )}
            </Box>
          )}

          {plan.plan.recipes.length > 0 && (
            <Button
              variant="outline"
              colorScheme="red"
              onClick={() => {
                if (window.confirm('Clear the plan and grocery list?')) plan.clear();
              }}
            >
              Clear plan
            </Button>
          )}
        </VStack>
      </Box>
    </Box>
  );
};
