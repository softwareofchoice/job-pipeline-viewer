# Design decisions

Architecture Decision Records for job-pipeline-viewer. Each one is immutable once
accepted: to change a decision, add a new ADR that supersedes it. Decisions
about the pipeline itself live in
[job-listing-pipeline/docs/decisions.md](https://github.com/softwareofchoice/job-listing-pipeline/blob/main/docs/decisions.md)
(cited here as "pipeline ADR-NNN").

Open questions are listed [at the end](#open-questions).

---

## ADR-001: The site reads the curated tables through Athena, via an API

**Status:** Accepted, 2026-11-29

**Context.** The pipeline exports a daily Parquet snapshot of its finished
tables to `s3://<bucket>/curated/` and describes them in Glue, so Athena can
query them (pipeline ADR-034 to ADR-037). The site needs the ranked list,
details per posting, board health and day-over-day history. The bucket is
private.

**Decision.** A small backend API runs SQL against Athena and returns JSON.
The browser never talks to AWS. Endpoints:

| Endpoint | Reads |
|---|---|
| `GET /api/meta` | dts with a snapshot, latest dt |
| `GET /api/matches?dt=` | `top_matches`, plus each posting's rank on the previous snapshot |
| `GET /api/postings/{key}?dt=` | `posting_scores`, `posting_features`, `postings_history`, and the score on every dt |
| `GET /api/board-health?dt=` | `board_health` + per-board counts from `posting_scores` |
| `GET /api/trends` | daily funnel counts, list turnover, postings opened and closed |
| `POST /api/refresh` | clears the cache (ADR-003) |

- Every query filters on the `dt` partition where it can, so it reads one
  day's file.
- Inputs are validated (dt as `YYYY-MM-DD` and a real date; posting keys as
  `source:company:id`) **and** quoted (`''`) before they reach SQL.
- Arrays are selected as `cast(x as json)`: Athena prints a plain array as
  `[a, b]`, which can't be split safely when a value contains a comma.
- Every Athena result is a string; the client converts each one by its
  reported column type and fails loudly on an unknown type.

**Alternatives.**

- *Static JSON snapshot:* simplest and hostable anywhere, but a separate
  export step and no ad-hoc history queries.
- *Parquet + DuckDB-WASM in the browser:* real SQL without a server, but a
  ~10 MB download, and the files must still be served over HTTP somehow.
- *Local server on `warehouse.duckdb`:* no cloud at all, but only works next
  to the pipeline's working copy, and skips the Athena layer this stage is
  meant to exercise.

**Consequences.** The site always reflects what's in S3, with no copy to keep
in sync. It needs AWS credentials (ADR-004) and network access. A cold page
takes a few seconds (Athena latency) and costs a little per query: the
minimum billed scan is 10 MB, $0.00005 at $5/TB. The SQL is checked by unit
tests for shape and quoting, not by running against real Athena (see Open
questions).

---

## ADR-002: FastAPI backend, React + Vite + TypeScript frontend, local only

**Status:** Accepted, 2026-11-29

**Context.** ADR-001 needs a server, and the site needs sortable tables, a
detail view and charts. The site shows your job search and skill gaps.

**Decision.**

- **API:** Python, FastAPI + boto3 (`api/viewer_api/`): the same language
  and AWS SDK as the pipeline, with generated OpenAPI docs at `/docs`.
- **Frontend:** React 19 + Vite + TypeScript (`web/`), with react-router for
  four pages: matches, posting detail, board health, history. The selected
  snapshot lives in the URL (`?dt=`), so every view can be linked and
  reloaded.
- **Local only:** `uvicorn` on :8000, Vite on :5173. Vite's dev proxy
  forwards `/api` to the API, so there's no CORS setup.
- Filtering and sorting of the day's list happen in the browser
  (`web/src/filters.ts`): a few hundred rows don't need another query.

**Alternatives.**

- *Node/TypeScript API:* one language and shared types, but a different SDK
  and tooling from the pipeline.
- *Streamlit:* about 50 lines for a table, but less control over layout,
  and you'd learn less about how a web app is put together.
- *Vite without a framework:* less to learn, but tables, filters and routing
  would be hand-rolled.
- *Hosting (GitHub Pages, S3 + CloudFront):* deferred. A public site would
  expose your ranked list (see Open questions).

**Consequences.** Two processes to start (see README). TypeScript types in
`web/src/api.ts` are written by hand to match the SQL; a changed column means
editing both `queries.py` and `api.ts`.

---

## ADR-003: Cache results in memory, keyed by the latest dt

**Status:** Accepted, 2026-11-29

**Context.** The curated tables change once a day. Each Athena query takes
1–3 s and is billed with a 10 MB minimum.

**Decision.** `DtCache` (`api/viewer_api/cache.py`) keys every result by
`(latest dt, query name, params)`.

- "What's the latest dt?" is one small query, re-asked at most every
  `JOBPIPE_LATEST_DT_TTL` seconds (default 600). When it changes, all
  entries are dropped.
- Two requests for the same missing key share one query (a lock per key).
- Errors are never cached.
- `POST /api/refresh` (the **Refresh** button) clears everything, e.g. right
  after the pipeline exported a new day.
- The posting detail's four queries run in parallel threads.

**Alternatives.**

- *Athena query result reuse:* built in, but each page load still pays the
  round trip, and reuse has a maximum age.
- *No cache:* the most transparent, but every click waits for Athena.
- *Redis or on-disk cache:* survives restarts, but it's another service, for
  one user on localhost.

**Consequences.** After the first load of the day, pages are instant. A
restart empties the cache. A new snapshot shows up within 10 minutes, or
right away with Refresh. Memory use is bounded by one day's results.

---

## ADR-004: A dedicated read-only IAM user, credentials in a git-ignored .env

**Status:** Accepted, 2026-11-29. Infrastructure: pipeline ADR-040.

**Context.** The API needs AWS credentials to query Athena. The pipeline
user can't query Athena, and your admin profile is far too broad for an app.

**Decision.** The pipeline's Terraform defines `jobpipe-viewer`: Athena in
the `jobpipe` workgroup only (so the 1 GB scan cap applies), read-only Glue,
read `curated/`, read/write `athena-results/`. You create its access key by
hand and put it in this repo's **`.env`**, which is git-ignored
(`.env.example` lists the names). The API loads it with python-dotenv.

**Alternatives.** Your own profile; extending the pipeline user; an assumed
role (see pipeline ADR-040).

**Consequences.** A leaked viewer key can read your curated tables and run
capped queries, but can't change or delete anything.

---

## ADR-005: Hand-written SVG charts with a validated palette

**Status:** Accepted, 2026-11-29

**Context.** The history page and posting detail need a few line and bar
charts. You want to understand every part.

**Decision.** Two small components in `web/src/components/charts.tsx`, with
no charting library:

- `LineChart`: one series, 2px line, crosshair tooltip that snaps to the
  nearest day.
- `BarChart`: grouped bars with rounded tops, 2px gaps, and a tooltip per
  column.

Every chart is wrapped in `ChartCard`, whose **Table** toggle shows the same
numbers as text.

- Colors are CSS variables in `index.css`. Series colors come from a
  colorblind-validated palette, with separate light and dark steps.
- Board status colors (healthy, failing, empty, dead) always come with an
  icon and a label.
- One y-axis per chart: "matches" and "postings tracked" differ by 50×, so
  they are separate charts or tiles.

**Alternatives.**

- *Recharts, Chart.js or ECharts:* less code and more chart types, but most
  of what happens is hidden inside the library.
- *D3:* the standard for custom charts, but a large API to learn for four
  charts.

**Consequences.** About 250 lines to maintain. New chart types mean new
code. A library is worth adopting if charts multiply.

---

## Open questions

1. **Hosting:** if the site should be reachable from anywhere, where and
   behind what auth? A public GitHub Pages site would expose the ranked
   list. The candidates are S3 + CloudFront with auth, or a Lambda behind
   an authorizer. Hosting would also mean moving from a long-lived key to a
   role.
2. **Testing SQL against Athena:** the unit tests use a fake Athena. Options:
   a manual smoke script against the real workgroup, or running the queries
   through DuckDB over the local `data/curated` Parquet. The dialects differ
   slightly.
3. **Generated types:** generate `web/src/api.ts` from FastAPI's OpenAPI
   schema (Pydantic response models) so columns can't drift between Python
   and TypeScript.
