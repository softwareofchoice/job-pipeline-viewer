// Types for the JSON the FastAPI server returns (api/viewer_api/queries.py
// lists the columns). Dates are 'YYYY-MM-DD' strings; arrays come from
// Athena as JSON.

export interface Match {
  rank: number
  score: number
  company_slug: string
  title: string
  location_match: string | null
  seniority: string | null
  why: string | null
  posting_url: string
  skill_score: number
  experience_score: number
  level_score: number
  freshness_score: number
  matched_skills: string[] | null
  missing_required_skills: string[] | null
  years_min: number | null
  first_seen_date: string
  posting_key: string
  is_new: boolean
  prev_rank: number | null
}

export interface PostingScore {
  posting_key: string
  source: string
  company_slug: string
  title: string
  seniority: string | null
  years_min: number | null
  years_max: number | null
  location_raw: string | null
  locations_raw: string[] | null
  workplace_type: string | null
  posting_url: string
  first_seen_date: string
  days_since_first_seen: number
  as_of_date: string
  last_seen_date: string
  days_since_last_seen: number
  is_stale: boolean
  passes_title: boolean
  passes_location: boolean
  title_includes: string[] | null
  title_excludes: string[] | null
  location_match: string | null
  matched_skills: string[] | null
  missing_required_skills: string[] | null
  skill_score: number
  experience_score: number
  level_score: number
  freshness_score: number
  score: number
  why: string | null
}

export interface PostingFeatures {
  version_number: number
  years_min: number | null
  years_max: number | null
  n_experience_mentions: number
  seniority: string | null
  seniority_source: string | null
  skills_required: string[] | null
  skills_preferred: string[] | null
  skills_unspecified: string[] | null
}

export interface PostingVersion {
  version_number: number
  valid_from: string
  valid_to: string | null
  is_current: boolean
  end_reason: string | null
  title: string
  department: string | null
  team: string | null
  location_raw: string | null
  workplace_type: string | null
  employment_type: string | null
  description_text: string | null
  published_at: string | null
  posting_url: string
}

export interface TimelinePoint {
  dt: string
  score: number
  skill_score: number
  experience_score: number
  level_score: number
  freshness_score: number
  rank: number | null
}

export interface PostingDetail {
  dt: string
  posting_key: string
  score: PostingScore | null
  features: PostingFeatures | null
  versions: PostingVersion[]
  timeline: TimelinePoint[]
}

export type BoardStatus =
  | 'healthy' | 'failing' | 'dead' | 'empty' | 'inactive' | 'never_fetched' | 'removed'

export interface Board {
  source: string
  company_slug: string
  company_name: string | null
  in_config: boolean
  is_active: boolean
  first_attempt_date: string | null
  last_attempt_date: string | null
  last_success_date: string | null
  last_outcome: string | null
  last_error: string | null
  last_error_http_status: number | null
  failed_days_in_a_row: number
  not_found_days_in_a_row: number
  empty_days_in_a_row: number
  status: BoardStatus
  status_reason: string | null
  current_postings: number
  matches: number
}

export interface DaySummary {
  dt: string
  current_postings: number
  pass_title: number
  pass_both: number
  matches: number
  first_seen: number
  avg_match_score: number | null
}

export interface ListChange {
  dt: string
  listed: number
  entered: number | null
  left: number | null
}

export interface OpenedClosed {
  day: string
  opened: number
  closed: number
}

export interface Trends {
  latest_dt: string
  days: DaySummary[]
  list_changes: ListChange[]
  opened_closed: OpenedClosed[]
}

export interface Meta {
  latest_dt: string
  dts: string[]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function get<T>(path: string, params: Record<string, string | null | undefined> = {}): Promise<T> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v)
  const url = qs.size ? `${path}?${qs}` : path
  const res = await fetch(url)
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* not JSON: keep the status text */
    }
    throw new ApiError(res.status, detail)
  }
  return res.json() as Promise<T>
}

export const api = {
  meta: () => get<Meta>('/api/meta'),
  matches: (dt: string | null) => get<{ dt: string; matches: Match[] }>('/api/matches', { dt }),
  posting: (key: string, dt: string | null) =>
    get<PostingDetail>(`/api/postings/${encodeURIComponent(key)}`, { dt }),
  boards: (dt: string | null) => get<{ dt: string; boards: Board[] }>('/api/board-health', { dt }),
  trends: () => get<Trends>('/api/trends'),
  refresh: () => fetch('/api/refresh', { method: 'POST' }).then((r) => r.json() as Promise<{ latest_dt: string }>),
}
