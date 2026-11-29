import { useParams } from 'react-router-dom'
import { api, type PostingDetail } from '../api'
import { ChartCard, LineChart } from '../components/charts'
import { DtLink, Load, Skills, fmtPct, fmtScore, useDt } from '../components/ui'
import { useApi } from '../useApi'

export default function PostingPage() {
  const { key = '' } = useParams()
  const dt = useDt()
  const result = useApi(() => api.posting(key, dt), [key, dt])
  return (
    <>
      <p className="small"><DtLink to="/">← Top matches</DtLink></p>
      <Load value={result}>{(p) => <Detail p={p} />}</Load>
    </>
  )
}

// The four parts of the 0–100 score (pipeline ADR-024), each 0–1.
const PARTS = [
  { key: 'skill_score', label: 'Skill match' },
  { key: 'experience_score', label: 'Experience fit' },
  { key: 'level_score', label: 'Level fit' },
  { key: 'freshness_score', label: 'Freshness' },
] as const

function Detail({ p }: { p: PostingDetail }) {
  const s = p.score
  const f = p.features
  const v = p.versions[0] // newest version
  const title = s?.title ?? v?.title ?? p.posting_key
  const url = s?.posting_url ?? v?.posting_url
  const [source, company] = p.posting_key.split(':')
  const listed = p.timeline.find((t) => t.dt === p.dt)?.rank

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          <div className="muted">
            {company} · {source} · {s?.location_raw ?? v?.location_raw ?? 'location unknown'}
            {v?.workplace_type && ` · ${v.workplace_type}`}
          </div>
        </div>
        {url && <a href={url} target="_blank" rel="noreferrer"><button>Open posting ↗</button></a>}
      </div>

      {!s && (
        <div className="notice">
          Not a current posting in the {p.dt} snapshot
          {v?.end_reason === 'closed' ? `: it closed on ${v.valid_to}.` : '.'}
        </div>
      )}

      <div className="grid-2">
        {s && (
          <section className="card">
            <h2>Score</h2>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
              <span className="score-big">{fmtScore(s.score)}</span>
              <span className="muted">/ 100 · {listed ? `rank #${listed} on ${p.dt}` : 'not in the ranked list'}</span>
            </div>
            {PARTS.map((part) => (
              <div className="meter" key={part.key}>
                <span className="small">{part.label}</span>
                <div className="meter-track" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={s[part.key]} aria-label={part.label}>
                  <div className="meter-fill" style={{ width: `${s[part.key] * 100}%` }} />
                </div>
                <span className="num small">{fmtPct(s[part.key])}</span>
              </div>
            ))}
            {s.why && <p className="muted small">{s.why}</p>}
          </section>
        )}

        {s && (
          <section className="card">
            <h2>Filters</h2>
            <dl className="facts">
              <dt>Title</dt>
              <dd>{s.passes_title ? '✓ passes' : '✗ filtered out'}
                {s.title_includes?.length ? <span className="muted"> · matched {s.title_includes.join(', ')}</span> : null}
                {s.title_excludes?.length ? <span className="muted"> · excluded by {s.title_excludes.join(', ')}</span> : null}
              </dd>
              <dt>Location</dt>
              <dd>{s.passes_location ? '✓ passes' : '✗ filtered out'}{s.location_match && <span className="muted"> · {s.location_match}</span>}</dd>
              <dt>Board</dt>
              <dd>{s.is_stale ? `✗ stale (last fetched ${s.last_seen_date})` : '✓ fetched recently'}</dd>
              <dt>First seen</dt>
              <dd>{s.first_seen_date} <span className="muted">({s.days_since_first_seen} days before {s.as_of_date})</span></dd>
            </dl>
          </section>
        )}

        <section className="card">
          <h2>Requirements</h2>
          <dl className="facts">
            <dt>Seniority</dt>
            <dd>{f?.seniority ?? s?.seniority ?? '—'}{f?.seniority_source && <span className="muted"> · from {f.seniority_source}</span>}</dd>
            <dt>Experience</dt>
            <dd>{yearsText(f?.years_min ?? s?.years_min, f?.years_max ?? s?.years_max)}
              {f && <span className="muted"> · {f.n_experience_mentions} mention{f.n_experience_mentions === 1 ? '' : 's'}</span>}
            </dd>
            {v?.employment_type && <><dt>Type</dt><dd>{v.employment_type}</dd></>}
            {(v?.department || v?.team) && <><dt>Team</dt><dd>{[v.department, v.team].filter(Boolean).join(' · ')}</dd></>}
          </dl>
          {s && (
            <>
              <h3 style={{ marginTop: 12 }}>Your skills it asks for</h3>
              <Skills have={s.matched_skills} missing={s.missing_required_skills} />
            </>
          )}
          {f && (
            <>
              <h3 style={{ marginTop: 12 }}>All skills found</h3>
              <SkillGroup label="Required" skills={f.skills_required} />
              <SkillGroup label="Preferred" skills={f.skills_preferred} />
              <SkillGroup label="Other mentions" skills={f.skills_unspecified} />
            </>
          )}
        </section>

        <ChartCard
          title="Score over time"
          subtitle="One point per daily snapshot. Freshness halves every 14 days, so scores drift down."
          columns={['dt', 'score', 'rank']}
          rows={p.timeline.map((t) => [t.dt, fmtScore(t.score), t.rank])}
        >
          <LineChart points={p.timeline.map((t) => ({ x: t.dt, y: t.score }))} yMin={0} yMax={100}
            format={(n) => n.toFixed(0)} label="Score" height={180} />
        </ChartCard>
      </div>

      {p.versions.length > 1 && (
        <section className="card">
          <h2>Versions</h2>
          <p className="muted small">The posting changed {p.versions.length - 1} time(s) since the pipeline first saw it (SCD2 history).</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>#</th><th>From</th><th>To</th><th>Ended</th><th>Title</th><th>Location</th></tr></thead>
              <tbody>
                {p.versions.map((ver) => (
                  <tr key={ver.version_number}>
                    <td>{ver.version_number}</td><td>{ver.valid_from}</td><td>{ver.valid_to ?? 'current'}</td>
                    <td>{ver.end_reason ?? '—'}</td><td>{ver.title}</td><td>{ver.location_raw ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {v?.description_text && (
        <section className="card">
          <h2>Description</h2>
          <div className="description">{v.description_text}</div>
        </section>
      )}
    </div>
  )
}

function SkillGroup({ label, skills }: { label: string; skills: string[] | null }) {
  if (!skills?.length) return null
  return (
    <div style={{ display: 'flex', gap: 8, margin: '4px 0', alignItems: 'baseline' }}>
      <span className="small muted" style={{ width: 100, flex: 'none' }}>{label}</span>
      <Skills have={skills} />
    </div>
  )
}

function yearsText(min: number | null | undefined, max: number | null | undefined): string {
  if (min == null && max == null) return 'not stated'
  if (min != null && max != null && min !== max) return `${min}–${max} years`
  return `${min ?? max}+ years`
}
