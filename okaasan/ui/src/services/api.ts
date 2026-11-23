// API service for recipe management
// Use /api prefix to leverage Vite proxy and avoid CORS issues

import type {
  RecipeData,
  Instruction,
  RecipeIngredient,
  Ingredient,
  Category,
  IngredientComposition,
  UnitConversion,
  ConversionMatrix,
  UnitsUsedInRecipes,
  IngredientUnitsUsed,
  Task,
  SubTask,
  Event,
  WeeklyRecipe,
  PlannedMeal,
  MealPlan,
  KeyValueEntry,
  Article,
  ArticleBlock,
  WeeklyDigest,
  RecipeNutritionResult,
  AuditEntry,
  FeedReport,
  GCalSyncResult,
  CompletePastTasksResult,
} from './type';

const USE_STATIC_MODE = import.meta.env.VITE_USE_STATIC_MODE === 'true';
const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
// Sub-path prefix for hosting on a GitHub Pages project page (e.g. "/recipes").
// Only needed for absolute asset URLs (images) that are not handled by Vite's base.
const SITE_BASE = (import.meta.env.VITE_BASE_PATH || '').replace(/\/$/, '');

// Check if we're in static mode (no backend server)
const isStaticMode = () => USE_STATIC_MODE;


export function imagePath(image: string): string {
  // Images stored in the DB use paths like "/uploads/…" or "/thirdparty/…"
  // without the /api/ prefix. The Vite proxy only forwards /api/* to Flask,
  // so we need to add it. Paths already prefixed with /api/ are left untouched.
  const path = (image.startsWith('/uploads/') || image.startsWith('/thirdparty/'))
    ? '/api' + image
    : image;
  // On GitHub Pages (SITE_BASE="/recipes"), prepend the sub-path so the
  // absolute URL resolves correctly from the domain root.
  return SITE_BASE + path;
}

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w300';

export function resolveMediaUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (path.startsWith('http')) return USE_STATIC_MODE ? undefined : path;
  if (path.startsWith('uploads/')) return `${SITE_BASE}/api/${path}`;
  if (path.startsWith('/uploads/')) return `${SITE_BASE}/api${path}`;
  if (path.startsWith('/api/')) return `${SITE_BASE}${path}`;
  // TMDB poster path (starts with / but not /uploads or /api)
  // In static mode, don't load from external TMDB CDN
  if (path.startsWith('/')) return USE_STATIC_MODE ? undefined : `${TMDB_IMAGE_BASE}${path}`;
  return `${SITE_BASE}/api/${path}`;
}

/** Build a fully-qualified URL for an /api/... path — needed anywhere the
 * URL is handed to something outside the page itself (e.g. a vlc:// link
 * opening the desktop VLC app), since a relative path means nothing there. */
export function absoluteApiUrl(path: string): string {
  const base = API_BASE_URL.startsWith('http')
    ? API_BASE_URL
    : `${window.location.origin}${API_BASE_URL}`;
  return `${base}${path}`;
}

export { isStaticMode };

/** URL of a pre-rendered API file, e.g. "/recipes/1" -> "/api/recipes/1.json" */
export function staticApiUrl(endpoint: string): string {
  return `${API_BASE_URL}${endpoint}.json`;
}

/** Extend a bare YYYY-MM-DD date to end-of-day for chart domain bounds. */
export function endOfDay(d: string | undefined): string | undefined {
  if (!d) return d;
  if (d.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d + 'T23:59:59';
  return d;
}

export function healthDataUrl(endpoint: string, params: Record<string, string | number | undefined> = {}): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.set(k, String(v));
  }
  const query = qs.toString();
  return `${API_BASE_URL}/health/data/data/${endpoint}${query ? `?${query}` : ''}`;
}

export async function updateHealthActivity(id: number, changes: { activity_type?: string; duration_min?: number }): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/health/data/activities/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(formatApiError(errorData, response.status));
  }
}

function formatApiError(data: any, status: number): string {
  const d = data?.detail;
  if (typeof d === 'string') return d;
  if (typeof data?.error === 'string') return data.error;
  if (Array.isArray(d)) return d.map((e: any) => e.msg || JSON.stringify(e)).join('; ');
  if (d != null) return JSON.stringify(d);
  return `HTTP error! status: ${status}`;
}

class RecipeAPI {
  private async requestStatic<T>(endpoint: string): Promise<T> {
    // Convert endpoint to static JSON file path
    let jsonPath = endpoint;
    let cleanEndpoint = endpoint.split('?')[0];

    if (endpoint === '/') {
      jsonPath = `${API_BASE_URL}/index.json`;
    } else if (endpoint.startsWith('/')) {
      jsonPath = `${API_BASE_URL}${cleanEndpoint}.json`;
    }

    // Handle query parameters by removing them for static files
    const cleanPath = jsonPath;

    // Debug logging (only in development)
    if (import.meta.env.DEV) {
      console.log('Static API request:', { endpoint, jsonPath, cleanPath });
    }

    try {
      const response = await fetch(cleanPath);
      if (!response.ok) {
        throw new Error(`Static file not found: ${cleanPath}`);
      }
      return await response.json();
    } catch (error) {
      console.error('Static API request failed:', error);
      throw new Error(`Failed to load static data from ${cleanPath}`);
    }
  }

  async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    // Debug logging (only in development)
    if (import.meta.env.DEV) {
      console.log('API Request:', {
        endpoint,
        isStatic: isStaticMode(),
        apiBaseUrl: API_BASE_URL,
        isProd: import.meta.env.PROD
      });
    }

    // In static mode, only GET requests are supported
    if (isStaticMode()) {
      if (options.method && options.method !== 'GET') {
        throw new Error('Modifications not supported in static mode');
      }
      return this.requestStatic<T>(endpoint);
    }

