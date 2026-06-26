from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote_plus

import requests
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 8
GRAPH_API_VERSION = "v19.0"


def _clean_query(query: str | None, fallback: str) -> str:
    normalized = (query or "").strip().lstrip("#")
    return normalized or fallback


def _created_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _score_from_counts(mentions: int, engagement: int) -> float:
    # Keep service-local scoring lightweight; live_trends_service recomputes final score.
    return float(max(mentions, 0) + max(engagement, 0))


def fetch_x_trends(*, query: str | None = None, limit: int = 10) -> list[dict[str, Any]]:
    bearer_token = os.getenv("TWITTER_BEARER_TOKEN", "").strip()
    if not bearer_token:
        logger.info("[X] Missing TWITTER_BEARER_TOKEN")
        return []

    search_query = _clean_query(query, "news")
    if not query:
        search_query = "(news OR trending OR viral) lang:en -is:retweet"
    elif not any(operator in search_query for operator in (" lang:", " -is:", " OR ")):
        search_query = f"{search_query} -is:retweet"

    try:
        response = requests.get(
            "https://api.twitter.com/2/tweets/search/recent",
            headers={"Authorization": f"Bearer {bearer_token}"},
            params={
                "query": search_query,
                "max_results": max(10, min(limit, 100)),
                "tweet.fields": "created_at,public_metrics,lang",
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception as exc:
        logger.warning("[X] Failed to fetch recent search: %s", exc)
        return []

    trends: list[dict[str, Any]] = []
    for tweet in payload.get("data", [])[:limit]:
        metrics = tweet.get("public_metrics", {}) or {}
        retweets = int(metrics.get("retweet_count", 0) or 0)
        replies = int(metrics.get("reply_count", 0) or 0)
        likes = int(metrics.get("like_count", 0) or 0)
        quotes = int(metrics.get("quote_count", 0) or 0)
        engagement = likes + retweets + replies + quotes
        tweet_id = str(tweet.get("id", "")).strip()
        title = str(tweet.get("text", "")).strip()
        if not tweet_id or not title:
            continue

        keyword = f"#{search_query.split()[0]}" if query and query.strip().startswith("#") else search_query.split()[0].title()
        trends.append(
            {
                "keyword": keyword,
                "title": title,
                "platform": "X",
                "country": "Global",
                "mentions": replies + retweets + quotes,
                "engagement": engagement,
                "created_at": tweet.get("created_at", ""),
                "source_url": f"https://x.com/i/web/status/{tweet_id}",
                "score": _score_from_counts(replies + retweets + quotes, engagement),
            }
        )

    return trends


def fetch_instagram_trends(*, query: str | None = None, limit: int = 10) -> list[dict[str, Any]]:
    access_token = os.getenv("INSTAGRAM_ACCESS_TOKEN", "").strip()
    user_id = os.getenv("INSTAGRAM_USER_ID", "").strip()
    tag = _clean_query(query, "news").replace(" ", "")
    if not access_token or not user_id or not tag:
        logger.info("[INSTAGRAM] Missing INSTAGRAM_ACCESS_TOKEN or INSTAGRAM_USER_ID")
        return []

    try:
        hashtag_response = requests.get(
            f"https://graph.facebook.com/{GRAPH_API_VERSION}/ig_hashtag_search",
            params={"user_id": user_id, "q": tag, "access_token": access_token},
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        hashtag_response.raise_for_status()
        hashtag_id = (hashtag_response.json().get("data") or [{}])[0].get("id")
        if not hashtag_id:
            return []

        media_response = requests.get(
            f"https://graph.facebook.com/{GRAPH_API_VERSION}/{hashtag_id}/recent_media",
            params={
                "user_id": user_id,
                "fields": "id,caption,comments_count,like_count,media_type,permalink,timestamp",
                "limit": max(1, min(limit, 50)),
                "access_token": access_token,
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        media_response.raise_for_status()
        payload = media_response.json()
    except Exception as exc:
        logger.warning("[INSTAGRAM] Failed to fetch hashtag media for #%s: %s", tag, exc)
        return []

    trends: list[dict[str, Any]] = []
    for media in payload.get("data", [])[:limit]:
        caption = str(media.get("caption", "") or "").strip()
        title = caption[:220] if caption else f"Instagram post tagged #{tag}"
        comments = int(media.get("comments_count", 0) or 0)
        likes = int(media.get("like_count", 0) or 0)
        permalink = media.get("permalink") or f"https://www.instagram.com/explore/tags/{quote_plus(tag.lower())}/"
        trends.append(
            {
                "keyword": f"#{tag}",
                "title": title,
                "platform": "Instagram",
                "country": "Global",
                "mentions": comments,
                "engagement": comments + likes,
                "created_at": media.get("timestamp", ""),
                "source_url": permalink,
                "score": _score_from_counts(comments, comments + likes),
            }
        )

    return trends


def fetch_facebook_trends(*, query: str | None = None, limit: int = 10) -> list[dict[str, Any]]:
    access_token = os.getenv("FACEBOOK_ACCESS_TOKEN", "").strip()
    search_query = _clean_query(query, "news")
    if not access_token:
        logger.info("[FACEBOOK] Missing FACEBOOK_ACCESS_TOKEN")
        return []

    try:
        response = requests.get(
            f"https://graph.facebook.com/{GRAPH_API_VERSION}/search",
            params={
                "type": "page",
                "q": search_query,
                "fields": "id,name,link,fan_count,talking_about_count,category",
                "limit": max(1, min(limit, 25)),
                "access_token": access_token,
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception as exc:
        logger.warning("[FACEBOOK] Failed to fetch Graph search for %s: %s", search_query, exc)
        return []

    trends: list[dict[str, Any]] = []
    for page in payload.get("data", [])[:limit]:
        name = str(page.get("name", "") or "").strip()
        if not name:
            continue
        fans = int(page.get("fan_count", 0) or 0)
        talking_about = int(page.get("talking_about_count", 0) or 0)
        link = page.get("link") or f"https://www.facebook.com/search/top?q={quote_plus(search_query)}"
        trends.append(
            {
                "keyword": search_query.title(),
                "title": f"{name} ({page.get('category', 'Facebook page')})",
                "platform": "Facebook",
                "country": "Global",
                "mentions": talking_about,
                "engagement": fans + talking_about,
                "created_at": _created_now(),
                "source_url": link,
                "score": _score_from_counts(talking_about, fans + talking_about),
            }
        )

    return trends
