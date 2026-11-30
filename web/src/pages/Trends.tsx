import { api, type Trends } from '../api'
import { BarChart, ChartCard, LineChart } from '../components/charts'
import { Load, fmtScore } from '../components/ui'
import { useApi } from '../useApi'

export default function TrendsPage() {
  const result = useApi(() => api.trends(), [])
  return <Load value={result}>{(t) => <TrendsView t={t} />}</Load>
}

function TrendsView({ t }: { t: Trends }) {
  const latest = t.days[t.days.length - 1]
  const prev = t.days[t.days.length - 2]
  const change = t.list_changes[t.list_changes.length - 1]
  // The first day of history counts every posting that already existed, so it
  // would dwarf every other bar; show it as a number instead.
  const [initial, ...events] = t.opened_closed

  return (
    <>
      <div className="page-head">
        <div>
          <h1>History</h1>
          <div className="muted">{t.days.length} daily snapshots, {t.days[0]?.dt} to {t.latest_dt}</div>
        </div>
      </div>

      {latest && (
        <div className="tiles">
          <Tile label="Matches today" value={latest.matches} delta={prev ? latest.matches - prev.matches : null} />
          <Tile label="Entered the list" value={change?.entered ?? '—'} />
          <Tile label="Left the list" value={change?.left ?? '—'} />
          <Tile label="Current postings tracked" value={latest.current_postings}
            delta={prev ? latest.current_postings - prev.current_postings : null} />
          <Tile label="Avg match score" value={fmtScore(latest.avg_match_score)} />
        </div>
      )}

      <div className="grid-2">
        <ChartCard
          title="Matches per day"
          subtitle="Postings passing both filters, not stale."
          columns={['dt', 'matches', 'pass title', 'pass both']}
          rows={t.days.map((d) => [d.dt, d.matches, d.pass_title, d.pass_both])}
        >
          <LineChart points={t.days.map((d) => ({ x: d.dt, y: d.matches }))} label="Matches" />
        </ChartCard>

        <ChartCard
          title="Ranked list turnover"
          subtitle="Postings that entered and left the list versus the previous snapshot."
          columns={['dt', 'listed', 'entered', 'left']}
          rows={t.list_changes.map((c) => [c.dt, c.listed, c.entered, c.left])}
        >
          <BarChart series={['Entered', 'Left']}
            groups={t.list_changes.slice(1).map((c) => ({ x: c.dt, values: [c.entered, c.left] }))} />
        </ChartCard>

        <ChartCard
          title="Postings opened and closed"
          subtitle={initial
            ? <>All tracked boards, by day. The first day ({initial.day}) counted {initial.opened.toLocaleString()} existing postings and is left out.</>
            : 'All tracked boards, by day.'}
          columns={['day', 'opened', 'closed']}
          rows={t.opened_closed.map((e) => [e.day, e.opened, e.closed])}
        >
          <BarChart series={['Opened', 'Closed']} groups={events.map((e) => ({ x: e.day, values: [e.opened, e.closed] }))} />
        </ChartCard>

        <ChartCard
          title="Average match score"
          subtitle="Mean score of the postings in the list each day (0–100)."
          columns={['dt', 'avg score']}
          rows={t.days.map((d) => [d.dt, fmtScore(d.avg_match_score)])}
        >
          <LineChart points={t.days.map((d) => ({ x: d.dt, y: d.avg_match_score }))}
            format={(n) => n.toFixed(0)} label="Avg score" />
        </ChartCard>
      </div>
    </>
  )
}

function Tile({ label, value, delta }: { label: string; value: number | string; delta?: number | null }) {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className="value">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      {delta != null && delta !== 0 && (
        <div className="small muted">{delta > 0 ? '▲' : '▼'} {Math.abs(delta)} vs previous day</div>
      )}
    </div>
  )
}
