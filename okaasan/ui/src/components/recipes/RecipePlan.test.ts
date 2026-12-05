import { describe, expect, it } from 'vitest';
import { buildGroceryList } from './RecipePlan';

describe('grocery list', () => {
  it('replaces a sub-recipe by its ingredients, scaled, and merges duplicates', () => {
    const dough = { id: 2, title: 'Dough', instructions: [], ingredients: [
      { name: 'Flour', quantity: 200, unit: 'g' },
      { name: 'Water', quantity: 120, unit: 'ml' },
    ] };
    const items = buildGroceryList([
      { id: 1, title: 'Pizza', count: 2, ingredients: [
        { name: 'Dough', ingredient_recipe_id: 2, recipe: dough, quantity: 1.5, unit: 'batch' },
        { name: 'Flour', quantity: 10, unit: 'g' },
        { name: 'Tomato', quantity: 3, unit: '' },
      ] },
    ]);
    const by = Object.fromEntries(items.map(i => [i.name, Object.fromEntries(i.amounts)]));
    expect(Object.keys(by).sort()).toEqual(['Flour', 'Tomato', 'Water']);
    expect(by.Flour).toEqual({ g: 2 * (200 * 1.5 + 10) });
    expect(by.Water).toEqual({ ml: 2 * 120 * 1.5 });
    expect(by.Tomato).toEqual({ '': 6 });
  });
});
