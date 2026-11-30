# job-pipeline-viewer

A local website for browsing the job postings ranked by
[job-listing-pipeline](https://github.com/softwareofchoice/job-listing-pipeline).
It reads the pipeline's curated Athena tables, so it shows whatever the
pipeline last exported to S3.

```
browser ──> Vite (localhost:5173) ──/api──> FastAPI (localhost:8000) ──> Athena ──> s3://…/curated/*.parquet
             React + TypeScript              in-memory cache per dt       workgroup jobpipe (1 GB cap)
```

Design decisions and their trade-offs: [docs/decisions.md](docs/decisions.md).

## Pages

- **Matches**: today's ranked list (`top_matches`). Search, filter by
  level, location, score and new-only, and sort any column. Δ shows the
  movement since the previous snapshot.
- **Posting detail**: the score breakdown, why it passed the filters, the
  skills found (required, preferred, other), score over time, every SCD2
  version, and the description.
- **Board health**: the status of each job board (healthy, failing, dead,
  empty), with postings and matches per board.
- **History**: matches per day, list turnover, postings opened and closed,
  and average score.

The **Snapshot** picker shows any earlier day (`?dt=` in the URL). The
**Refresh** button drops cached results.

## Setup

Prerequisites: the pipeline's Stage 5c is running (curated Parquet in S3,
Glue tables, Athena workgroup), Python 3.11+, and Node 20+.

1. **AWS access.** This repo's Terraform creates the read-only
   `jobpipe-viewer` IAM user (ADR-004, ADR-006). It only looks up the
   pipeline's bucket, Glue tables and Athena workgroup, so apply the
   pipeline's stack first. Use your own admin profile, not the `.env` key:

   ```bash
   cp infra/terraform/backend.hcl.example infra/terraform/backend.hcl   # same values as the pipeline's
   terraform -chdir=infra/terraform init -backend-config=backend.hcl
   terraform -chdir=infra/terraform plan      # read it: creates 1 user, 1 policy, 1 attachment
   terraform -chdir=infra/terraform apply
   aws iam create-access-key --user-name "$(terraform -chdir=infra/terraform output -raw viewer_user)"
   cp .env.example .env        # paste the key into .env (git-ignored)
   ```

   Commit the `infra/terraform/.terraform.lock.hcl` that `init` creates.

2. **Install.**

   ```bash
   python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
   npm --prefix web install
   ```

## Run

Two terminals, from the repo root:

```bash
.venv/bin/uvicorn viewer_api.main:app --app-dir api --reload --port 8000   # API; docs at localhost:8000/docs
npm --prefix web run dev                                                  # site at localhost:5173
```

## Test

```bash
.venv/bin/pytest -q          # API: Athena client, cache, endpoints (fake Athena, no AWS needed)
npm --prefix web test        # frontend: filtering and sorting
npm --prefix web run build   # type-check + production build
```

## Layout

```
api/viewer_api/athena.py    start query -> poll -> page results -> typed rows
api/viewer_api/queries.py   the SQL behind each endpoint
api/viewer_api/cache.py     results cached per latest dt (ADR-003)
api/viewer_api/main.py      FastAPI endpoints
web/src/api.ts              response types + fetch helpers
web/src/filters.ts          list filtering and sorting (pure functions)
web/src/pages/              Matches, Posting, Boards, Trends
web/src/components/         charts (hand-written SVG) and shared UI
infra/terraform/            the jobpipe-viewer IAM user (ADR-006)
```
