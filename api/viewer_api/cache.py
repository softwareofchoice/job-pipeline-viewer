"""In-memory cache of query results, keyed by the latest dt (ADR-003).

The curated tables change once a day, when the pipeline exports a new `dt`
snapshot. So a result can be reused until a newer dt appears:

    key = (latest_dt, query name, params)

Only "what is the latest dt?" needs re-checking, and that's one tiny query
every `latest_dt_ttl` seconds. When it returns a new dt, every key changes,
and entries for older dts are dropped.

Two requests for the same uncached key wait on one Athena query instead of
starting two (a per-key lock: "single flight").
"""
from __future__ import annotations

import threading
import time
from typing import Any, Callable, Hashable


class DtCache:
    def __init__(self, fetch_latest_dt: Callable[[], str], latest_dt_ttl: float = 600.0,
                 clock: Callable[[], float] = time.monotonic):
        self._fetch_latest_dt = fetch_latest_dt
        self._ttl = latest_dt_ttl
        self._clock = clock
        self._lock = threading.Lock()
        self._latest: str | None = None
        self._latest_checked_at = float("-inf")
        self._values: dict[tuple, Any] = {}
        self._key_locks: dict[tuple, threading.Lock] = {}
        self.hits = 0
        self.misses = 0

    def latest_dt(self) -> str:
        with self._lock:
            fresh = self._clock() - self._latest_checked_at < self._ttl
            if self._latest is not None and fresh:
                return self._latest
        latest = self._fetch_latest_dt()  # outside the lock: it's a network call
        with self._lock:
            if latest != self._latest:
                # A new snapshot: everything cached for the old one is stale.
                self._values.clear()
                self._key_locks.clear()
            self._latest = latest
            self._latest_checked_at = self._clock()
        return latest

    def get(self, name: str, params: Hashable, compute: Callable[[], Any]) -> Any:
        key = (self.latest_dt(), name, params)
        with self._lock:
            if key in self._values:
                self.hits += 1
                return self._values[key]
            key_lock = self._key_locks.setdefault(key, threading.Lock())
        with key_lock:
            with self._lock:
                if key in self._values:  # another request computed it meanwhile
                    self.hits += 1
                    return self._values[key]
            value = compute()  # an exception caches nothing
            with self._lock:
                self.misses += 1
                if key[0] == self._latest:  # don't store results for a dt that just went stale
                    self._values[key] = value
            return value

    def clear(self) -> None:
        """Forget everything, including the latest dt (POST /api/refresh)."""
        with self._lock:
            self._values.clear()
            self._key_locks.clear()
            self._latest = None
            self._latest_checked_at = float("-inf")

    def info(self) -> dict:
        with self._lock:
            return {"latest_dt": self._latest, "entries": len(self._values),
                    "hits": self.hits, "misses": self.misses}
