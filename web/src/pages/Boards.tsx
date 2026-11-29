import { useMemo, useState } from 'react'
import { api, type Board, type BoardStatus } from '../api'
import { Load, StatusBadge, useDt } from '../components/ui'
import { useApi } from '../useApi'

export default function BoardsPage() {
  const dt = useDt()
  const result = useApi(() => api.boards(dt), [dt])
  return <Load value={result}>{(d) => <Boards dt={d.dt} boards={d.boards} />}</Load>
}

const ORDER: BoardStatus[] = ['dead', 'failing', 'empty', 'never_fetched', 'healthy', 'inactive', 'removed']

function Boards({ dt, boards }: { dt: string; boards: Board[] }) {
  const [status, setStatus] = useState<string>('')
  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const b of boards) c.set(b.status, (c.get(b.status) ?? 0) + 1)
    return c
  }, [boards])
  const shown = status ? boards.filter((b) => b.status === status) : boards
  const attention = (counts.get('dead') ?? 0) + (counts.get('failing') ?? 0) + (counts.get('empty') ?? 0)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Board health</h1>
          <div className="muted">
            {boards.length} job boards on {dt}.{' '}
            {attention ? `${attention} need attention: set active=false in config/companies.csv for dead ones.` : 'All active boards are fine.'}
          </div>
        </div>
      </div>

      <div className="tiles">
        {ORDER.filter((s) => counts.get(s)).map((s) => (
          <button key={s} className="tile" style={{ textAlign: 'left', outline: status === s ? '2px solid var(--accent)' : undefined }}
            onClick={() => setStatus(status === s ? '' : s)} aria-pressed={status === s}>
            <div className="label"><StatusBadge status={s} /></div>
            <div className="value">{counts.get(s)}</div>
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Status</th><th>Board</th><th className="num">Postings</th><th className="num">Matches</th>
              <th>Last success</th><th>Last outcome</th><th>Why</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={`${b.source}:${b.company_slug}`}>
                <td><StatusBadge status={b.status} /></td>
                <td>
                  {b.company_name ?? b.company_slug}
                  <div className="why">{b.source}:{b.company_slug}{!b.is_active && ' · active=false'}</div>
                </td>
                <td className="num">{b.current_postings}</td>
                <td className="num">{b.matches}</td>
                <td className="small">{b.last_success_date ?? 'never'}</td>
                <td className="small">
                  {b.last_outcome ?? '—'}
                  {b.last_error_http_status != null && ` (HTTP ${b.last_error_http_status})`}
                  {b.failed_days_in_a_row > 0 && <div className="why">{b.failed_days_in_a_row} failed day(s) in a row</div>}
                </td>
                <td className="small" style={{ maxWidth: 320 }}>
                  {b.status_reason ?? '—'}
                  {b.last_error && <div className="why" title={b.last_error}>{truncate(b.last_error, 120)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)
