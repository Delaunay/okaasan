import logging
import os
import json
import time
import itertools
import subprocess
import shutil
from pathlib import Path
from dataclasses import dataclass
from typing import Any

from argklass.arguments import add_arguments
from argklass.command import Command, newparser


logger = logging.getLogger(__name__)


@dataclass 
class Arguments:
    output: str = None
    skip_frontend: bool = False
    skip_api: bool = False
    fail_on_error: bool = False
    base_path: str = "/"
    api_url: str = "/api"
    site: str = "okaasan"   # okaasan | vlog
    cname: str = None       # custom domain, written to CNAME for GitHub Pages


def default_output_dir():
    data_dir = os.getenv("OKAASAN_DATA")
    if data_dir:
        return Path(data_dir) / "static_build"
    base_dir = Path(__file__).parent.parent.parent
    return base_dir / "static_build"


class StaticWebsite(Command):
    """Generate a static version of the website with pre-rendered JSON API data."""

    name: str = "static"

    @staticmethod
    def arguments(subparsers):
        parser = newparser(subparsers, StaticWebsite)
        add_arguments(parser, Arguments)

    def __init__(self, output_dir=None):
        self.output_dir = Path(output_dir) if output_dir else default_output_dir()
        self.base_dir = Path(__file__).parent.parent.parent

    @staticmethod
    def execute(args):
        self = StaticWebsite(output_dir=getattr(args, 'output', None))
        return self.run(args)

    def run(self, args):
        from okaasan.server.server import create_app

        logging.basicConfig(
            level=logging.INFO,
            format='%(asctime)s - %(levelname)s - %(message)s'
        )

        logger.info("Starting static site generation...")

        self.fastapi_app = create_app()
        self._build_session_registry()

        from starlette.testclient import TestClient
        self.client = TestClient(self.fastapi_app)
        self._public_headers = {"X-Public-Only": "true"}
        self._saved_endpoints = []

        skip_api = getattr(args, 'skip_api', False)
        skip_frontend = getattr(args, 'skip_frontend', False)
        base_path = getattr(args, 'base_path', '/')
        api_url = getattr(args, 'api_url', '/api')
        site = getattr(args, 'site', 'okaasan') or 'okaasan'
        if site not in ("okaasan", "vlog"):
            raise ValueError(f"Unknown site: {site}")
        if self.output_dir.exists():
            shutil.rmtree(self.output_dir)
        self.output_dir.mkdir(parents=True)

        if not skip_api:
            if site == "vlog":
                self.generate_vlog_api()
            else:
                self.crawl_exposed_routes()
                self.generate_recipe_slug_files()
                self.generate_sidebar_json()
                self._verify_critical_files()

        if not skip_frontend:
            self.build_frontend(base_path=base_path, api_url=api_url, site=site)
            self.copy_frontend_build()

        if site == "vlog":
            self.copy_referenced_uploads()
        else:
            self.copy_uploads()
        self.create_cname(getattr(args, 'cname', None))
        self.create_spa_fallback()
        self.create_hosting_configs()
        self.create_build_info()

        logger.info(f"Static site generated at {self.output_dir}")
        self._log_api_contents()
        return 0

    def _build_session_registry(self):
        """Map each domain's declarative metadata to the app's session factory
        for it, so a @expose()'d Select() gets resolved against whichever
        split database (recipes.db, articles.db, ...) actually holds that
        table, instead of always querying the main database.db.
        """
        from okaasan.server.models.common import Base
        from okaasan.server.recipe.models import RecipesBase
        from okaasan.server.music.models import AudioBase
        from okaasan.server.shows.models import VideoBase
        from okaasan.server.articles.models import ArticlesBase
        from okaasan.server.calendar.models import CalendarBase
        from okaasan.server.news.models import NewsBase
        from okaasan.server.investing.models import InvestingBase
        from okaasan.server.health.models import HealthBase

        state = self.fastapi_app.state
        self._session_by_metadata = {
            id(Base.metadata): state.SessionLocal,
            id(RecipesBase.metadata): state.RecipesSessionLocal,
            id(AudioBase.metadata): state.AudioSessionLocal,
            id(VideoBase.metadata): state.VideoSessionLocal,
            id(ArticlesBase.metadata): state.ArticlesSessionLocal,
            id(CalendarBase.metadata): state.CalendarSessionLocal,
            id(NewsBase.metadata): state.NewsSessionLocal,
            id(InvestingBase.metadata): state.InvestingSessionLocal,
            id(HealthBase.metadata): state.HealthSessionLocal,
        }

    def _session_for_select(self, generator):
        """Open a session bound to whichever database owns this Select()'s table."""
        entity = None
        try:
            entity = generator.column_descriptions[0].get("entity")
        except Exception:
            pass
        metadata = getattr(entity, "metadata", None)
        SessionLocal = self._session_by_metadata.get(id(metadata)) if metadata is not None else None
        if SessionLocal is None:
            SessionLocal = self.fastapi_app.state.SessionLocal
        return SessionLocal()

    def _verify_critical_files(self):
        """Check that essential API files were generated, warn loudly if not."""
        critical = ['recipes', 'sidebar', 'articles/public']
        missing = []
        for name in critical:
            path = self.output_dir / "api" / f"{name}.json"
            if not path.exists():
                missing.append(f"api/{name}.json")
        if missing:
            logger.warning("MISSING critical API files: %s", ', '.join(missing))
            logger.warning("The static site may not work correctly!")

    def _log_api_contents(self):
        """Log all generated API files for debugging."""
        api_dir = self.output_dir / "api"
        if not api_dir.exists():
            logger.warning("No api/ directory generated!")
            return
        files = sorted(api_dir.rglob("*.json"))
        logger.info(f"Generated {len(files)} API JSON files:")
        for f in files[:50]:
            logger.info(f"  {f.relative_to(self.output_dir)}")
        if len(files) > 50:
            logger.info(f"  ... and {len(files) - 50} more")

    def _get_expose_attrs(self, endpoint):
        """Extract @expose attrs from an endpoint, checking wrappers and global registry."""
        from okaasan.server.decorators import _EXPOSED_ROUTES

        candidates = set()

        def _collect(fn):
            if fn is None or id(fn) in candidates:
                return
            candidates.add(id(fn))
            if hasattr(fn, '_static_kwargs') or hasattr(fn, '_static_args'):
                return fn
            qualname = getattr(fn, '__qualname__', None)
            if qualname and qualname in _EXPOSED_ROUTES:
                fn._static_args, fn._static_kwargs = _EXPOSED_ROUTES[qualname]
                return fn
            for attr in ('__wrapped__', 'func', '__func__'):
                result = _collect(getattr(fn, attr, None))
                if result:
                    return result
            dep = getattr(fn, 'dependant', None)
            if dep:
                result = _collect(getattr(dep, 'call', None))
                if result:
                    return result
            return None

        fn = _collect(endpoint)
        if fn:
            return getattr(fn, '_static_args', ()), getattr(fn, '_static_kwargs', {})
        return None, None

    def crawl_exposed_routes(self, prefixes=None):
        """Find all routes with @expose and fetch their data, optionally only
        the routes whose path starts with one of ``prefixes``."""
        logger.info("Crawling exposed routes...")

        from starlette.routing import Route
        count = 0
        seen_paths = set()

        def _collect_routes(routes):
            """Recursively collect all Route objects from app.routes."""
            collected = []
            for item in routes:
                if isinstance(item, Route):
                    collected.append(item)
                else:
                    orig_router = getattr(item, 'original_router', None)
                    if orig_router and hasattr(orig_router, 'routes'):
                        collected.extend(_collect_routes(orig_router.routes))
                    elif hasattr(item, 'routes'):
                        collected.extend(_collect_routes(item.routes))
            return collected

        for route in _collect_routes(self.fastapi_app.routes):
            if "GET" not in (route.methods or set()):
                continue
            if route.path in seen_paths:
                continue
            if prefixes and not route.path.startswith(tuple(prefixes)):
                continue

            endpoint = route.endpoint
            if not endpoint:
                continue

            static_args, static_kwargs = self._get_expose_attrs(endpoint)
            if static_args is not None or static_kwargs is not None:
                logger.info(f"Found exposed route: {route.path}")
                seen_paths.add(route.path)
                count += self.save_route_data(route, static_args or (), static_kwargs or {})

        logger.info(f"Crawled {count} endpoints from {len(seen_paths)} exposed routes")

    def _build_url(self, route, kwargs):
        """Build a URL from a Starlette route and parameter dict."""
        path = route.path
        for key, val in kwargs.items():
            path = path.replace(f"{{{key}}}", str(val))
            path = path.replace(f"{{{key}:int}}", str(val))
            path = path.replace(f"{{{key}:path}}", str(val))
        return path

    def save_route_data(self, route, static_args, static_kwargs):
        """Generate all route combinations and save the data."""
        from sqlalchemy.sql import Select
        from okaasan.server.query_context import public_articles_only

        logger.info(f"Processing route: {route.path}")

        combinations = []
        opened_sessions = []
        try:
            with public_articles_only():
                if static_kwargs:
                    resolved_params = {}
                    for param_name, generator in static_kwargs.items():
                        if isinstance(generator, Select):
                            db = self._session_for_select(generator)
                            opened_sessions.append(db)
                            resolved_params[param_name] = db.scalars(generator).all()
                        elif callable(generator):
                            resolved_params[param_name] = generator()
                        else:
                            resolved_params[param_name] = generator

                    param_names = resolved_params.keys()
                    param_values = resolved_params.values()
                    for combination in itertools.product(*param_values):
                        combinations.append(dict(zip(param_names, combination)))

                if static_args:
                    for query in static_args:
                        if isinstance(query, Select):
                            db = self._session_for_select(query)
                            opened_sessions.append(db)
                            rows = db.execute(query).all()
                            for row in rows:
                                combinations.append(dict(row._mapping))
                        elif callable(query):
                            for item in query():
                                combinations.append(item if isinstance(item, dict) else {'id': item})

                if not combinations and not static_args and not static_kwargs:
                    combinations = [{}]
        finally:
            for db in opened_sessions:
                db.close()

        saved = 0
        for kwargs in combinations:
            try:
                url = self._build_url(route, kwargs)
                response = self.client.get(url, headers=self._public_headers)

                if response.status_code == 200:
                    try:
                        data = response.json()
                        if data is not None:
                            self.save_json_file(url, data)
                            saved += 1
                    except Exception as e:
                        logger.error(f"Failed to parse JSON for {url}: {e}")
                else:
                    logger.warning(
                        f"Failed request to {url}: Status {response.status_code}"
                    )

            except Exception as e:
                logger.error(
                    f"Error processing combination {kwargs} for {route.path}: {e}"
                )

        logger.info(f"  Saved {saved}/{len(combinations)} for {route.path}")
        return saved

    def save_json_file(self, endpoint: str, data: Any):
        """Save JSON data to a file structure mimicking the API."""
        if endpoint == "/":
            file_path = self.output_dir / "api" / "index.json"
        else:
            clean_endpoint = endpoint.lstrip("/")
            file_path = self.output_dir / "api" / f"{clean_endpoint}.json"

        file_path.parent.mkdir(parents=True, exist_ok=True)

        with open(file_path, 'w') as f:
            json.dump(data, f, indent=2, default=str)
        self._saved_endpoints.append(endpoint)

        logger.debug(f"Saved {file_path}")

    def generate_recipe_slug_files(self):
        """Write /recipes/{slug}.json for URL-friendly names (by-name route has no static ids)."""
        logger.info("Generating recipe slug JSON files...")
        try:
            response = self.client.get("/recipes", headers=self._public_headers)
            if response.status_code != 200:
                logger.warning("Failed to fetch /recipes for slugs: %s", response.status_code)
                return
            recipes = response.json()
            if not isinstance(recipes, list):
                return
            saved = 0
            for recipe in recipes:
                rid = recipe.get("id")
                title = recipe.get("title") or ""
                if not rid:
                    continue
                detail = self.client.get(f"/recipes/{rid}", headers=self._public_headers)
                if detail.status_code != 200:
                    continue
                data = detail.json()
                slug = title.lower().replace(" ", "-")
                if slug:
                    self.save_json_file(f"/recipes/{slug}", data)
                    saved += 1
            logger.info("Saved %d recipe slug JSON files", saved)
        except Exception as e:
            logger.error("Error generating recipe slug files: %s", e)

    def generate_sidebar_json(self):
        """Fetch /sidebar and write it as a static JSON file."""
        logger.info("Generating sidebar config...")
        try:
            response = self.client.get("/sidebar", headers=self._public_headers)
            if response.status_code == 200:
                self.save_json_file("/sidebar", response.json())
                logger.info("Saved api/sidebar.json")
            else:
                logger.warning(f"Failed to fetch /sidebar: {response.status_code}")
        except Exception as e:
            logger.error(f"Error generating sidebar config: {e}")

    def _fetch_and_save(self, endpoint):
        response = self.client.get(endpoint, headers=self._public_headers)
        if response.status_code != 200:
            logger.warning("Failed request to %s: Status %s", endpoint, response.status_code)
            return None
        data = response.json()
        self.save_json_file(endpoint, data)
        self._saved_payloads.append(data)
        return data

    def generate_vlog_api(self):
        """Export only what the vlog site shows: published activities, the
        health data and recipes they link to, and the recipes their blocks
        embed. Unlike the okaasan site this does not crawl every exposed
        route, so nothing else leaks onto the vlog domain."""
        logger.info("Generating vlog API files...")
        self._saved_payloads = []

        activities = self._fetch_and_save("/vlog/activities") or []

        recipe_ids = set()
        for activity in activities:
            self._fetch_and_save(f"/vlog/activities/{activity['id']}")
            if activity.get("recipe"):
                recipe_ids.add(activity["recipe"]["id"])
            article = self._fetch_and_save(f"/articles/{activity['id']}")
            if article:
                recipe_ids.update(_referenced_recipes(article.get("blocks", [])))

        recipes = [self._fetch_and_save(f"/recipes/{recipe_id}") for recipe_id in sorted(recipe_ids)]
        recipes = [r for r in recipes if r]

        # Unit conversion in the recipe card: unit tables, plus the
        # ingredients for their density (volume <-> mass)
        ingredient_ids = {
            i["ingredient_id"] for r in recipes for i in r.get("ingredients") or [] if i.get("ingredient_id")
        }
        for ingredient_id in sorted(ingredient_ids):
            self._fetch_and_save(f"/ingredients/{ingredient_id}")
        self.crawl_exposed_routes(prefixes=("/unit/", "/units/available"))

        self.generate_offline_list(recipes)
        logger.info(
            "Saved %d activities, %d recipes, %d ingredients",
            len(activities), len(recipes), len(ingredient_ids),
        )

    def generate_offline_list(self, recipes):
        """Everything the installed app keeps for offline use: all the data
        (it is small) and the recipe photos, so the cookbook works offline.
        Post images and videos are only kept once viewed."""
        images = set()
        for recipe in recipes:
            images.update(recipe.get("images") or [])
            images.update(step.get("image") for step in recipe.get("instructions") or [] if step.get("image"))
        offline = {
            "api": sorted(set(self._saved_endpoints)),
            "uploads": sorted(f"/uploads/{p}" for p in _upload_paths(sorted(images))),
        }
        self.save_json_file("/vlog/offline", offline)

    def copy_referenced_uploads(self):
        """Copy only the uploaded files the exported JSON points at."""
        upload_folder = getattr(self.fastapi_app.state, 'upload_folder', None)
        if not upload_folder or not Path(upload_folder).exists():
            logger.info("No uploads directory found")
            return
        upload_folder = Path(upload_folder).resolve()

        paths = set()
        for payload in getattr(self, '_saved_payloads', []):
            paths.update(_upload_paths(payload))

        copied = 0
        for rel in sorted(paths):
            src = (upload_folder / rel).resolve()
            if not src.is_file() or upload_folder not in src.parents:
                logger.warning("Referenced upload not found: %s", rel)
                continue
            for dest_root in ("uploads", "api/uploads"):
                dest = self.output_dir / dest_root / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
            copied += 1
        logger.info("Copied %d referenced uploads", copied)

    def create_cname(self, cname):
        if cname:
            (self.output_dir / "CNAME").write_text(cname.strip() + "\n")
            logger.info("Created CNAME for %s", cname)

    def build_frontend(self, base_path="/", api_url="/api", site="okaasan"):
        """Build the React frontend for production."""
        logger.info("Building React frontend...")

        ui_dir = self.base_dir / "okaasan" / "ui"

        if not ui_dir.exists():
            raise FileNotFoundError(
                f"UI source tree not found at {ui_dir}. "
                "Static site generation requires a source install "
                "(pip install -e .), not a wheel."
            )

        logger.info("Installing npm dependencies...")
        result = subprocess.run(
            ["npm", "install"],
            cwd=ui_dir,
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            logger.error(f"npm install failed: {result.stderr}")
            raise Exception("npm install failed")

        logger.info("Building React app...")
        env = os.environ.copy()
        env["VITE_USE_STATIC_MODE"] = "true"
        env["VITE_BASE_PATH"] = base_path
        env["VITE_API_URL"] = api_url
        env["VITE_SITE"] = site

        result = subprocess.run(
            ["npx", "vite", "build"],
            cwd=ui_dir,
            env=env,
            capture_output=True,
            text=True,
        )

        if result.stdout:
            print(result.stdout)

        if result.returncode != 0:
            logger.error(f"Frontend build failed: {result.stderr}")
            raise Exception("Frontend build failed")

        logger.info("Frontend build completed")

    def copy_frontend_build(self):
        """Copy the freshly-built ui/dist to the output directory."""
        logger.info("Copying frontend build...")

        ui_dist = self.base_dir / "okaasan" / "ui" / "dist"

        if not ui_dist.exists():
            logger.error("No frontend build found at %s — run build_frontend first", ui_dist)
            return

        for item in ui_dist.rglob("*"):
            if item.is_file():
                rel_path = item.relative_to(ui_dist)
                dest_path = self.output_dir / rel_path
                dest_path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, dest_path)

        logger.info("Frontend files copied")

    def copy_uploads(self):
        """Copy uploaded files to the static build.

        Uploads are placed both at /uploads/ (matching server paths in the JSON data)
        and at /api/uploads/ (matching the API_BASE_URL prefix the frontend adds).
        """
        logger.info("Copying uploaded files...")

        uploads_src = None

        upload_folder = getattr(self.fastapi_app.state, 'upload_folder', None)
        if upload_folder and Path(upload_folder).exists():
            uploads_src = Path(upload_folder)
        else:
            for candidate in [
                self.base_dir / "uploads",
                self.base_dir / "static" / "uploads",
            ]:
                if candidate.exists():
                    uploads_src = candidate
                    break

        if uploads_src is None:
            logger.info("No uploads directory found")
            return

        uploads_dest = self.output_dir / "uploads"
        shutil.copytree(uploads_src, uploads_dest, dirs_exist_ok=True)

        api_uploads_dest = self.output_dir / "api" / "uploads"
        shutil.copytree(uploads_src, api_uploads_dest, dirs_exist_ok=True)

        logger.info(f"Copied uploads from {uploads_src} to /uploads/ and /api/uploads/")

    def create_spa_fallback(self):
        """Create 404.html for SPA routing on static hosts."""
        index_html = self.output_dir / "index.html"
        if not index_html.exists():
            logger.warning("No index.html found, skipping SPA fallback")
            return

        shutil.copy2(index_html, self.output_dir / "404.html")
        logger.info("Created 404.html for SPA fallback")

    def create_hosting_configs(self):
        """Create configuration files for various hosting providers."""
        (self.output_dir / ".nojekyll").touch()

        (self.output_dir / "_redirects").write_text(
            "/api/* /api/:splat.json 200\n"
            "/* /index.html 200\n"
        )

        vercel_config = {
            "routes": [
                {"src": "/api/(.*)", "dest": "/api/$1.json"},
                {"src": "/(.*)", "dest": "/index.html"},
            ]
        }
        with open(self.output_dir / "vercel.json", 'w') as f:
            json.dump(vercel_config, f, indent=2)

        logger.info("Created hosting configuration files (.nojekyll, _redirects, vercel.json)")

    def create_build_info(self):
        """Create build information file."""
        build_info = {
            "build_time": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "build_type": "static",
        }

        with open(self.output_dir / "build-info.json", 'w') as f:
            json.dump(build_info, f, indent=2)

        logger.info("Created build-info.json")


def _referenced_recipes(blocks):
    for block in blocks:
        if block.get("kind") == "recipe":
            recipe_id = (block.get("data") or {}).get("recipe_id")
            if recipe_id:
                yield int(recipe_id)
        yield from _referenced_recipes(block.get("children") or [])


def _upload_paths(value):
    """Paths relative to the upload folder for every "/uploads/..." string."""
    if isinstance(value, str):
        for prefix in ("/api/uploads/", "/uploads/", "uploads/"):
            if value.startswith(prefix):
                yield value[len(prefix):].split("?")[0]
                return
    elif isinstance(value, dict):
        for item in value.values():
            yield from _upload_paths(item)
    elif isinstance(value, list):
        for item in value:
            yield from _upload_paths(item)


COMMANDS = StaticWebsite
