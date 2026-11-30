// Two small hand-written SVG charts, so every line is readable: a line chart
// (one series, crosshair tooltip) and a grouped bar chart (per-bar tooltip).
// Conventions from the dataviz guide: thin marks, 2px lines, one y-axis,
// recessive gridlines, a legend when there are 2+ series, and a table view
// (ChartCard) so no value depends on color or hovering alone.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const M = { top: 12, right: 16, bottom: 26, left: 44 } // plot margins, px

/** Width of an element, updated when it resizes (charts fill their card). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(600)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

/** "Nice" y-axis ticks from 0 (or min) to just above max. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (max <= min) max = min + 1
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const start = Math.floor(min / step) * step
  const ticks = []
  for (let v = start; v < max + step - 1e-9; v += step) ticks.push(Number(v.toFixed(10)))
  return ticks
}

const shortDate = (d: string) => {
  const [, m, day] = d.split('-')
  return `${Number(m)}/${Number(day)}`
}

/** About `max` evenly spaced labels, always including the last. */
function xLabelIndexes(n: number, max: number): Set<number> {
  const every = Math.max(1, Math.ceil(n / max))
  const s = new Set<number>()
  for (let i = n - 1; i >= 0; i -= every) s.add(i)
  return s
}

function YGrid({ ticks, y, width, format }: {
  ticks: number[]; y: (v: number) => number; width: number; format: (v: number) => string
}) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)}
            stroke={t === ticks[0] ? 'var(--axis)' : 'var(--grid)'} strokeWidth={1} />
          <text x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{format(t)}</text>
        </g>
      ))}
    </g>
  )
}

export interface LinePoint {
  x: string // 'YYYY-MM-DD'
  y: number | null
}

export function LineChart({ points, height = 200, format = (v) => String(v), yMin, yMax, label }: {
  points: LinePoint[]
  height?: number
  format?: (v: number) => string
  yMin?: number
  yMax?: number
  label: string // what y is, for the tooltip
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  if (!points.length) return <p className="muted small">No data yet.</p>

  const ys = points.map((p) => p.y).filter((v): v is number => v != null)
  const ticks = niceTicks(yMin ?? Math.min(0, ...ys), yMax ?? Math.max(...ys, 1))
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  const plotW = width - M.left - M.right
  // x by position: snapshots are daily, and gaps are rare enough to ignore.
  const x = (i: number) => M.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW)
  const y = (v: number) => M.top + (1 - (v - lo) / (hi - lo)) * (height - M.top - M.bottom)

  // Break the line where y is null instead of drawing through a missing day.
  let d = ''
  points.forEach((p, i) => {
    if (p.y == null) return
    d += `${i > 0 && points[i - 1].y != null ? 'L' : 'M'}${x(i)},${y(p.y)}`
  })
  const labels = xLabelIndexes(points.length, Math.floor(plotW / 56))

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - box.left
    const i = points.length === 1 ? 0 : Math.round((px / box.width) * (points.length - 1))
    setHover(Math.max(0, Math.min(points.length - 1, i)))
  }
  const h = hover != null ? points[hover] : null

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={label}>
        <YGrid ticks={ticks} y={y} width={width} format={format} />
        {points.map((p, i) => labels.has(i) && (
          <text key={p.x} x={x(i)} y={height - 8} textAnchor="middle">{shortDate(p.x)}</text>
        ))}
        {h && <line x1={x(hover!)} x2={x(hover!)} y1={M.top} y2={height - M.bottom} stroke="var(--axis)" />}
        <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.length <= 40 && points.map((p, i) => p.y != null && (
          <circle key={p.x} cx={x(i)} cy={y(p.y)} r={hover === i ? 5 : 3}
            fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {/* One big invisible hit area: the reader aims at a date, not at a 2px line. */}
        <rect x={M.left} y={M.top} width={plotW} height={height - M.top - M.bottom} fill="transparent"
          onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
      </svg>
      {h && (
        <div className="tooltip" style={{ left: Math.min(x(hover!) + 10, width - 150), top: 4 }}>
          <div className="muted">{h.x}</div>
          <div className="row"><i style={{ background: 'var(--series-1)' }} />{label}: <b>{h.y == null ? '—' : format(h.y)}</b></div>
        </div>
      )}
    </div>
  )
}

