"""Vlog companion blog built on top of articles.

Every post is an activity: a top level article (``article_kind == "activity"``)
with one video, linked to the data it is about.

    extension = {
        "type": "running" | "cooking",   # sport types match Garmin's activity_type
        "date": "2026-10-29",
        "youtube": "<url or id>",
        "weight": 72.5,                  # kg, entered by hand on sport activities
        "garmin_id": 432,                # health_activities._id (sports)
        "recipe_id": 12,                 # recipes._id (cooking)
    }

Posts are written in the Vlog Studio (``/vlog-studio`` in okaasan, see
``ui/src/vlog/VlogStudio.tsx``) or created by scripts with
``POST /vlog/activities``.

Health data lives in a private database, so nothing here is ``@expose``'d:
``okaasan static --site vlog`` fetches exactly the activities that are
published, and only the health rows they link to leave the machine.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .models import Article
from .routes import get_db
from ..query_context import is_public_only

router = APIRouter()

ACTIVITY = "activity"
COOKING = "cooking"
NON_SPORT = {COOKING, "project"}


def _ext(article):
    return article.extension or {}


def _activity_date(article):
    ext = _ext(article)
    if ext.get("date"):
        return ext["date"]
    return article.created_at.date().isoformat() if article.created_at else None


def _is_sport(article):
    kind = _ext(article).get("type")
    return bool(kind) and kind not in NON_SPORT


def _sport_stats(garmin):
    summary = garmin.summary or {}
    return {
        "garmin_id": garmin._id,
        "activity_type": garmin.activity_type,
        "start_time": garmin.start_time.isoformat() if garmin.start_time else None,
        "duration_s": garmin.duration_seconds,
        "distance_m": garmin.distance_m,
        "calories": garmin.calories,
        "avg_hr": garmin.avg_hr,
        "max_hr": garmin.max_hr,
        "elevation_gain_m": summary.get("elevation_gain"),
        "steps": summary.get("steps"),
    }


def _recipe_calories(recipes_db, recipe):
    """Calories per serving estimated from the ingredients.

    ``partial`` is set when some ingredients could not be weighed or have no
    nutrition data, in which case the estimate is low."""
    from ..recipe.nutrition_calculator import calculate_recipe_nutrition

    result = calculate_recipe_nutrition(recipes_db, recipe._id)
    per_unit = next(
        (c["quantity"] for c in result.get("compositions", []) if c.get("kind") == "Calories"),
        None,
    )
    if per_unit is None:
        return None

    normalization = result.get("normalization") or {}
    if normalization.get("type") == "per_portion":
        per_serving = per_unit
    else:
        total_weight_g = result.get("total_weight_g")
        if not total_weight_g or not recipe.servings:
            return None
        per_serving = per_unit * total_weight_g / 100 / recipe.servings

    return {
        "per_serving": round(per_serving),
        "partial": bool(result.get("missing_nutrition_ingredients")),
    }


def _recipe_info(recipes_db, recipe_id):
    from ..recipe.models import Recipe

    recipe = recipes_db.get(Recipe, recipe_id)
    if recipe is None:
        return None
    images = recipe.images or []
    return {
        "id": recipe._id,
        "title": recipe.title,
        "image": images[0] if images else None,
        "servings": recipe.servings,
        "calories": _recipe_calories(recipes_db, recipe),
    }


class _Linked:
    """Sessions on the health and recipe databases, opened on first use."""

    def __init__(self, request):
        self.state = request.app.state
        self.sessions = {}

    def session(self, attr):
        if attr not in self.sessions:
            self.sessions[attr] = getattr(self.state, attr)()
        return self.sessions[attr]

    def garmin(self, garmin_id):
        from ..health.models import HealthActivity
        return self.session("HealthSessionLocal").get(HealthActivity, garmin_id)

    def recipe(self, recipe_id):
        return _recipe_info(self.session("RecipesSessionLocal"), recipe_id)

    def close(self):
        for session in self.sessions.values():
            session.close()


def get_linked(request: Request):
    linked = _Linked(request)
    try:
        yield linked
    finally:
        linked.close()


def _activity_summary(article, linked):
    ext = _ext(article)
    summary = {
        "id": article._id,
        "title": article.title,
        "type": ext.get("type"),
        "date": _activity_date(article),
        "youtube": ext.get("youtube"),
        "weight": ext.get("weight"),
        "tags": article.tags or [],
        "public": bool(article.public),
        "sport": None,
        "recipe": None,
    }
    if _is_sport(article) and ext.get("garmin_id"):
        garmin = linked.garmin(ext["garmin_id"])
        if garmin is not None:
            summary["sport"] = _sport_stats(garmin)
    if ext.get("type") == COOKING and ext.get("recipe_id"):
        summary["recipe"] = linked.recipe(ext["recipe_id"])
    return summary


def _activities(db):
    query = db.query(Article).filter(Article.article_kind == ACTIVITY, Article.parent.is_(None))
    if is_public_only():
        query = query.filter(Article.public == True)
    activities = query.all()
    activities.sort(key=lambda a: (_activity_date(a) or "", a._id), reverse=True)
    return activities


@router.get("/vlog/activities")
def get_activities(db: Session = Depends(get_db), linked: _Linked = Depends(get_linked)):
    """Every activity, most recent first, with the stats of what it links to.
    Summary pages (runs, cookbook) are built client side from this list."""
    return [_activity_summary(a, linked) for a in _activities(db)]


EXTENSION_FIELDS = ("type", "date", "youtube", "weight", "garmin_id", "recipe_id")


@router.post("/vlog/activities", status_code=201)
async def create_activity(request: Request, db: Session = Depends(get_db), linked: _Linked = Depends(get_linked)):
    """Create a post in one call, from the studio or a script.

        {"title": "...", "type": "running", "date": "2026-11-22",
         "youtube": "...", "garmin_id": 432, "public": false}

    Fields left out are simply not set; posts start as drafts."""
    data = await request.json()
    article = Article(
        title=data.get("title") or "Untitled",
        tags=data.get("tags") or [],
        extension={k: data[k] for k in EXTENSION_FIELDS if data.get(k) is not None},
        public=bool(data.get("public", False)),
        article_kind=ACTIVITY,
    )
    db.add(article)
    db.commit()
    return _activity_summary(article, linked)


@router.get("/vlog/activities/{activity_id}")
def get_activity(activity_id: int, db: Session = Depends(get_db), linked: _Linked = Depends(get_linked)):
    """One activity with its heavier data, e.g. the heart rate curve."""
    query = db.query(Article).filter(Article._id == activity_id, Article.article_kind == ACTIVITY)
    if is_public_only():
        query = query.filter(Article.public == True)
    article = query.first()
    if article is None:
        raise HTTPException(status_code=404, detail="Activity not found")

    activity = _activity_summary(article, linked)
    activity["heart_rate"] = []

    sport = activity["sport"]
    if sport and sport["start_time"] and sport["duration_s"]:
        from ..health.models import HealthMetric

        garmin = linked.garmin(sport["garmin_id"])
        start = garmin.start_time
        end = start + timedelta(seconds=garmin.duration_seconds)
        rows = (
            linked.session("HealthSessionLocal").query(HealthMetric)
            .filter(
                HealthMetric.metric_type == "heart_rate",
                HealthMetric.timestamp >= start,
                HealthMetric.timestamp <= end,
            )
            .order_by(HealthMetric.timestamp)
            .all()
        )
        # Seconds since the start rather than wall clock times
        activity["heart_rate"] = [
            [round((r.timestamp - start).total_seconds()), r.value] for r in rows
        ]
    return activity


@router.get("/vlog/garmin-activities")
def get_garmin_activities(type: str, date: str, linked: _Linked = Depends(get_linked)):
    """Garmin activities around a date, to link one to an activity post."""
    from datetime import date as Date, datetime
    from ..health.models import HealthActivity

    day = Date.fromisoformat(date)
    start = datetime.combine(day - timedelta(days=3), datetime.min.time())
    end = datetime.combine(day + timedelta(days=4), datetime.min.time())
    rows = (
        linked.session("HealthSessionLocal").query(HealthActivity)
        .filter(
            HealthActivity.activity_type == type,
            HealthActivity.start_time >= start,
            HealthActivity.start_time < end,
        )
        .order_by(HealthActivity.start_time.desc())
        .all()
    )
    return [_sport_stats(r) for r in rows]
