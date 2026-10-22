"""Vlog companion blog built on top of articles.

An episode is a top level article (``article_kind == "episode"``), one per
day/week, holding the YouTube video in its extension. Its chapters are child
articles (``article_kind == "chapter"``): standalone posts with a topic and
the timestamp range they cover in the episode video.

    episode.extension = {"date": "2026-10-21", "youtube": "<url or id>"}
    chapter.extension = {"topic": "cooking", "start": 754, "end": 1320}

These routes only return summaries for listing/filtering; full content is
served by ``/articles/{id}``.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from .models import Article
from .routes import get_db
from ..decorators import expose
from ..query_context import is_public_only

router = APIRouter()

EPISODE = "episode"
CHAPTER = "chapter"


def _episode_date(article):
    ext = article.extension or {}
    if ext.get("date"):
        return ext["date"]
    return article.created_at.date().isoformat() if article.created_at else None


def _chapter_summary(chapter, episode):
    ext = chapter.extension or {}
    return {
        "id": chapter._id,
        "title": chapter.title,
        "tags": chapter.tags or [],
        "topic": ext.get("topic"),
        "start": ext.get("start"),
        "end": ext.get("end"),
        "sequence": chapter.sequence,
        "episode": {
            "id": episode._id,
            "title": episode.title,
            "date": _episode_date(episode),
        },
    }


def _episode_summary(episode, chapters):
    ext = episode.extension or {}
    return {
        "id": episode._id,
        "title": episode.title,
        "date": _episode_date(episode),
        "youtube": ext.get("youtube"),
        "tags": episode.tags or [],
        "chapters": [_chapter_summary(c, episode) for c in chapters],
    }


def _sorted_chapters(chapters):
    # Chapters follow the video, fall back on creation order
    return sorted(chapters, key=lambda c: ((c.extension or {}).get("start") or 0, c._id))


def _load_episodes(db):
    query = db.query(Article).filter(Article.article_kind == EPISODE)
    if is_public_only():
        query = query.filter(Article.public == True)
    episodes = query.all()

    chapters_by_episode = {e._id: [] for e in episodes}
    if episodes:
        query = db.query(Article).filter(
            Article.article_kind == CHAPTER,
            Article.parent.in_(list(chapters_by_episode.keys())),
        )
        if is_public_only():
            query = query.filter(Article.public == True)
        for chapter in query.all():
            chapters_by_episode[chapter.parent].append(chapter)

    episodes.sort(key=lambda e: (_episode_date(e) or "", e._id), reverse=True)
    return [(e, _sorted_chapters(chapters_by_episode[e._id])) for e in episodes]


@router.get("/vlog/episodes")
@expose()
def get_episodes(db: Session = Depends(get_db)):
    """Episodes, most recent first, each with its chapter summaries."""
    return [_episode_summary(e, chapters) for e, chapters in _load_episodes(db)]


@router.get("/vlog/chapters")
@expose()
def get_chapters(db: Session = Depends(get_db)):
    """Every chapter, most recent episode first; filtered by topic client side
    so the static build only needs this one file."""
    return [
        _chapter_summary(c, e)
        for e, chapters in _load_episodes(db)
        for c in chapters
    ]
