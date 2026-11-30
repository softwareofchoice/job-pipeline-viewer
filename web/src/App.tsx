import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { useApi } from './useApi'

/** Page frame: navigation, the snapshot (dt) picker, and a cache refresh button. */
export default function App() {
  const [params] = useSearchParams()
  const dt = params.get('dt')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [reload, setReload] = useState(0)
  const meta = useApi(() => api.meta(), [reload])

  const withDt = (to: string) => (dt ? `${to}?dt=${dt}` : to)
  const pickDt = (value: string) => {
    const latest = meta.state === 'ready' ? meta.data.latest_dt : null
    navigate(value && value !== latest ? `${pathname}?dt=${value}` : pathname)
  }
  const refresh = async () => {
    await api.refresh()
    setReload((n) => n + 1)
    navigate(0) // reload the page so every view re-fetches
  }

  return (
    <>
      <header className="topbar">
        <span className="brand">Job matches</span>
        <nav className="nav">
          <NavLink to={withDt('/')} end>Matches</NavLink>
          <NavLink to={withDt('/boards')}>Board health</NavLink>
          <NavLink to="/trends">History</NavLink>
        </nav>
        <span className="spacer" />
        {meta.state === 'ready' && pathname !== '/trends' && (
          <label className="small muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            Snapshot
            <select value={dt ?? meta.data.latest_dt} onChange={(e) => pickDt(e.target.value)}>
              {[...meta.data.dts].reverse().map((d) => (
                <option key={d} value={d}>{d}{d === meta.data.latest_dt ? ' (latest)' : ''}</option>
              ))}
            </select>
          </label>
        )}
        <button className="small" onClick={refresh} title="Forget cached Athena results and check for a newer snapshot">
          Refresh
        </button>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  )
}
