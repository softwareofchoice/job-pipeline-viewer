"""The Athena SQL behind each API endpoint (Trino SQL, Athena engine v3).

Tables are the pipeline's curated snapshots (pipeline ADR-034), one per `dt`:
top_matches, posting_scores, posting_features, postings_history,
board_health. `dt` is a string partition key: always filter on it when you
can, so Athena reads only that day's file.

Values are inserted with sql_dt / sql_string, never with f-strings of raw
input. Arrays are cast to JSON so they parse safely (see athena.py).
"""
from __future__ import annotations

from .athena import sql_dt, sql_string

LATEST_DT = "select max(dt) as dt from top_matches"


def matches(dt: str) -> str:
    """The ranked list for one day, with each posting's rank the day before."""
    d = sql_dt(dt)
    return f"""
with prev as (
    select posting_key, rank
    from top_matches
    where dt = (select max(dt) from top_matches where dt < {d})
)
select
    m.rank, m.score, m.company_slug, m.title, m.location_match, m.seniority,
    m.why, m.posting_url, m.skill_score, m.experience_score, m.level_score,
    m.freshness_score,
    cast(m.matched_skills as json)          as matched_skills,
    cast(m.missing_required_skills as json) as missing_required_skills,
    m.years_min, m.first_seen_date, m.posting_key,
    m.first_seen_date = date(m.dt)          as is_new,
    p.rank                                  as prev_rank
from top_matches m
left join prev p on p.posting_key = m.posting_key
where m.dt = {d}
order by m.rank
"""


def posting_score(dt: str, posting_key: str) -> str:
    """Filters and score parts: why it is (or isn't) in the list."""
    return f"""
select
    posting_key, source, company_slug, title, seniority, years_min, years_max,
    location_raw, cast(locations_raw as json) as locations_raw, workplace_type,
    posting_url, first_seen_date, days_since_first_seen, as_of_date,
    last_seen_date, days_since_last_seen, is_stale, passes_title, passes_location,
    cast(title_includes as json) as title_includes,
    cast(title_excludes as json) as title_excludes,
    location_match,
    cast(matched_skills as json) as matched_skills,
    cast(missing_required_skills as json) as missing_required_skills,
    skill_score, experience_score, level_score, freshness_score, score, why
from posting_scores
where dt = {sql_dt(dt)} and posting_key = {sql_string(posting_key)}
"""


def posting_features(dt: str, posting_key: str) -> str:
    return f"""
select
    version_number, years_min, years_max, n_experience_mentions,
    seniority, seniority_source,
    cast(skills_required as json)    as skills_required,
    cast(skills_preferred as json)   as skills_preferred,
    cast(skills_unspecified as json) as skills_unspecified
from posting_features
where dt = {sql_dt(dt)} and posting_key = {sql_string(posting_key)}
order by version_number desc
limit 1
"""


def posting_versions(dt: str, posting_key: str) -> str:
    """Every SCD2 version of the posting (pipeline ADR-013), newest first."""
    return f"""
select
    version_number, valid_from, valid_to, is_current, end_reason, title,
    department, team, location_raw, workplace_type, employment_type,
    description_text, published_at, posting_url
from postings_history
where dt = {sql_dt(dt)} and posting_key = {sql_string(posting_key)}
order by version_number desc
"""


def posting_timeline(posting_key: str) -> str:
    """The posting's score on every day it was scored, and its rank if listed."""
    k = sql_string(posting_key)
    return f"""
select
    s.dt, s.score, s.skill_score, s.experience_score, s.level_score,
    s.freshness_score, m.rank
from posting_scores s
left join top_matches m on m.dt = s.dt and m.posting_key = s.posting_key
where s.posting_key = {k}
order by s.dt
"""


def board_health(dt: str) -> str:
    """Status of every job board (pipeline ADR-038), worst first, with counts."""
    d = sql_dt(dt)
    return f"""
with counts as (
    select source, company_slug,
           count(*)                                                   as current_postings,
           count_if(passes_title and passes_location and not is_stale) as matches
    from posting_scores
    where dt = {d}
    group by source, company_slug
)
select
    b.source, b.company_slug, b.company_name, b.in_config, b.is_active,
    b.first_attempt_date, b.last_attempt_date, b.last_success_date,
    b.last_outcome, b.last_error, b.last_error_http_status,
    b.failed_days_in_a_row, b.not_found_days_in_a_row, b.empty_days_in_a_row,
    b.status, b.status_reason,
    coalesce(c.current_postings, 0) as current_postings,
    coalesce(c.matches, 0)          as matches
from board_health b
left join counts c on c.source = b.source and c.company_slug = b.company_slug
where b.dt = {d}
order by
    case b.status
        when 'dead' then 1 when 'failing' then 2 when 'empty' then 3
        when 'never_fetched' then 4 when 'healthy' then 5 else 6
    end,
    b.source, b.company_slug
"""


# One row per daily snapshot: how big the funnel was that day.
DAILY_SUMMARY = """
select
    dt,
    count(*)                                                             as current_postings,
    count_if(passes_title)                                               as pass_title,
    count_if(passes_title and passes_location)                           as pass_both,
    count_if(passes_title and passes_location and not is_stale)          as matches,
    count_if(first_seen_date = date(dt))                                 as first_seen,
    avg(case when passes_title and passes_location and not is_stale
             then score end)                                             as avg_match_score
from posting_scores
group by dt
order by dt
"""

# Which postings were in the list each day; the API diffs consecutive days.
MATCH_MEMBERSHIP = "select dt, posting_key from top_matches order by dt, posting_key"


def opened_closed(dt: str) -> str:
    """Postings first seen and closed per day, from the latest SCD2 history.

    A posting "opens" on its version 1 valid_from (the first fetch that saw
    it) and "closes" on valid_to with end_reason = 'closed' (pipeline ADR-014).
    The very first day counts every posting that already existed.
    """
    d = sql_dt(dt)
    return f"""
with h as (
    select version_number, valid_from, valid_to, end_reason
    from postings_history
    where dt = {d}
),
events as (
    select valid_from as day, 1 as opened, 0 as closed from h where version_number = 1
    union all
    select valid_to as day, 0 as opened, 1 as closed from h where end_reason = 'closed'
)
select day, sum(opened) as opened, sum(closed) as closed
from events
group by day
order by day
"""
