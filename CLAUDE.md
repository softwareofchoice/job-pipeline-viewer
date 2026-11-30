# job-pipeline-viewer

A local website over the job-listing-pipeline's curated Athena tables. Part
of a learning project: the owner wants to fully understand each part.

## Working conventions

- **Ask before implementing a feature for the first time.** Lay out the design
  options and trade-offs and let the owner choose before writing code.
- **Record every design decision in [docs/decisions.md](docs/decisions.md)**
  as a new ADR (next number, Context / Decision / Alternatives / Consequences,
  dated). Never rewrite an accepted ADR: add one that supersedes it. Move
  items out of "Open questions" when they're decided. The viewer's infra lives
  in `infra/terraform/` here (ADR-006); it only looks up the pipeline's
  resources and never changes the job-listing-pipeline repo.
- Never commit secrets. AWS keys live in the git-ignored `.env` (ADR-004);
  add new variable names, without values, to `.env.example`.
- When a column changes, update `api/viewer_api/queries.py` and
  `web/src/api.ts` together.

## Commands

```bash
.venv/bin/pytest -q
.venv/bin/uvicorn viewer_api.main:app --app-dir api --reload --port 8000
npm --prefix web run dev      # localhost:5173, proxies /api to :8000
npm --prefix web test
npm --prefix web run build
npm --prefix web run lint
terraform -chdir=infra/terraform plan   # init: see README
```