    // Development mode - make actual API calls
    const url = `${API_BASE_URL}${endpoint}`;
    const config: RequestInit = {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      ...options,
    };

    try {
      const response = await fetch(url, config);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(formatApiError(errorData, response.status));
      }

      return await response.json();
    } catch (error) {
      console.error('API request failed:', error);
      throw error;
    }
  }

  async requestSSE(endpoint: string, options: RequestInit, onEvent: (data: any) => void): Promise<void> {
    const url = `${API_BASE_URL}${endpoint}`;
    const isFormData = options.body instanceof FormData;
    const config: RequestInit = {
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
      ...options,
    };

    const response = await fetch(url, config);
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(formatApiError(errorData, response.status));
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response stream');

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        try {
          onEvent(JSON.parse(line.slice(6)));
        } catch { /* skip malformed lines */ }
      }
    }
  }

  private async requestRaw<T>(endpoint: string, options: RequestInit): Promise<T> {
    const url = `${API_BASE_URL}${endpoint}`;
    const response = await fetch(url, options);
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(formatApiError(errorData, response.status));
    }
    return await response.json();
  }

  // Recipe methods
  async getRecipes(params?: { source?: string; limit?: number; offset?: number }): Promise<RecipeData[]> {
    if (!params) {
      return this.request<RecipeData[]>('/recipes');
    }
    const qs = new URLSearchParams();
    if (params.source) qs.set('source', params.source);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const query = qs.toString();
    return this.request<RecipeData[]>(`/recipes${query ? `?${query}` : ''}`);
  }

  async getRecipeSourceCounts(): Promise<Array<{ source: string | null; count: number }>> {
    return this.request('/recipes/sources');
  }

  async getRecipe(id: number): Promise<RecipeData> {
    return this.request<RecipeData>(`/recipes/${id}`);
  }

  async getRecipeByName(name: string): Promise<RecipeData> {
    // Convert name to URL-friendly format (replace spaces with hyphens)
    const urlName = name.toLowerCase().replace(/\s+/g, '-');
    return this.request<RecipeData>(`/recipes/${urlName}`);
  }

  async createRecipe(recipe: Omit<RecipeData, 'id'>): Promise<RecipeData> {
    if (isStaticMode()) {
      throw new Error('Creating recipes is not supported in static mode');
    }
    return this.request<RecipeData>('/recipes', {
      method: 'POST',
      body: JSON.stringify(recipe),
    });
  }

  async updateRecipe(id: number, recipe: Partial<RecipeData>): Promise<RecipeData> {
    if (isStaticMode()) {
      throw new Error('Updating recipes is not supported in static mode');
    }
    return this.request<RecipeData>(`/recipes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(recipe),
    });
  }

  async deleteRecipe(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting recipes is not supported in static mode');
    }
    return this.request<{ message: string }>(`/recipes/${id}`, {
      method: 'DELETE',
    });
  }

  // Ingredient methods
  async getIngredients(params?: { limit?: number; offset?: number }): Promise<Ingredient[]> {
    if (!params) {
      return this.request<Ingredient[]>('/ingredients');
    }
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const query = qs.toString();
    return this.request<Ingredient[]>(`/ingredients${query ? `?${query}` : ''}`);
  }

  async getIngredient(id: number): Promise<Ingredient> {
    return this.request<Ingredient>(`/ingredients/${id}`);
  }

  async getIngredientByName(name: string): Promise<Ingredient> {
    // Convert name to URL-friendly format (replace spaces with hyphens)
    const urlName = name.toLowerCase().replace(/\s+/g, '-');
    return this.request<Ingredient>(`/ingredients/${urlName}`);
  }

  async createIngredient(ingredient: Omit<Ingredient, 'id'>): Promise<Ingredient> {
    if (isStaticMode()) {
      throw new Error('Creating ingredients is not supported in static mode');
    }
    return this.request<Ingredient>('/ingredients', {
      method: 'POST',
      body: JSON.stringify(ingredient),
    });
  }

  async updateIngredient(id: number, ingredient: Partial<Ingredient>): Promise<Ingredient> {
    if (isStaticMode()) {
      throw new Error('Updating ingredients is not supported in static mode');
    }
    return this.request<Ingredient>(`/ingredients/${id}`, {
      method: 'PUT',
      body: JSON.stringify(ingredient),
    });
  }

  async deleteIngredient(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting ingredients is not supported in static mode');
    }
    return this.request<{ message: string }>(`/ingredients/${id}`, {
      method: 'DELETE',
    });
  }

  async getIngredientConversionMatrix(id: number): Promise<ConversionMatrix> {
    return this.request<ConversionMatrix>(`/ingredients/${id}/conversion-matrix`);
  }

  async getUnitsUsedInRecipes(): Promise<UnitsUsedInRecipes> {
    return this.request<UnitsUsedInRecipes>('/units/used-in-recipes');
  }

  async getIngredientUnitsUsed(ingredientId: number): Promise<IngredientUnitsUsed> {
    return this.request<IngredientUnitsUsed>(`/ingredients/${ingredientId}/units-used`);
  }

  // Ingredient Composition methods
  async getIngredientCompositions(ingredientId: number, source?: string): Promise<IngredientComposition[]> {
    const url = source
      ? `/ingredients/${ingredientId}/compositions/${encodeURIComponent(source)}`
      : `/ingredients/${ingredientId}/compositions`;
    return this.request<IngredientComposition[]>(url);
  }

  async getIngredientCompositionSources(ingredientId: number): Promise<string[]> {
    return this.request<string[]>(`/ingredients/${ingredientId}/compositions/source`);
  }

  async createIngredientComposition(ingredientId: number, composition: Omit<IngredientComposition, 'id' | 'ingredient_id'>): Promise<IngredientComposition> {
    if (isStaticMode()) {
      throw new Error('Creating compositions is not supported in static mode');
    }
    return this.request<IngredientComposition>(`/ingredients/${ingredientId}/compositions`, {
      method: 'POST',
      body: JSON.stringify(composition),
    });
  }

  async updateIngredientComposition(compositionId: number, composition: Partial<IngredientComposition>): Promise<IngredientComposition> {
    if (isStaticMode()) {
      throw new Error('Updating compositions is not supported in static mode');
    }
    return this.request<IngredientComposition>(`/ingredients/compositions/${compositionId}`, {
      method: 'PUT',
      body: JSON.stringify(composition),
    });
  }

  async deleteIngredientComposition(compositionId: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting compositions is not supported in static mode');
    }
    return this.request<{ message: string }>(`/ingredients/compositions/${compositionId}`, {
      method: 'DELETE',
    });
  }

  // Recipe Nutrition methods
  async calculateRecipeNutrition(recipeId: number, portionWeightG?: number): Promise<RecipeNutritionResult> {
    const params = portionWeightG ? `?portion_weight_g=${portionWeightG}` : '';
    return this.request<RecipeNutritionResult>(`/recipes/${recipeId}/nutrition/calculate${params}`);
  }

  async getRecipeNutrition(recipeId: number): Promise<IngredientComposition[]> {
    return this.request<IngredientComposition[]>(`/recipes/nutrition/${recipeId}`);
  }

  // Category methods
  async getCategories(): Promise<Category[]> {
    return this.request<Category[]>('/categories');
  }

  async createCategory(category: Omit<Category, 'id'>): Promise<Category> {
    if (isStaticMode()) {
      throw new Error('Creating categories is not supported in static mode');
    }
    return this.request<Category>('/categories', {
      method: 'POST',
      body: JSON.stringify(category),
    });
  }

  // Health check
  async healthCheck(): Promise<{ status: string }> {
    return this.request<{ status: string }>('/health');
  }

  // Unit conversion methods (using new JavaScript implementation)

  // Unit conversion CRUD methods
  async getUnitConversions(): Promise<UnitConversion[]> {
    return this.request<UnitConversion[]>('/unit/conversions');
  }

  async getUnitConversion(id: number): Promise<UnitConversion> {
    return this.request<UnitConversion>(`/unit/conversions/${id}`);
  }

  async createUnitConversion(conversion: Omit<UnitConversion, 'id'>): Promise<UnitConversion> {
    if (isStaticMode()) {
      throw new Error('Creating unit conversions is not supported in static mode');
    }
    return this.request<UnitConversion>('/unit/conversions', {
      method: 'POST',
      body: JSON.stringify(conversion),
    });
  }

  async updateUnitConversion(id: number, conversion: Partial<UnitConversion>): Promise<UnitConversion> {
    if (isStaticMode()) {
      throw new Error('Updating unit conversions is not supported in static mode');
    }
    return this.request<UnitConversion>(`/unit/conversions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(conversion),
    });
  }

  async deleteUnitConversion(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting unit conversions is not supported in static mode');
    }
    return this.request<{ message: string }>(`/unit/conversions/${id}`, {
      method: 'DELETE',
    });
  }

  // Image upload
  async uploadImage(file: File, namespace?: string): Promise<{ url: string; filename: string; folder: string }> {
    if (isStaticMode()) {
      throw new Error('Image upload is not supported in static mode');
    }

    const formData = new FormData();
    formData.append('file', file);

    // Add namespace if provided
    if (namespace) {
      formData.append('namespace', namespace);
    }

    const url = `${API_BASE_URL}/upload`;
    const config: RequestInit = {
      method: 'POST',
      body: formData,
      // Don't set Content-Type header, let browser set it with boundary for multipart/form-data
    };

    try {
      const response = await fetch(url, config);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(formatApiError(errorData, response.status));
      }

      return await response.json();
    } catch (error) {
      console.error('Image upload failed:', error);
      throw error;
    }
  }

  async scanReceipt(
    imageBlob: Blob,
    lang: string = 'en',
  ): Promise<{
    lines: Array<{ text: string; bbox: [number, number, number, number]; confidence: number }>;
    image_width: number;
    image_height: number;
  }> {
    if (isStaticMode()) {
      throw new Error('OCR scanning is not supported in static mode');
    }

    const formData = new FormData();
    formData.append('file', imageBlob, 'receipt.png');
    formData.append('lang', lang);

    const url = `${API_BASE_URL}/ocr/scan`;
    const response = await fetch(url, { method: 'POST', body: formData });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(formatApiError(err, response.status));
    }

    return response.json();
  }

  async downloadImage(file: File, articlePath: string): Promise<{ url: string; filename: string }> {
    if (isStaticMode()) {
      throw new Error('Image download is not supported in static mode');
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('path', articlePath);

    const url = `${API_BASE_URL}/download-image`;
    const config: RequestInit = {
      method: 'POST',
      body: formData,
    };

    try {
      const response = await fetch(url, config);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(formatApiError(errorData, response.status));
      }

      return await response.json();
    } catch (error) {
      console.error('Image download failed:', error);
      throw error;
    }
  }

  isStaticMode(): boolean {
    return isStaticMode();
  }

  imagePath(image: string): string {
    return imagePath(image);
  }

  // Task methods
  async getTasks(): Promise<Task[]> {
    return this.request<Task[]>('/tasks');
  }

  async getTask(id: number): Promise<Task> {
    return this.request<Task>(`/tasks/${id}`);
  }

  async createTask(task: Omit<Task, 'id'>): Promise<Task> {
    if (isStaticMode()) {
      throw new Error('Creating tasks is not supported in static mode');
    }
    return this.request<Task>('/tasks', {
      method: 'POST',
      body: JSON.stringify(task),
    });
  }

  async updateTask(id: number, task: Partial<Task>): Promise<void> {
    if (isStaticMode()) {
      throw new Error('Updating tasks is not supported in static mode');
    }
    console.log('API updateTask - sending to server:', task);
    console.log('API updateTask - JSON stringified:', JSON.stringify(task));
    await this.request(`/tasks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(task),
    });
  }

  async deleteTask(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting tasks is not supported in static mode');
    }
    return this.request<{ message: string }>(`/tasks/${id}`, {
      method: 'DELETE',
    });
  }

  async getWeeklyDigest(owner: string = 'default', routine: string = 'work'): Promise<WeeklyDigest> {
    return this.request<WeeklyDigest>(`/tasks/weekly-digest?owner=${encodeURIComponent(owner)}&routine=${encodeURIComponent(routine)}`);
  }

  // SubTask methods
  // DEPRECATED: These methods are no longer used. Tasks now use hierarchical parent_id/root_id structure.
  // Child tasks are included in the parent task's 'children' array.
  // To create a subtask, use createTask() with parent_id and root_id fields.
  async getSubtasks(): Promise<SubTask[]> {
    console.warn('getSubtasks() is deprecated. Tasks now use hierarchical structure with children field.');
    return this.request<SubTask[]>('/subtasks');
  }

  async createSubtask(subtask: Omit<SubTask, 'id'>): Promise<SubTask> {
    console.warn('createSubtask() is deprecated. Use createTask() with parent_id instead.');
    if (isStaticMode()) {
      throw new Error('Creating subtasks is not supported in static mode');
    }
    return this.request<SubTask>('/subtasks', {
      method: 'POST',
      body: JSON.stringify(subtask),
    });
  }

  // Event methods
  async getEvents(startDate?: string, endDate?: string): Promise<Event[]> {
    let endpoint = '/events';
    if (startDate && endDate) {
      endpoint += `?start=${startDate}&end=${endDate}`;
    }
    return this.request<Event[]>(endpoint);
  }

  async getEvent(id: number): Promise<Event> {
    return this.request<Event>(`/events/${id}`);
  }

  async getRoutineEvents(owner: string, name: string): Promise<Event[]> {
    return this.request<Event[]>(`/routine/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
  }

  async createEvent(event: Omit<Event, 'id'>): Promise<Event> {
    if (isStaticMode()) {
      throw new Error('Creating events is not supported in static mode');
    }
    return this.request<Event>('/events', {
      method: 'POST',
      body: JSON.stringify(event),
    });
  }

  async updateEvent(id: number, event: Partial<Event>): Promise<Event> {
    if (isStaticMode()) {
      throw new Error('Updating events is not supported in static mode');
    }
    return this.request<Event>(`/events/${id}`, {
      method: 'PUT',
      body: JSON.stringify(event),
    });
  }

  async deleteEvent(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting events is not supported in static mode');
    }
    return this.request<{ message: string }>(`/events/${id}`, {
      method: 'DELETE',
    });
  }

  // Planning methods
  async sendChecklist(checklistData: any[]): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Sending checklists is not supported in static mode');
    }
    return this.request<{ message: string }>('/planning/telegram/checklist', {
      method: 'POST',
      body: JSON.stringify(checklistData),
    });
  }

  // Key Value Store methods
  async getTopics(): Promise<string[]> {
    return this.request<string[]>('/kv');
  }

  async getKeysForTopic(topic: string): Promise<string[]> {
    return this.request<string[]>(`/kv/${encodeURIComponent(topic)}`);
  }

  async getKeyValue(topic: string, key: string): Promise<KeyValueEntry> {
    return this.request<KeyValueEntry>(`/kv/${encodeURIComponent(topic)}/${encodeURIComponent(key)}`);
  }

  async setKeyValue(topic: string, key: string, value: any): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Setting key-value pairs is not supported in static mode');
    }
    return this.request<{ message: string }>(`/kv/${encodeURIComponent(topic)}/${encodeURIComponent(key)}`, {
      method: 'POST',
      body: JSON.stringify({ value }),
    });
  }

  // Meal Plan specific methods
  async saveMealPlan(name: string, mealPlan: MealPlan): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Saving meal plans is not supported in static mode');
    }
    // Convert Date objects to ISO strings for storage
    const mealPlanForStorage = {
      ...mealPlan,
      weekStart: mealPlan.weekStart.toISOString(),
    };
    return this.setKeyValue('MEALPLAN', name, mealPlanForStorage);
  }

  async loadMealPlan(name: string): Promise<MealPlan> {
    const response = await this.getKeyValue('MEALPLAN', name);
    const mealPlanData = response.value;
    // Convert ISO string back to Date object
    return {
      ...mealPlanData,
      weekStart: new Date(mealPlanData.weekStart),
    };
  }

  async getMealPlanNames(): Promise<string[]> {
    try {
      return await this.getKeysForTopic('MEALPLAN');
    } catch (error) {
      return [];
    }
  }

  // Weekly Prep methods (alternative meal plan)
  async saveWeeklyPrep(name: string, prep: import('./type').WeeklyPrep): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Saving weekly preps is not supported in static mode');
    }
    return this.setKeyValue('WEEKLYPREP', name, prep);
  }

  async loadWeeklyPrep(name: string): Promise<import('./type').WeeklyPrep> {
    const response = await this.getKeyValue('WEEKLYPREP', name);
    return response.value;
  }

  async getWeeklyPrepNames(): Promise<string[]> {
    try {
      return await this.getKeysForTopic('WEEKLYPREP');
    } catch (error) {
      return [];
    }
  }

  async calculateWeeklyPrepNutrition(recipes: Array<{ recipeId: number; multiplier: number; servings: number }>): Promise<RecipeNutritionResult & { total_portions: number; recipes_with_nutrition: number; total_recipes: number }> {
    return this.request('/recipes/nutrition/weekly-prep', {
      method: 'POST',
      body: JSON.stringify({ recipes }),
    });
  }

  // Unit conversion queries
  async getUnit(unit: string): Promise<UnitConversion | null> {
    try {
      return this.request<UnitConversion>(`/unit/definition/${encodeURIComponent(unit)}`);
    } catch (error) {
      return null;
    }
  }

  async getIngredientById(ingredientId: number): Promise<Ingredient> {
    return this.request<Ingredient>(`/ingredients/${ingredientId}`);
  }

  async getConversionFactor(fromUnit: string, toUnit: string): Promise<UnitConversion | null> {
    try {
      return this.request<UnitConversion>(`/unit/convert/${encodeURIComponent(fromUnit)}/${encodeURIComponent(toUnit)}`);
    } catch (error) {
      return null;
    }
  }

  async getAllAvailableUnits(): Promise<string[]> {
    return this.request<string[]>('/units/available');
  }

  async getVolumeUnits(): Promise<string[]> {
    return this.request<string[]>('/units/available/volume');
  }

  async getMassUnits(): Promise<string[]> {
    return this.request<string[]>('/units/available/mass');
  }

  async getUnitSuggestions(ingredientId?: number): Promise<string[]> {
    if (ingredientId) {
      return this.request<string[]>(`/units/suggestion/${ingredientId}`);
    } else {
      return this.request<string[]>('/units/suggestion');
    }
  }

  // Search for ingredients and recipes by name
  async searchIngredients(name: string): Promise<Array<{ id: number, name: string, type: 'ingredient' | 'recipe' }>> {
    return this.request<Array<{ id: number, name: string, type: 'ingredient' | 'recipe' }>>(`/ingredient/search/${encodeURIComponent(name)}`);
  }

  // USDA Food API methods
  async searchUsdaFoods(name: string): Promise<Array<{ fdc_id: number, description: string, data_type: string, publication_date?: string }>> {
    return this.request<Array<{ fdc_id: number, description: string, data_type: string, publication_date?: string }>>(`/usda/search/${encodeURIComponent(name)}`);
  }

  async getUsdaFood(fdcId: number): Promise<any> {
    return this.request<any>(`/usda/food/${fdcId}`);
  }

  async analyzeUsdaFood(fdcId: number): Promise<any> {
    return this.request<any>(`/usda/analyze/${fdcId}`);
  }

  async getNutrientGroup(nutrientName: string): Promise<{ group: string, name: string }> {
    return this.request<{ group: string, name: string }>(`/usda/nutrient/group/${encodeURIComponent(nutrientName)}`);
  }

  async updateRecipeIngredient(recipeIngredientId: number, data: { fdc_id?: number, quantity?: number, unit?: string }): Promise<RecipeIngredient> {
    return this.request<RecipeIngredient>(`/recipes/ingredients/${recipeIngredientId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
  }

  // Article methods
  async getArticles(): Promise<Article[]> {
    const endpoint = isStaticMode() ? '/articles/public' : '/articles';
    return this.request<Article[]>(endpoint);
  }

  async getLastAccessedArticles(): Promise<Article[]> {
    return this.request<Article[]>('/articles/last-accessed');
  }

  async getArticle(id: number): Promise<Article> {
    return this.request<Article>(`/articles/${id}`);
  }

  async createArticle(article: Omit<Article, 'id'>): Promise<Article> {
    if (isStaticMode()) {
      throw new Error('Creating articles is not supported in static mode');
    }
    return this.request<Article>('/articles', {
      method: 'POST',
      body: JSON.stringify(article),
    });
  }

  async updateArticle(id: number, article: Partial<Article>): Promise<Article> {
    if (isStaticMode()) {
      throw new Error('Updating articles is not supported in static mode');
    }
    return this.request<Article>(`/articles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(article),
    });
  }

  async deleteArticle(id: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting articles is not supported in static mode');
    }
    return this.request<{ message: string }>(`/articles/${id}`, {
      method: 'DELETE',
    });
  }

  async searchArticles(name: string): Promise<Article[]> {
    return this.request<Article[]>(`/article/search/${encodeURIComponent(name)}`);
  }

  async moveArticle(articleId: number, newParentId: number): Promise<Article> {
    if (isStaticMode()) {
      throw new Error('Moving articles is not supported in static mode');
    }
    return this.request<Article>(`/article/move/${articleId}/${newParentId}`, {
      method: 'POST',
    });
  }

  async createChildArticle(parentId: number, article: Omit<Article, 'id'>): Promise<Article> {
    if (isStaticMode()) {
      throw new Error('Creating child articles is not supported in static mode');
    }
    return this.request<Article>(`/articles/${parentId}/children`, {
      method: 'POST',
      body: JSON.stringify(article),
    });
  }

  // Vlog: every post is an article of kind "activity"
  async getVlogActivities(): Promise<import('../vlog/vlog').ActivitySummary[]> {
    return this.request('/vlog/activities');
  }

  async getVlogActivity(id: number): Promise<import('../vlog/vlog').ActivityDetail> {
    return this.request(`/vlog/activities/${id}`);
  }

  /** New post (a draft unless `public` is set), see POST /vlog/activities */
  async createVlogActivity(post: Record<string, any>): Promise<import('../vlog/vlog').ActivitySummary> {
    return this.request('/vlog/activities', { method: 'POST', body: JSON.stringify(post) });
  }

  /** Garmin activities around a date, to link one to an activity post */
  async getGarminActivitiesNear(type: string, date: string): Promise<import('../vlog/vlog').SportStats[]> {
    const params = new URLSearchParams({ type, date });
    return this.request(`/vlog/garmin-activities?${params}`);
  }

  async getChildArticles(parentId: number): Promise<Article[]> {
    return this.request<Article[]>(`/articles/${parentId}/children`);
  }

  async createArticleBlock(articleId: number, block: Omit<ArticleBlock, 'id'>): Promise<ArticleBlock> {
    if (isStaticMode()) {
      throw new Error('Creating blocks is not supported in static mode');
    }
    return this.request<ArticleBlock>(`/articles/${articleId}/blocks`, {
      method: 'POST',
      body: JSON.stringify(block),
    });
  }

  async updateBlock(blockId: number, block: Partial<ArticleBlock>): Promise<ArticleBlock> {
    if (isStaticMode()) {
      throw new Error('Updating blocks is not supported in static mode');
    }
    return this.request<ArticleBlock>(`/blocks/${blockId}`, {
      method: 'PUT',
      body: JSON.stringify(block),
    });
  }

  /**
   * Batch update multiple blocks at once to minimize requests.
   * This is the preferred method for updating blocks - frontend can group
   * all changes over a 5-second period and send them in one request.
   * Accepts an array of actions: {op: "delete"|"update"|"reorder"|"insert", ...}
   */
  async updateBlocksBatch(actions: any[]): Promise<{ message: string; blocks: ArticleBlock[] }> {
    if (isStaticMode()) {
      throw new Error('Updating blocks is not supported in static mode');
    }
    return this.request<{ message: string; blocks: ArticleBlock[] }>('/blocks/batch', {
      method: 'PUT',
      body: JSON.stringify(actions),
    });
  }

  async deleteBlock(blockId: number): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Deleting blocks is not supported in static mode');
    }
    return this.request<{ message: string }>(`/blocks/${blockId}`, {
      method: 'DELETE',
    });
  }

  async exportArticle(articleId: number): Promise<Article> {
    return this.request<Article>(`/articles/${articleId}/export`);
  }

  // Code Conversion methods
  async textToGraph(code: string): Promise<any> {
    if (isStaticMode()) {
      throw new Error('Code conversion is not supported in static mode');
    }
    return this.request<any>('/kiwi/conversion/t2g', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async textToBlock(code: string): Promise<any> {
    if (isStaticMode()) {
      throw new Error('Code conversion is not supported in static mode');
    }
    return this.request<any>('/kiwi/conversion/t2b', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async blockToText(blockData: any): Promise<{ code: string }> {
    if (isStaticMode()) {
      throw new Error('Code conversion is not supported in static mode');
    }
    return this.request<{ code: string }>('/kiwi/conversion/b2t', {
      method: 'POST',
      body: JSON.stringify(blockData),
    });
  }

  async graphToText(graphData: any): Promise<{ code: string }> {
    if (isStaticMode()) {
      throw new Error('Code conversion is not supported in static mode');
    }
    return this.request<{ code: string }>('/kiwi/conversion/g2t', {
      method: 'POST',
      body: JSON.stringify(graphData),
    });
  }

  // Blockly methods
  async getBlocklyDefinitions(): Promise<any[]> {
    return this.request<any[]>('/kiwi/blockly/definitions');
  }

  async getBlocklyToolbox(): Promise<any> {
    return this.request<any>('/kiwi/blockly/toolbox');
  }

  // Sidebar configuration
  async getSidebar(): Promise<{ sections: any[]; all_sections: any[]; hidden: string[]; static_hidden: string[]; hidden_items: string[]; static_hidden_items: string[]; configured_media: string[] }> {
    if (isStaticMode()) {
      return this.requestStatic('/sidebar');
    }
    return this.request('/sidebar');
  }

  async updateSidebar(config: { hidden?: string[]; static_hidden?: string[]; hidden_items?: string[]; static_hidden_items?: string[] }): Promise<{ message: string }> {
    if (isStaticMode()) {
      throw new Error('Updating sidebar is not supported in static mode');
    }
    return this.request('/sidebar', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  }

  // Version
  async getVersion(): Promise<{ version: string }> {
    return this.request('/version');
  }

  // Git backup
  async getGitStatus(): Promise<any> {
    return this.request('/git/status');
  }

  async getGitPagesStatus(): Promise<{ workflow_exists: boolean; repo_name: string; pages_url: string }> {
    return this.request('/git/pages-status');
  }

  async generateGitKey(): Promise<{ public_key: string }> {
    return this.request('/git/generate-key', { method: 'POST' });
  }

  async setupGit(remote: string): Promise<{ message: string; remote: string; commit: string; push_error?: string; error?: string }> {
    return this.request('/git/setup', {
      method: 'POST',
      body: JSON.stringify({ remote }),
    });
  }

  async testGitConnection(): Promise<{ connected: boolean; output: string }> {
    return this.request('/git/test', { method: 'POST' });
  }

  async triggerGitSync(): Promise<{ commit: string | null; pushed: boolean; push_error?: string; error?: string }> {
    return this.request('/git/sync', { method: 'POST' });
  }

  async setupGitPages(): Promise<{ message: string; base_path: string; commit: string; push_error?: string; error?: string }> {
    return this.request('/git/setup-pages', { method: 'POST' });
  }

  // Google Calendar
  async getGCalStatus(): Promise<{ key_uploaded: boolean; client_email: string; calendar_id: string; setup_complete: boolean }> {
    return this.request('/gcalendar/status');
  }

  async uploadGCalKey(keyJson: object): Promise<{ client_email: string }> {
    return this.request('/gcalendar/upload-key', {
      method: 'POST',
      body: JSON.stringify(keyJson),
    });
  }

  async getGCalCalendars(): Promise<{ id: string; summary: string; description: string; primary: boolean }[]> {
    return this.request('/gcalendar/calendars');
  }

  async selectGCalCalendar(calendarId: string): Promise<{ calendar_id: string }> {
    return this.request('/gcalendar/select-calendar', {
      method: 'POST',
      body: JSON.stringify({ calendar_id: calendarId }),
    });
  }

  async addGCalCalendar(calendarId: string): Promise<any> {
    return this.request('/gcalendar/add-calendar', {
      method: 'POST',
      body: JSON.stringify({ calendar_id: calendarId }),
    });
  }

  async testGCal(): Promise<{ connected: boolean; calendars?: number; events_this_week?: number; sample_events?: any[]; error?: string }> {
    return this.request('/gcalendar/test', { method: 'POST' });
  }

  // Weather (Open-Meteo)
  async getWeatherForecast(latitude: number, longitude: number, days: number = 1): Promise<any> {
    return this.request(`/weather/forecast?latitude=${latitude}&longitude=${longitude}&days=${days}`);
  }

  async geocode(name: string): Promise<any[]> {
    return this.request(`/weather/geocode?name=${encodeURIComponent(name)}`);
  }

  async getWeatherLocation(): Promise<{ lat: number; lon: number; name: string } | null> {
    const data: any = await this.request('/weather/location');
    return data && data.lat != null ? data : null;
  }

  async saveWeatherLocation(lat: number, lon: number, name: string): Promise<any> {
    return this.request('/weather/location', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lon, name }),
    });
  }

  async deleteWeatherLocation(): Promise<any> {
    return this.request('/weather/location', { method: 'DELETE' });
  }

  // Google Calendar events for today
  async getGCalWeekEvents(date?: string): Promise<any[]> {
    const params = date ? `?date=${date}` : '';
    return this.request(`/gcalendar/events/week${params}`);
  }

  async getGCalEventsRange(start: string, end: string): Promise<any[]> {
    return this.request(`/gcalendar/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  }

  async syncGCalEvents(start?: string, end?: string): Promise<GCalSyncResult> {
    const params = new URLSearchParams();
    if (start) params.set('start', start);
    if (end) params.set('end', end);
    const query = params.toString();
    return this.request(`/gcalendar/sync${query ? `?${query}` : ''}`, { method: 'POST' });
  }

  async exportToGCal(eventIds: number[]): Promise<{ exported: number; updated: number }> {
    return this.request('/gcalendar/export', {
      method: 'POST',
      body: JSON.stringify({ event_ids: eventIds }),
    });
  }

  async completePastTasks(): Promise<CompletePastTasksResult> {
    return this.request('/events/complete-past-tasks', { method: 'POST' });
  }

  // Software update (returns raw Response for SSE streaming)
  async triggerUpdate(): Promise<Response> {
    const url = `${API_BASE_URL}/update`;
    return fetch(url, { method: 'POST' });
  }

  // ── Feed / Audit ────────────────────────────────────────────

  async getFeed(params: {
    limit?: number;
    offset?: number;
    entity_type?: string;
    action?: string;
    created_by?: string;
    owner?: string;
  } = {}): Promise<AuditEntry[]> {
    const qs = new URLSearchParams();
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.entity_type) qs.set('entity_type', params.entity_type);
    if (params.action) qs.set('action', params.action);
    if (params.created_by) qs.set('created_by', params.created_by);
    if (params.owner) qs.set('owner', params.owner);
    const query = qs.toString();
    return this.request(`/feed${query ? `?${query}` : ''}`);
  }

  async getFeedReport(params: {
    period?: 'week' | 'month' | 'year';
    date?: string;
    entity_types?: string;
  } = {}): Promise<FeedReport> {
    const qs = new URLSearchParams();
    if (params.period) qs.set('period', params.period);
    if (params.date) qs.set('date_str', params.date);
    if (params.entity_types) qs.set('entity_types', params.entity_types);
    const query = qs.toString();
    return this.request(`/feed/report${query ? `?${query}` : ''}`);
  }

  async getEntityHistory(entityType: string, entityId: number): Promise<AuditEntry[]> {
    return this.request(`/feed/history/${entityType}/${entityId}`);
  }

  // ==========================================================================
  // Health Data
  // ==========================================================================

  async getHealthMetrics(params: { type: string; start?: string; end?: string; resolution?: number }): Promise<import('./type').HealthMetric[]> {
    const qs = new URLSearchParams();
    qs.set('type', params.type);
    if (params.start) qs.set('start', params.start);
    if (params.end) qs.set('end', params.end);
    if (params.resolution) qs.set('resolution', String(params.resolution));
    return this.request(`/health/data/metrics?${qs}`);
  }

  async getHealthActivities(params: { type?: string; start?: string; end?: string } = {}): Promise<import('./type').HealthActivity[]> {
    const qs = new URLSearchParams();
    if (params.type) qs.set('type', params.type);
    if (params.start) qs.set('start', params.start);
    if (params.end) qs.set('end', params.end);
    const query = qs.toString();
    return this.request(`/health/data/activities${query ? `?${query}` : ''}`);
  }

  async getHealthSummary(date?: string): Promise<import('./type').HealthSummary> {
    const qs = date ? `?date=${date}` : '';
    return this.request(`/health/data/summary${qs}`);
  }

  async getHealthWeeklySummary(): Promise<import('./type').HealthWeeklySummary> {
    return this.request('/health/data/weekly-summary');
  }

  async syncGarmin(params: { start?: string; end?: string; replay?: boolean; dup_threshold?: number }, onEvent: (data: any) => void): Promise<void> {
    return this.requestSSE('/health/data/sync/garmin', {
      method: 'POST',
      body: JSON.stringify(params),
    }, onEvent);
  }

  async importFitFile(file: File): Promise<any> {
    const form = new FormData();
    form.append('file', file);
    return this.requestRaw('/health/data/import/fit', { method: 'POST', body: form });
  }

  async importFitFromDir(sourceDir: string): Promise<any> {
    return this.request('/health/data/import/fit-copy', {
      method: 'POST',
      body: JSON.stringify({ source_dir: sourceDir }),
    });
  }

  async reprocessFitFiles(): Promise<any> {
    return this.request('/health/data/import/fit-reprocess', { method: 'POST' });
  }

  async getHealthConnectors(): Promise<import('./type').HealthConnector[]> {
    return this.request('/health/data/connectors');
  }

  async updateHealthConnector(name: string, data: { enabled?: boolean; config?: Record<string, any> }): Promise<import('./type').HealthConnector> {
    return this.request(`/health/data/connectors/${name}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async garminLogin(email: string, password: string): Promise<{ status: string; display_name: string }> {
    return this.request('/health/data/connectors/garmin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  async getSchedulerStatus(): Promise<{ enabled: boolean; running: boolean }> {
    return this.request('/health/data/scheduler');
  }

  async setSchedulerEnabled(enabled: boolean): Promise<{ enabled: boolean; running: boolean; timezone: string }> {
    return this.request('/health/data/scheduler', {
      method: 'POST',
      body: JSON.stringify({ enabled, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
  }

  async getUsbGarminStatus(): Promise<{ rule_installed: boolean; last_import: any }> {
    return this.request('/health/data/usb-garmin/status');
  }

  // ==========================================================================
  // Computers
  // ==========================================================================

  async getComputers(): Promise<any[]> {
    return this.request('/computers');
  }

  async getComputer(id: string): Promise<any> {
    return this.request(`/computers/${id}`);
  }

  async shutdownComputer(id: string): Promise<any> {
    return this.request(`/computers/${id}/shutdown`, { method: 'POST' });
  }

  async restartComputer(id: string): Promise<any> {
    return this.request(`/computers/${id}/restart`, { method: 'POST' });
  }

  async getComputerTasks(id: string): Promise<any[]> {
    return this.request(`/computers/${id}/tasks`);
  }

  async startAv1Task(id: string, config: { folder: string; recursive?: boolean; preset?: number; crf?: number; threads?: number | null; max_files?: number | null }): Promise<any> {
    return this.request(`/computers/${id}/tasks/av1`, {
      method: 'POST',
      body: JSON.stringify(config),
    });
  }

  async getComputerTask(computerId: string, taskId: number): Promise<any> {
    return this.request(`/computers/${computerId}/tasks/${taskId}`);
  }

  async cancelComputerTask(computerId: string, taskId: number): Promise<any> {
    return this.request(`/computers/${computerId}/tasks/${taskId}`, { method: 'DELETE' });
  }

  async getComputerServices(id: string): Promise<any[]> {
    return this.request(`/computers/${id}/services`);
  }

  async getZfsStatus(id: string): Promise<any[]> {
    return this.request(`/computers/${id}/zfs`);
  }

  async getRustDeskConfig(id: string): Promise<any> {
    return this.request(`/computers/${id}/services/rustdesk/config`);
  }

  // ==========================================================================
  // VPN
  // ==========================================================================

  async getVpnStatus(): Promise<any> {
    return this.request('/vpn/status');
  }

  async vpnConnect(options: { country?: string; city?: string; server?: string; p2p?: boolean } = {}): Promise<{ status: string; message: string }> {
    const params = new URLSearchParams();
    if (options.country) params.set('country', options.country);
    if (options.city) params.set('city', options.city);
    if (options.server) params.set('server', options.server);
    if (options.p2p) params.set('p2p', 'true');
    const query = params.toString();
    return this.request(`/vpn/connect${query ? `?${query}` : ''}`, { method: 'POST' });
  }

  async vpnDisconnect(): Promise<{ status: string; message: string }> {
    return this.request('/vpn/disconnect', { method: 'POST' });
  }

  async vpnLogin(token: string): Promise<{ success: boolean; message?: string; error?: string; login_url?: string }> {
    return this.request(`/vpn/login?token=${encodeURIComponent(token)}`, { method: 'POST' });
  }

  async vpnLogout(): Promise<{ status: string; message: string }> {
    return this.request('/vpn/logout', { method: 'POST' });
  }

  async getVpnAccount(): Promise<{ logged_in: boolean; [key: string]: any }> {
    return this.request('/vpn/account');
  }

  async vpnBindQbt(): Promise<{ status: string; interface: string }> {
    return this.request('/vpn/bind-qbt', { method: 'POST' });
  }

  // ==========================================================================
  // Socials
  // ==========================================================================

  async getSocialsOverview(): Promise<{ platforms: any[] }> {
    return this.request('/socials/overview');
  }

  async getSocialsConfig(): Promise<{ dumps: Record<string, { path: string; default_path: string; configured: boolean }> }> {
    return this.request('/socials/config');
  }

  async updateSocialsConfig(dumps: Record<string, string>): Promise<any> {
    return this.request('/socials/config', {
      method: 'PUT',
      body: JSON.stringify({ dumps }),
    });
  }

  async getSocialsCategories(platform: string): Promise<{ platform: string; name: string; dump_path: string; categories: any[] }> {
    return this.request(`/socials/${platform}/categories`);
  }

  async getSocialsItems(
    platform: string,
    category: string,
    page = 1,
    perPage = 50,
    search?: string,
  ): Promise<{ items: any[]; total: number; page: number; per_page: number; category: string }> {
    const params = new URLSearchParams({ category, page: String(page), per_page: String(perPage) });
    if (search) params.set('search', search);
    return this.request(`/socials/${platform}/items?${params}`);
  }

  async getSocialsItem(platform: string, itemId: string, category: string): Promise<any> {
    const params = new URLSearchParams({ category });
    return this.request(`/socials/${platform}/items/${itemId}?${params}`);
  }

}

// Export a singleton instance
export const recipeAPI = new RecipeAPI();