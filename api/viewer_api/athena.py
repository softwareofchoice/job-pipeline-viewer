"""Run a SQL query in Athena and return typed rows (ADR-001).

Athena is asynchronous: you start a query, poll until it finishes, then page
through the results. Every value comes back as a string, so we convert each
column using the type Athena reports for it.

    client = AthenaClient.from_env()
    rows = client.query("select dt, count(*) as n from top_matches group by dt")
    # [{"dt": "2026-11-26", "n": 212}, ...]

Arrays are selected as JSON (`cast(x as json)`, see queries.py), because
Athena prints a plain array as "[a, b]", which can't be split safely when a
value contains a comma.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Any, Callable

log = logging.getLogger("viewer_api.athena")


class AthenaError(RuntimeError):
    """A query failed, was cancelled, or took too long."""


def sql_string(value: str) -> str:
    """Quote a value as a SQL string literal ('it''s').

    Callers also validate their inputs (see main.py); this is the second line
    of defence against SQL injection, since Athena has no bound parameters
    for string values that stop a quote from ending the literal.
    """
    if any(ord(c) < 32 for c in value):
        raise ValueError("control characters are not allowed in query values")
    return "'" + value.replace("'", "''") + "'"


DT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def sql_dt(value: str) -> str:
    """A dt partition value ('YYYY-MM-DD'), checked, as a SQL literal."""
    if not DT_RE.match(value):
        raise ValueError(f"not a dt: {value!r}")
    dt.date.fromisoformat(value)  # also rejects 2026-02-31
    return f"'{value}'"


# Athena type name -> how to turn its string into a Python value.
def _bool(s: str) -> bool:
    return s == "true"


CONVERTERS: dict[str, Callable[[str], Any]] = {
    "varchar": str,
    "char": str,
    "string": str,
    "bigint": int,
    "integer": int,
    "int": int,
    "smallint": int,
    "tinyint": int,
    "double": float,
    "float": float,
    "real": float,
    "decimal": float,
    "boolean": _bool,
    "date": str,  # already ISO 'YYYY-MM-DD', which is what the JSON API sends
    "timestamp": str,
    "json": json.loads,
}


def convert(value: str | None, athena_type: str) -> Any:
    """One result cell to a Python value. A missing VarCharValue means NULL."""
    if value is None:
        return None
    try:
        return CONVERTERS[athena_type](value)
    except KeyError:
        # Fail loudly: a new type needs a deliberate converter, not a guess.
        raise AthenaError(f"no converter for Athena type {athena_type!r}") from None


def parse_result_pages(pages: list[dict]) -> list[dict]:
    """GetQueryResults pages -> list of {column: value}.

    The first row of the first page repeats the column names (for SELECT
    queries); it's skipped.
    """
    if not pages:
        return []
    columns = pages[0]["ResultSet"]["ResultSetMetadata"]["ColumnInfo"]
    names = [c["Name"] for c in columns]
    types = [c["Type"] for c in columns]
    rows = []
    for i, page in enumerate(pages):
        data = page["ResultSet"]["Rows"]
        if i == 0:
            data = data[1:]  # header row
        for r in data:
            cells = [d.get("VarCharValue") for d in r["Data"]]
            rows.append({n: convert(v, t) for n, v, t in zip(names, cells, types)})
    return rows


@dataclass
class QueryStats:
    query_execution_id: str
    bytes_scanned: int
    engine_ms: int
    total_ms: int


class AthenaClient:
    TERMINAL = {"SUCCEEDED", "FAILED", "CANCELLED"}

    def __init__(self, boto_client, workgroup: str, database: str,
                 timeout_s: float = 60.0, sleep: Callable[[float], None] = time.sleep):
        self._athena = boto_client
        self.workgroup = workgroup
        self.database = database
        self.timeout_s = timeout_s
        self._sleep = sleep
        self.last_stats: QueryStats | None = None

    @classmethod
    def from_env(cls) -> "AthenaClient":
        import boto3  # imported here so tests never need AWS configured

        region = os.environ.get("AWS_REGION", "us-east-2")
        return cls(
            boto3.client("athena", region_name=region),
            workgroup=os.environ.get("JOBPIPE_ATHENA_WORKGROUP", "jobpipe"),
            database=os.environ.get("JOBPIPE_ATHENA_DATABASE", "jobpipe"),
        )

    def query(self, sql: str) -> list[dict]:
        start = time.monotonic()
        # No ResultConfiguration: the workgroup enforces the output location
        # and the 1 GB scan cap (pipeline ADR-037).
        qid = self._athena.start_query_execution(
            QueryString=sql,
            WorkGroup=self.workgroup,
            QueryExecutionContext={"Database": self.database},
        )["QueryExecutionId"]

        execution = self._wait(qid, start)
        pages = list(self._athena.get_paginator("get_query_results")
                     .paginate(QueryExecutionId=qid, PaginationConfig={"PageSize": 1000}))
        rows = parse_result_pages(pages)

        stats = execution.get("Statistics", {})
        self.last_stats = QueryStats(
            query_execution_id=qid,
            bytes_scanned=stats.get("DataScannedInBytes", 0),
            engine_ms=stats.get("EngineExecutionTimeInMillis", 0),
            total_ms=int((time.monotonic() - start) * 1000),
        )
        log.info("athena %s: %d rows, %d bytes scanned, %d ms",
                 qid, len(rows), self.last_stats.bytes_scanned, self.last_stats.total_ms)
        return rows

    def _wait(self, qid: str, start: float) -> dict:
        delay = 0.2
        while True:
            execution = self._athena.get_query_execution(QueryExecutionId=qid)["QueryExecution"]
            status = execution["Status"]
            state = status["State"]
            if state == "SUCCEEDED":
                return execution
            if state in self.TERMINAL:
                reason = status.get("StateChangeReason", "no reason given")
                raise AthenaError(f"query {qid} {state}: {reason}")
            if time.monotonic() - start > self.timeout_s:
                self._athena.stop_query_execution(QueryExecutionId=qid)
                raise AthenaError(f"query {qid} timed out after {self.timeout_s:.0f}s")
            self._sleep(delay)
            delay = min(delay * 2, 2.0)  # 0.2, 0.4, 0.8, 1.6, 2, 2, ...
