"""AthenaClient against a fake boto3 client: polling, paging, type conversion."""
import pytest

from viewer_api.athena import AthenaClient, AthenaError, convert, parse_result_pages, sql_dt, sql_string


def col(name, type_):
    return {"Name": name, "Type": type_}


def row(*values):
    return {"Data": [{} if v is None else {"VarCharValue": v} for v in values]}


def page(rows, columns=None):
    p = {"ResultSet": {"Rows": rows}}
    if columns:
        p["ResultSet"]["ResultSetMetadata"] = {"ColumnInfo": columns}
    else:
        p["ResultSet"]["ResultSetMetadata"] = {"ColumnInfo": []}
    return p


class FakeBoto:
    def __init__(self, states, pages):
        self.states = list(states)
        self.pages = pages
        self.started = []
        self.stopped = []

    def start_query_execution(self, **kw):
        self.started.append(kw)
        return {"QueryExecutionId": "q1"}

    def get_query_execution(self, QueryExecutionId):
        state = self.states.pop(0) if len(self.states) > 1 else self.states[0]
        return {"QueryExecution": {"Status": {"State": state, "StateChangeReason": "boom"},
                                   "Statistics": {"DataScannedInBytes": 123}}}

    def stop_query_execution(self, QueryExecutionId):
        self.stopped.append(QueryExecutionId)

    def get_paginator(self, name):
        assert name == "get_query_results"
        fake = self

        class P:
            def paginate(self, **kw):
                return iter(fake.pages)
        return P()


COLUMNS = [col("dt", "varchar"), col("n", "bigint"), col("score", "double"),
           col("ok", "boolean"), col("skills", "json"), col("d", "date")]


def test_query_polls_until_succeeded_and_parses_all_pages():
    pages = [
        page([row("dt", "n", "score", "ok", "skills", "d"),  # header row
              row("2026-11-26", "3", "71.5", "true", '["sql", "dbt, core"]', "2026-11-20")], COLUMNS),
        page([row("2026-11-27", None, None, "false", "[]", None)]),
    ]
    boto = FakeBoto(["QUEUED", "RUNNING", "SUCCEEDED"], pages)
    sleeps = []
    client = AthenaClient(boto, workgroup="jobpipe", database="jobpipe", sleep=sleeps.append)

    rows = client.query("select 1")

    assert rows == [
        {"dt": "2026-11-26", "n": 3, "score": 71.5, "ok": True, "skills": ["sql", "dbt, core"], "d": "2026-11-20"},
        {"dt": "2026-11-27", "n": None, "score": None, "ok": False, "skills": [], "d": None},
    ]
    assert boto.started[0]["WorkGroup"] == "jobpipe"
    assert boto.started[0]["QueryExecutionContext"] == {"Database": "jobpipe"}
    assert "ResultConfiguration" not in boto.started[0]  # the workgroup decides (pipeline ADR-037)
    assert sleeps == [0.2, 0.4]  # exponential backoff
    assert client.last_stats.bytes_scanned == 123


def test_failed_query_raises_with_reason():
    client = AthenaClient(FakeBoto(["FAILED"], []), "jobpipe", "jobpipe", sleep=lambda s: None)
    with pytest.raises(AthenaError, match="FAILED: boom"):
        client.query("select broken")


def test_timeout_stops_the_query():
    boto = FakeBoto(["RUNNING"], [])
    client = AthenaClient(boto, "jobpipe", "jobpipe", timeout_s=0, sleep=lambda s: None)
    with pytest.raises(AthenaError, match="timed out"):
        client.query("select slow")
    assert boto.stopped == ["q1"]


def test_unknown_type_fails_loudly():
    with pytest.raises(AthenaError, match="no converter"):
        convert("x", "map")


def test_empty_results():
    assert parse_result_pages([]) == []
    assert parse_result_pages([page([row("dt")], [col("dt", "varchar")])]) == []


def test_sql_string_escapes_quotes():
    assert sql_string("lever:o'brien:1") == "'lever:o''brien:1'"
    with pytest.raises(ValueError):
        sql_string("a\nb")


@pytest.mark.parametrize("bad", ["2026-11-2", "2026-02-31", "2026-11-26' or 1=1 --", ""])
def test_sql_dt_rejects_non_dates(bad):
    with pytest.raises(ValueError):
        sql_dt(bad)
