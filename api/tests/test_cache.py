import threading
import time

from viewer_api.cache import DtCache


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_results_are_reused_until_a_new_dt_appears():
    latest = {"dt": "2026-11-26"}
    clock = Clock()
    calls = []
    cache = DtCache(lambda: latest["dt"], latest_dt_ttl=60, clock=clock)

    def compute():
        calls.append(1)
        return len(calls)

    assert cache.get("matches", None, compute) == 1
    assert cache.get("matches", None, compute) == 1  # hit

    latest["dt"] = "2026-11-27"
    assert cache.get("matches", None, compute) == 1  # latest dt not re-checked within TTL

    clock.t = 61
    assert cache.get("matches", None, compute) == 2  # new dt -> recomputed
    assert cache.info()["entries"] == 1  # the old dt's entry was dropped


def test_latest_dt_is_checked_at_most_once_per_ttl():
    clock = Clock()
    checks = []
    cache = DtCache(lambda: checks.append(1) or "2026-11-26", latest_dt_ttl=60, clock=clock)
    for _ in range(5):
        cache.latest_dt()
    assert len(checks) == 1
    clock.t = 60
    cache.latest_dt()
    assert len(checks) == 2


def test_errors_are_not_cached():
    cache = DtCache(lambda: "2026-11-26")
    attempts = []

    def flaky():
        attempts.append(1)
        if len(attempts) == 1:
            raise RuntimeError("athena down")
        return "ok"

    try:
        cache.get("x", None, flaky)
    except RuntimeError:
        pass
    assert cache.get("x", None, flaky) == "ok"


def test_concurrent_misses_compute_once():
    cache = DtCache(lambda: "2026-11-26")
    calls = []

    def slow():
        calls.append(1)
        time.sleep(0.05)
        return "v"

    threads = [threading.Thread(target=cache.get, args=("x", None, slow)) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(calls) == 1


def test_clear_forgets_everything():
    checks = []
    cache = DtCache(lambda: checks.append(1) or "2026-11-26")
    cache.get("x", None, lambda: 1)
    cache.clear()
    assert cache.info()["entries"] == 0
    cache.latest_dt()
    assert len(checks) == 2
