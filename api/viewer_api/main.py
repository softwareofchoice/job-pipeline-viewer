"""The viewer's JSON API: FastAPI in front of Athena (ADR-001, ADR-002).

    .venv/bin/uvicorn viewer_api.main:app --app-dir api --reload --port 8000

Every endpoint answers from the in-memory cache when it can (ADR-003). Pass
`?dt=YYYY-MM-DD` to look at an older snapshot; without it you get the latest.
Interactive docs: http://localhost:8000/docs
"""
from __future__ import annotations

import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Annotated, Any

from fastapi import FastAPI, HTTPException, Path as PathParam, Query

from . import queries
from .athena import AthenaClient, AthenaError
from .cache import DtCache

log = logging.getLogger("viewer_api")

DT_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
# "<source>:<company slug>:<provider's id>", e.g. lever:spotify:ced2c220-...
POSTING_KEY_RE = re.compile(r"^[a-z]+:[A-Za-z0-9_.\-]+:[A-Za-z0-9_.\-]+$")

DtParam = Annotated[str | None, Query(pattern=DT_PATTERN, description="Snapshot date; default: latest")]


def create_app(client: Any = None, latest_dt_ttl: float | None = None) -> FastAPI:
    """Build the app. Tests pass a fake client; the real one is made lazily."""
    state: dict[str, Any] = {"client": client}

    def athena() -> Any:
        if state["client"] is None:
            state["client"] = AthenaClient.from_env()
        return state["client"]

    def run(sql: str) -> list[dict]:
        try:
            return athena().query(sql)
        except AthenaError as e:
            log.error("%s", e)
            raise HTTPException(status_code=502, detail=f"Athena: {e}") from e

    def fetch_latest_dt() -> str:
        rows = run(queries.LATEST_DT)
        latest = rows[0]["dt"] if rows else None
        if latest is None:
            raise HTTPException(status_code=503, detail="no curated snapshots in Athena yet")
        return latest

    ttl = latest_dt_ttl if latest_dt_ttl is not None else float(os.environ.get("JOBPIPE_LATEST_DT_TTL", "600"))
    cache = DtCache(fetch_latest_dt, latest_dt_ttl=ttl)

    app = FastAPI(title="job-pipeline-viewer API",
                  description="Read-only views of the job-listing-pipeline's curated Athena tables.")
    app.state.cache = cache

    def resolve(dt: str | None) -> str:
        return dt or cache.latest_dt()

    def daily_summary() -> list[dict]:
        return cache.get("daily_summary", None, lambda: run(queries.DAILY_SUMMARY))

    @app.get("/api/meta")
    def meta() -> dict:
        """The latest dt and every dt that has a snapshot (for the date picker)."""
        days = daily_summary()
        return {"latest_dt": cache.latest_dt(), "dts": [d["dt"] for d in days], "cache": cache.info()}

    @app.get("/api/matches")
    def matches(dt: DtParam = None) -> dict:
        d = resolve(dt)
        rows = cache.get("matches", d, lambda: run(queries.matches(d)))
        return {"dt": d, "matches": rows}

    @app.get("/api/postings/{posting_key}")
    def posting(posting_key: Annotated[str, PathParam(max_length=300)], dt: DtParam = None) -> dict:
        if not POSTING_KEY_RE.match(posting_key):
            raise HTTPException(status_code=422, detail="posting_key must look like source:company:id")
        d = resolve(dt)

        def compute() -> dict:
            sqls = {
                "score": queries.posting_score(d, posting_key),
                "features": queries.posting_features(d, posting_key),
                "versions": queries.posting_versions(d, posting_key),
                "timeline": queries.posting_timeline(posting_key),
            }
            # Four independent queries: run them side by side, ~4x faster.
            with ThreadPoolExecutor(max_workers=len(sqls)) as pool:
                futures = {name: pool.submit(run, sql) for name, sql in sqls.items()}
                return {name: f.result() for name, f in futures.items()}

        r = cache.get("posting", (d, posting_key), compute)
        if not r["score"] and not r["versions"]:
            raise HTTPException(status_code=404, detail=f"{posting_key} not in the {d} snapshot")
        return {
            "dt": d,
            "posting_key": posting_key,
            "score": r["score"][0] if r["score"] else None,  # None: not current that day
            "features": r["features"][0] if r["features"] else None,
            "versions": r["versions"],
            "timeline": r["timeline"],
        }

    @app.get("/api/board-health")
    def board_health(dt: DtParam = None) -> dict:
        d = resolve(dt)
        rows = cache.get("board_health", d, lambda: run(queries.board_health(d)))
        return {"dt": d, "boards": rows}

    @app.get("/api/trends")
    def trends() -> dict:
        """Day-over-day history across all snapshots."""
        latest = cache.latest_dt()
        days = daily_summary()
        membership = cache.get("membership", None, lambda: run(queries.MATCH_MEMBERSHIP))
        events = cache.get("opened_closed", latest, lambda: run(queries.opened_closed(latest)))
        return {
            "latest_dt": latest,
            "days": days,
            "list_changes": list_changes(membership),
            "opened_closed": events,
        }

    @app.post("/api/refresh")
    def refresh() -> dict:
        """Forget cached results, e.g. right after the pipeline exported a new day."""
        cache.clear()
        return {"latest_dt": cache.latest_dt()}

    return app


def list_changes(membership: list[dict]) -> list[dict]:
    """For each dt: how many postings entered and left the ranked list,
    compared with the previous snapshot (not necessarily the previous day)."""
    by_dt: dict[str, set[str]] = {}
    for r in membership:
        by_dt.setdefault(r["dt"], set()).add(r["posting_key"])
    out, prev = [], None
    for d in sorted(by_dt):
        keys = by_dt[d]
        out.append({
            "dt": d,
            "listed": len(keys),
            "entered": None if prev is None else len(keys - prev),
            "left": None if prev is None else len(prev - keys),
        })
        prev = keys
    return out


def _load_env() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    # The repo root's .env (ADR-005), wherever uvicorn was started from.
    load_dotenv(Path(__file__).resolve().parents[2] / ".env")


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
_load_env()
app = create_app()
