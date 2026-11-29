import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { BoardStatus } from '../api'
import type { Loadable } from '../useApi'

export const fmtScore = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1))
export const fmtPct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`)

/** The selected snapshot, from ?dt= in the URL (null = latest). */
export function useDt(): string | null {
  const [params] = useSearchParams()
  return params.get('dt')
}

/** A link that keeps the current ?dt=, so moving between pages stays on one day. */
export function DtLink({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const dt = useDt()
  return <Link className={className} to={dt ? `${to}?dt=${dt}` : to}>{children}</Link>
}

/** Render loading / error states, or the children once the data is ready. */
export function Load<T>({ value, children }: { value: Loadable<T>; children: (data: T) => ReactNode }) {
  if (value.state === 'loading') {
    return <p className="muted">Loading… (the first query of the day goes to Athena and takes a few seconds)</p>
  }
  if (value.state === 'error') {
    return (
      <div className="notice error">
        <b>Couldn't load this.</b> {value.error.message}
        <p className="muted small" style={{ marginBottom: 0 }}>
          Is the API running (<code>uvicorn viewer_api.main:app --app-dir api</code>) and is <code>.env</code> set up?
        </p>
      </div>
    )
  }
  return <>{children(value.data)}</>
}

export function Skills({ have, missing }: { have?: string[] | null; missing?: string[] | null }) {
  if (!have?.length && !missing?.length) return <span className="muted">—</span>
  return (
    <span className="chips">
      {(have ?? []).map((s) => <span className="chip" key={`h${s}`}>{s}</span>)}
      {(missing ?? []).map((s) => <span className="chip missing" key={`m${s}`} title="required, not in your profile">{s}?</span>)}
    </span>
  )
}

// Board status: a reserved status color always paired with an icon and the
// word itself, so it never relies on color alone.
const STATUS: Record<BoardStatus, { color: string; icon: 'check' | 'warn' | 'x' | 'dot'; label: string }> = {
  healthy: { color: 'var(--good)', icon: 'check', label: 'healthy' },
  failing: { color: 'var(--serious)', icon: 'warn', label: 'failing' },
  empty: { color: 'var(--warning)', icon: 'warn', label: 'empty' },
  dead: { color: 'var(--critical)', icon: 'x', label: 'dead' },
  never_fetched: { color: 'var(--text-2)', icon: 'dot', label: 'never fetched' },
  inactive: { color: 'var(--text-2)', icon: 'dot', label: 'inactive' },
  removed: { color: 'var(--text-2)', icon: 'dot', label: 'removed' },
}

export function StatusBadge({ status }: { status: BoardStatus }) {
  const s = STATUS[status] ?? { color: 'var(--text-2)', icon: 'dot', label: status }
  return (
    <span className="status">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="7" fill={s.color} />
        {s.icon === 'check' && <path d="M4 7.2l2 2 4-4.4" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />}
        {s.icon === 'warn' && <path d="M7 3.6v4.2M7 10.2v.1" stroke="#0b0b0b" strokeWidth="1.8" strokeLinecap="round" />}
        {s.icon === 'x' && <path d="M4.6 4.6l4.8 4.8M9.4 4.6l-4.8 4.8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />}
        {s.icon === 'dot' && <circle cx="7" cy="7" r="2" fill="var(--surface)" />}
      </svg>
      {s.label}
    </span>
  )
}

export function Movement({ rank, prev }: { rank: number; prev: number | null }) {
  if (prev == null) return <span className="move-up small" title="not in the previous snapshot's list">entered</span>
  const d = prev - rank
  if (d === 0) return <span className="muted" title="same rank as the previous snapshot">·</span>
  return d > 0
    ? <span className="move-up" title={`up from #${prev}`}>▲{d}</span>
    : <span className="move-down" title={`down from #${prev}`}>▼{-d}</span>
}
