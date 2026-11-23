# Vlog companion blog

A public, read-only site that goes with a YouTube vlog. Every post is an
**activity**: one video, plus the data it is about. A run shows its Garmin
stats and heart-rate curve. A cooking video shows its recipe card and
calories per serving.

The posts are written in the **Vlog Studio** (`/#/vlog-studio` in okaasan).
It shows the blog as readers see it, in the vlog's own theme, plus drafts and
editing tools. Scripts can also create posts with `POST /vlog/activities`. The
public site is a separate static build (`okaasan static --site vlog`). It
contains only the published activities and the data they link to.

## Writing a post

1. Open `/#/vlog-studio` in okaasan and click **+ New post**.
2. Fill in the title (50 characters at most), the activity, the date and the
   YouTube link. For a run, pick the Garmin activity (runs within 3 days of
   the date are listed) and enter your weight if you want it shown. For
   cooking, pick the recipe. **Create draft** creates the post.
3. You land on the post as readers will see it, with a **Post settings**
   panel above it. Every field saves when you click out of it. The text
   under the video can be edited in place and saves as you type.
4. Click **Publish**, then rebuild and deploy the site with
   `okaasan static --site vlog`.

Posts can still be edited in the normal okaasan article editor ("Open in
okaasan"), where the same fields are in the gear menu.

From a script:

```bash
curl -X POST localhost:5001/vlog/activities -H 'Content-Type: application/json' \
  -d '{"title": "Morning run", "type": "running", "date": "2026-11-22",
       "youtube": "https://youtu.be/…", "garmin_id": 432}'
```

Any field can be left out. Posts are created as drafts unless `"public": true`
is sent.

Added 2026-10-22 (commit `1d028dc`), with UI work up to 2026-11-02 (`bbaea01`).
Neither commit has a descriptive message: both are auto commits.

## How it fits together

```
okaasan (private, live server)                       vlog site (static, public)
┌──────────────────────────────────┐                ┌─────────────────────────────┐
│ Article editor                   │                │ VlogApp (VITE_SITE=vlog)    │
│  article_kind = "activity"       │                │  /                feed      │
│  VlogSettings → article.extension│                │  /activity/:id    post      │
│                                  │                │  /sport/:sport    runs page │
│ articles.db ──┐                  │  okaasan static│  /cookbook        recipes   │
│ health.db ────┼─ /vlog/* routes ─┼──--site vlog──▶│  /cookbook/:id    recipe    │
│ recipes.db ───┘                  │  (JSON files)  │  PWA, works offline         │
└──────────────────────────────────┘                └─────────────────────────────┘
```

## Data model

There is no new table. A post is a top-level `Article` (in `articles.db`) with
`article_kind == "activity"`. Everything specific to the vlog is kept in
`Article.extension` (a JSON field):

```python
extension = {
    "type": "running" | "cooking",  # sport keys must equal Garmin's activity_type
    "date": "2026-10-29",           # falls back to created_at
    "youtube": "<url or 11-char id>",
    "weight": 72.5,                 # kg, typed in by hand, sport posts only
    "garmin_id": 432,               # health.db HealthActivity._id  (sport posts)
    "recipe_id": 12,                # recipes.db Recipe._id         (cooking posts)
}
```

- `public` (an existing Article column) controls whether a post is published.
- The body of the post is made of ordinary article blocks, so any block kind
  can be used. Recipes embedded in `recipe` blocks are exported too.
- The backend treats **any** `type` other than `cooking` or `project` as a
  sport (`NON_SPORT` in `vlog.py`). The frontend has no `project` type yet.
- `Article.title` is a `String(50)`, which limits post titles to 50 characters.

## Backend: [okaasan/server/articles/vlog.py](../okaasan/server/articles/vlog.py)

The router is registered by `ArticlesFeature.routers()` in
[articles/feature.py](../okaasan/server/articles/feature.py). `"vlog/"` is
in the API prefix list in [server.py](../okaasan/server/server.py#L812), so the
SPA fallback does not catch these routes.

| Route | Purpose |
|---|---|
| `GET /vlog/activities` | Every activity, newest first, with `public` and its linked sport stats or recipe info. The feed, sport page and cookbook are all built from this one list on the client. |
| `POST /vlog/activities` | Create a post (`article_kind="activity"`, a draft by default) from flat fields: `title`, `public`, `tags`, plus the extension keys. Returns the same summary as the list. Used by the studio and by scripts. |
| `GET /vlog/activities/{id}` | One activity, plus `heart_rate`: `[[seconds_since_start, bpm], ...]` read from `HealthMetric` over the activity's time window. |
| `GET /vlog/garmin-activities?type=&date=` | Garmin activities of that type from 3 days before to 3 days after the date. Used only by the editor's picker. |

Details:

- `_Linked` opens sessions on `HealthSessionLocal` and `RecipesSessionLocal`
  from `app.state` the first time they are needed. This lets one request read
  from three databases.
- Sport stats (`_sport_stats`) come from `HealthActivity`, with
  `elevation_gain` and `steps` taken from its `summary` JSON.
- Recipe calories (`_recipe_calories`) reuse
  `recipe.nutrition_calculator.calculate_recipe_nutrition` and give a
  per-serving value. `partial: true` means some ingredients could not be
  counted, so the UI shows "≥" instead of "≈".
- **No route here is `@expose`'d.** Health data is private, so the generic
  crawler must never pick these routes up. The vlog build calls them
  directly instead (see below).
- Public filtering uses `is_public_only()`, which is set by the
  `X-Public-Only: true` header (the `PublicOnlyMiddleware` in `server.py`).
  The `do_orm_execute` listener in `articles/routes.py` also adds
  `Article.public == True` to every Article query automatically.

## Vlog Studio: [okaasan/ui/src/vlog/VlogStudio.tsx](../okaasan/ui/src/vlog/VlogStudio.tsx)

It is mounted in [App.tsx](../okaasan/ui/src/App.tsx) at `/vlog-studio/*`,
next to `/share/article`, outside okaasan's layout. okaasan uses a
HashRouter, so the URL is `/#/vlog-studio`. It is lazy loaded, so it and
`vlog.css` are a separate chunk.

The studio renders the same pages as the public site (`pages.tsx`), with
`VlogMode = { studio: true, base: "/vlog-studio", editPanel }`:

- The live API returns drafts, and they show a "Draft" badge. The "New since
  your last visit" badges are turned off.
- `/new` is the New post form: a title plus `VlogSettings` on local state,
  then `POST /vlog/activities`.
- On a post, `EditPanel` sits above the preview. It has the title, the
  Publish/Unpublish button and `VlogSettings`. Changes are saved with
  `PUT /articles/{id}`, then the stats and the feed are reloaded
  (`refreshActivities()`).
- The body is the normal `Article` component, editable
  (`readonly: false, hideTitle, hideSidePanel`). `hideSidePanel` is an
  `ArticleOptions` flag added for this, which hides the sub-pages panel.

## Fields editor: [okaasan/ui/src/vlog/VlogSettings.tsx](../okaasan/ui/src/vlog/VlogSettings.tsx)

`VlogSettings({ extension, onChange })` is used in three places: the studio's
edit panel, the New post form, and the okaasan article editor. In the
editor, `"activity"` is one of the `ARTICLE_KINDS` in
[article.tsx](../okaasan/ui/src/components/article/article.tsx#L962), and
the gear menu shows these fields for that kind. It has:

- Activity type select (from `ACTIVITY_TYPES`)
- Date, YouTube URL (checked with `youtubeId()`)
- Sport posts: a Garmin picker (calls `/vlog/garmin-activities`) and a weight field
- Cooking posts: a recipe search (reuses `RecipeSearch` from the recipe block)

Each field sends only the keys it changed to `onChange` when it loses focus.
The component is styled with okaasan's `--input-bg` and `--border-color`. In
the editor those are okaasan's colours, and inside `.vlog` they point at the
vlog palette.

## Public site: [okaasan/ui/src/vlog/](../okaasan/ui/src/vlog/)

| File | Contents |
|---|---|
| `pages.tsx` | The pages shared by the site and the studio: feed, activity page, sport page, cookbook, `Shell`, `Nav`, relative `VlogRoutes`. Also `VlogMode` (site or studio), `useVlogTo()` for links and the shared activity list (`useActivities` / `refreshActivities`). |
| `VlogApp.tsx` | The public site: HashRouter, install prompt, offline banner, iOS hint |
| `VlogStudio.tsx` | The studio (see above) |
| `vlog.css` | The theme (see below) |
| `theme.ts` | Reads the theme's chart colours for Vega |
| `vlog.ts` | Shared types (`ActivitySummary`, `ActivityDetail`, `SportStats`, `RecipeInfo`), the `SPORTS` / `ACTIVITY_TYPES` registries, formatters, YouTube helpers, `toArticleDef` |
| `charts.tsx` | `TrendChart` (one measure across activities) and `HeartRateChart`, both drawn with the existing `VegaPlot` |
| `offline.ts` | Registers the service worker. At most once a day, it pre-fetches everything listed in `/vlog/offline` |
| `ui/public/vlog/*.png` | PWA icons |

- One codebase serves two sites. [main.tsx](../okaasan/ui/src/main.tsx)
  loads `VlogApp` when `VITE_SITE === 'vlog'`.
- [vite.config.ts](../okaasan/ui/vite.config.ts) does the following for the
  vlog build only:
  - renames `index.html`, using `VITE_SITE_TITLE` (default "Vlog")
  - swaps in the vlog icons and theme colour `#2a78d6`
  - adds `vite-plugin-pwa`, with these caching rules:
    - feed: NetworkFirst
    - other JSON: StaleWhileRevalidate
    - uploads, hashed assets and YouTube thumbnails: CacheFirst

  The other sites get a `virtual:pwa-register` that does nothing.
- An activity page makes two requests: `/vlog/activities/{id}` (stats and
  heart rate) and `/articles/{id}` (the blocks). The blocks are rendered with
  the normal `Article` component in read-only mode.
- To add a sport, add one line to `SPORTS` in `vlog.ts`. Set
  `speed: "pace"` (min/km) or `"speed"` (km/h). The key must match Garmin's
  `activity_type`.
- `localStorage['vlog:seen']` marks which posts are new since the last visit.
- Routes are relative and links go through `useVlogTo()`, so the same pages
  work at `/` (public site) and under `/vlog-studio`.

## Theme: [okaasan/ui/src/vlog/vlog.css](../okaasan/ui/src/vlog/vlog.css)

The vlog has its own light and dark palette, separate from okaasan's:

- Every colour is a `--vlog-*` variable. They are defined once under `.vlog`
  (light) and once under `.dark .vlog` (dark). next-themes puts `.dark` on
  `<html>` and follows the system setting by default. The nav also has a
  light/dark toggle.
- Components use the theme's classes (`vlog-badge[data-kind]`, `vlog-stat`,
  `vlog-card`, `vlog-button[data-variant]`, `vlog-panel`, `vlog-input`,
  `vlog-link`, `vlog-muted`, …) or `var(--vlog-…)`. **Don't use Chakra
  colour props or hex values in vlog code.**
- Embedded okaasan components (article blocks, the recipe card) use
  okaasan's variables and Chakra's tokens. Inside `.vlog`, the core ones
  (`--card-bg`, `--border-color`, `--muted-text`, `--chakra-colors-bg`,
  `--chakra-colors-fg`, …) are pointed at the vlog palette. Content colours
  (nutrition facts, callout panels) keep okaasan's own light and dark values.
- `Shell` also adds `vlog` to `<body>` while it is mounted. This puts the
  page background and Chakra's portals (tooltips, menus) on the vlog
  palette.
- Vega needs real colour values, so `theme.ts` reads `--vlog-chart-*` from
  the computed style each time the colour mode changes.
- `vite.config.ts` still sets the PWA `theme_color` to `#2a78d6` (the light
  accent) by hand. Keep it in sync with `--vlog-accent`.

## Static build: `okaasan static --site vlog`

See `generate_vlog_api()` in
[cli/staticwebsite.py](../okaasan/cli/staticwebsite.py#L405). It does **not**
crawl every exposed route as the okaasan site does. It exports only:

1. `/vlog/activities` (public only, because every request sends `X-Public-Only`)
2. for each activity: `/vlog/activities/{id}` and `/articles/{id}`
3. `/recipes/{id}` for every linked recipe, and for every recipe embedded in a `recipe` block
4. `/ingredients/{id}` for those recipes' ingredients (densities for unit conversion)
5. the exposed `/unit/*` and `/units/available` routes
6. `/vlog/offline`: the list of every saved endpoint and every recipe photo, used by the PWA

After that, `copy_referenced_uploads()` copies only the upload files that the
exported JSON refers to, instead of the whole uploads folder. `--cname` writes
a `CNAME` file for GitHub Pages (see [github-pages-setup.md](github-pages-setup.md)).

## Known gaps and things to look at

- **No tests.** There are none for `vlog.py` or for the export. The privacy
  promise ("only the health rows the published activities link to leave the
  machine") is worth an integration test against `generate_vlog_api()`.
- **The live `/vlog/*` routes have no auth**, and without the header they
  return drafts too. `POST /vlog/activities` can also write without auth.
  This is fine only as long as okaasan stays on the private network.
- The studio can't delete a post yet. Use "Open in okaasan" for that.
- `EditPanel` saves `extension` as a whole object, so the last write wins.
  Don't edit the same post in the studio and the okaasan editor at the same
  time.
- **Linked recipes are exported without a public check.** A recipe is
  published whenever a public activity links to it or embeds it.
- **`/vlog/activities` runs the nutrition calculator once per cooking post on
  every call.** This is cheap now, but it is the first thing to cache if the
  feed gets slow.
- **No deploy script.** `deploy/`, the `Makefile` and the README never mention
  `--site vlog`. Building and publishing are done by hand.
- The backend has a `project` activity type that the UI does not show. Only
  `running` and `cooking` are registered in the UI.
- `weight` is typed in by hand on each post. It is not read from the health
  data.
- Posts are top-level articles only (`parent IS NULL`). Child articles are
  ignored.
