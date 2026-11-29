import { useMemo, useState } from 'react'
import { api, type Match } from '../api'
import { emptyFilters, filterMatches, options, sortMatches, type Sort, type SortKey } from '../filters'
import { DtLink, Load, Movement, Skills, fmtScore, useDt } from '../components/ui'
import { useApi } from '../useApi'

export default function MatchesPage() {
  const dt = useDt()
  const result = useApi(() => api.matches(dt), [dt])
  return (
    <Load value={result}>
      {(data) => <MatchesTable dt={data.dt} rows={data.matches} />}
    </Load>
  )
}

const COLUMNS: { key: SortKey | null; label: string; num?: boolean }[] = [
  { key: 'rank', label: '#', num: true },
  { key: 'movement', label: 'Δ' },
  { key: 'score', label: 'Score', num: true },
  { key: 'company_slug', label: 'Company' },
  { key: 'title', label: 'Role' },
  { key: null, label: 'Location' },
  { key: null, label: 'Level' },
  { key: null, label: 'Skills (dashed = required, missing)' },
  { key: 'first_seen_date', label: 'First seen' },
]

function MatchesTable({ dt, rows }: { dt: string; rows: Match[] }) {
  const [filters, setFilters] = useState(emptyFilters)
  const [sort, setSort] = useState<Sort>({ key: 'rank', desc: false })
  const shown = useMemo(() => sortMatches(filterMatches(rows, filters), sort), [rows, filters, sort])
  const seniorities = useMemo(() => options(rows, (m) => m.seniority), [rows])
  const locations = useMemo(() => options(rows, (m) => m.location_match), [rows])
  const newCount = rows.filter((m) => m.is_new).length

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'score' || key === 'first_seen_date' }))

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Top matches</h1>
          <div className="muted">
            {rows.length} postings pass your title and location filters on {dt} · {newCount} first seen that day
          </div>
        </div>
      </div>

      <div className="filters">
        <input type="search" placeholder="Search company, role, skill…" value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })} aria-label="Search" />
        <label>Level
          <select value={filters.seniority} onChange={(e) => setFilters({ ...filters, seniority: e.target.value })}>
            <option value="">any</option>
            {seniorities.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Location
          <select value={filters.location} onChange={(e) => setFilters({ ...filters, location: e.target.value })}>
            <option value="">any</option>
            {locations.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Score ≥
          <input type="number" min={0} max={100} step={5} style={{ width: 70 }} value={filters.minScore}
            onChange={(e) => setFilters({ ...filters, minScore: Number(e.target.value) || 0 })} />
        </label>
        <label>
          <input type="checkbox" checked={filters.newOnly} onChange={(e) => setFilters({ ...filters, newOnly: e.target.checked })} />
          new only
        </label>
        {shown.length !== rows.length && (
          <>
            <span className="muted small">{shown.length} of {rows.length}</span>
            <button className="link small" onClick={() => setFilters(emptyFilters)}>clear</button>
          </>
        )}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.label} className={c.num ? 'num' : ''}
                  aria-sort={c.key && sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                  {c.key ? (
                    <button onClick={() => toggleSort(c.key!)}>
                      {c.label}{sort.key === c.key ? (sort.desc ? ' ↓' : ' ↑') : ''}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => (
              <tr key={m.posting_key}>
                <td className="num">{m.rank}</td>
                <td><Movement rank={m.rank} prev={m.prev_rank} /></td>
                <td className="num"><b>{fmtScore(m.score)}</b></td>
                <td>{m.company_slug}</td>
                <td style={{ minWidth: 240 }}>
                  <DtLink to={`/postings/${encodeURIComponent(m.posting_key)}`}>{m.title}</DtLink>
                  {m.is_new && <span className="badge-new" title="first seen by the pipeline on this day">NEW</span>}
                  {m.why && <div className="why">{m.why}</div>}
                </td>
                <td>{m.location_match ?? '—'}</td>
                <td>{m.seniority ?? '—'}{m.years_min != null && <div className="why">{m.years_min}+ yrs</div>}</td>
                <td style={{ minWidth: 200 }}><Skills have={m.matched_skills} missing={m.missing_required_skills} /></td>
                <td className="small">{m.first_seen_date}</td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={COLUMNS.length} className="muted">Nothing matches these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