export interface BarGroup {
  x: string
  values: (number | null)[] // one per series
}

export function BarChart({ groups, series, height = 200, format = (v) => String(v) }: {
  groups: BarGroup[]
  series: string[] // names; colors are --series-1, --series-2, ... in this fixed order
  height?: number
  format?: (v: number) => string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ g: number; s: number } | null>(null)
  if (!groups.length) return <p className="muted small">No data yet.</p>

  const all = groups.flatMap((g) => g.values).filter((v): v is number => v != null)
  const ticks = niceTicks(0, Math.max(...all, 1))
  const hi = ticks[ticks.length - 1]
  const plotW = width - M.left - M.right
  const plotH = height - M.top - M.bottom
  const band = plotW / groups.length
  const gap = 2 // px of surface between adjacent bars
  const barW = Math.max(2, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / series.length))
  const groupW = barW * series.length + gap * (series.length - 1)
  const y = (v: number) => M.top + (1 - v / hi) * plotH
  const labels = xLabelIndexes(groups.length, Math.floor(plotW / 56))

  // A bar with a 4px rounded top, square at the baseline.
  const bar = (x0: number, v: number) => {
    const top = y(v)
    const base = M.top + plotH
    const r = Math.min(4, barW / 2, base - top)
    return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + barW - r}Q${x0 + barW},${top} ${x0 + barW},${top + r}V${base}Z`
  }

  const h = hover ? groups[hover.g] : null
  return (
    <div className="chart" ref={ref}>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s, i) => <span key={s}><i style={{ background: `var(--series-${i + 1})` }} />{s}</span>)}
        </div>
      )}
      <svg width={width} height={height} role="img" aria-label={series.join(' and ')}>
        <YGrid ticks={ticks} y={y} width={width} format={format} />
        {groups.map((g, gi) => {
          const x0 = M.left + gi * band + (band - groupW) / 2
          return (
            <g key={g.x}>
              {labels.has(gi) && <text x={M.left + gi * band + band / 2} y={height - 8} textAnchor="middle">{shortDate(g.x)}</text>}
              {g.values.map((v, si) => v != null && v > 0 && (
                <path key={si} d={bar(x0 + si * (barW + gap), v)} fill={`var(--series-${si + 1})`}
                  opacity={hover && (hover.g !== gi || hover.s !== si) ? 0.55 : 1} />
              ))}
              {/* hit area: the whole column, taller and wider than the bars */}
              {g.values.map((_, si) => (
                <rect key={`hit${si}`} x={M.left + gi * band + (si * band) / series.length} y={M.top}
                  width={band / series.length} height={plotH} fill="transparent"
                  onPointerEnter={() => setHover({ g: gi, s: si })} onPointerLeave={() => setHover(null)} />
              ))}
            </g>
          )
        })}
      </svg>
      {h && hover && (
        <div className="tooltip" style={{ left: Math.min(M.left + hover.g * band + band, width - 150), top: 24 }}>
          <div className="muted">{h.x}</div>
          {series.map((s, si) => (
            <div className="row" key={s} style={{ fontWeight: si === hover.s ? 600 : 400 }}>
              <i style={{ background: `var(--series-${si + 1})` }} />{s}: {h.values[si] == null ? '—' : format(h.values[si]!)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** A titled chart with a "table" toggle that shows the same numbers as text. */
export function ChartCard({ title, subtitle, columns, rows, children }: {
  title: string
  subtitle?: ReactNode
  columns: string[]
  rows: (string | number | null)[][]
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="card">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 style={{ flex: 1 }}>{title}</h2>
        <button className="link small" onClick={() => setAsTable(!asTable)}>{asTable ? 'Chart' : 'Table'}</button>
      </div>
      {subtitle && <p className="muted small" style={{ margin: '0 0 8px' }}>{subtitle}</p>}
      {asTable ? (
        <div className="table-wrap" style={{ maxHeight: 260 }}>
          <table>
            <thead><tr>{columns.map((c, i) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'num' : ''}>{v ?? '—'}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : children}
    </section>
  )
}
