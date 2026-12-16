# Operations

Source repository: [vbuch/nastud](https://github.com/vbuch/nastud).
Production URL: [https://nastud.site/](https://nastud.site/).
Publisher: [Pages workflow](https://github.com/vbuch/nastud/actions/workflows/pages.yml).

GitHub Pages serves production from this repository. The move from
`vbuch/oboapp` completed on 11 November 2026. The domain, publishing schedule,
API secret and Pages configuration belong to `vbuch/nastud`. OboApp supplies
the API and owns the source data.

## Runtime and repository configuration

- Node.js 22.
- pnpm 10.11.0 and the committed lockfile.
- Repository variable `COUNTER_TIMELINE_URL`: `https://api.oboapp.online/v1/sources/toplo-bg/timeline?days=366`.
- Repository secret `COUNTER_API_KEY`: a valid OboApp API key for this consumer.
- Repository variable `PUBLISH_ENABLED`: `true` to allow production publication. Set it to `false` to pause publication.
- Pages source: GitHub Actions.
- Pages deployment environment: `github-pages`.
- Custom domain: `nastud.site`.
- Enforce HTTPS after GitHub has issued a valid certificate.

Existing GitHub Actions secret values cannot be read back through GitHub. Supply
or replace the API secret securely when configuring current-data builds.
Never put it in source files, issue text, workflow output or published artifacts.
Fixture development and checks need no API key or OboApp checkout. Follow the
[README development steps](../README.md#development) in a fresh checkout or worktree.

## Added and removed listing counts

The build fetches `incident-changes?date=YYYY-MM-DD` once, using the current
listing's Sofia observation date. It uses the normal configured API origin and
key. The API deployed through [OboApp PR #71](https://github.com/vbuch/oboapp/pull/71)
is required for current-data publication. No new secrets or variables are needed.
Together with the timeline, current list and 13 dated lists, this makes at most
16 OboApp requests for the incident listing and its history. Heating reports
require additional reads as described below.

Verify `timeline.json` retains `incidentChanges` with endpoint timestamps and
coverage. Its display `listingChanges` must match the provider totals, with
added minus removed equal to the net comparison. Both provider endpoints must
match the displayed count/comparison counts and timestamps. A capture arriving
between requests can leave totals unavailable for one publication. Preserve the
coverage and let a later publication align the observations.

Null provider totals show an unavailable breakdown, with the documented reasons
in the disclosure. Never substitute endpoint-only differences or zero totals.
Other API errors and invalid responses stop publication. Gaps include overnight
pauses; continuity stays unknown. Browser refreshes read the same published
timeline, including its original timestamps and coverage.

Use `--incident-changes test/fixtures/incident-changes.json` for an offline
fixture. `pnpm build:fixture` includes this argument. The fixture has more
transitions than endpoint differences to cover temporary records. Builds
without this input omit the breakdown.

## Citywide heating reports and municipal updates

`--fetch` reads the heating datasets with the existing API key during the
build. Visitors read static HTML and the same-origin incident snapshot.
Use `pnpm build:fixture` for a local preview with example data, then
`pnpm dev`. Open `http://127.0.0.1:4173/kriza/` for the crisis report and
`http://127.0.0.1:4173/incident/cmVwYWly/` for the sample municipal assignment.
Custom offline builds accept `--heating test/fixtures/heating.json`.

Check that the home station chart link and the old `/heating/` address both open
`/kriza/`. The report's canonical URL and sitemap entry use `/kriza/`.

- Station history covers 30 calendar days ending on the later of the
  bulletin date and the latest station reading.
  The build uses the member IDs of one complete station-series publication.
  For large archives it reads a limited number of pages per date. The maximum
  is 93 station requests. Smaller captures usually need only a few.
- Toplo slides cover four calendar days ending on the latest complete article
  date. The build looks up the latest complete article for each day, reuses
  immutable records already read, and allows up to 24 requests in total.
- The build asks for one link decision per accident or repair with a known
  start, then reads the municipal outage version cited by a match. When a
  decision predates the current Toplo capture, the current address must still
  support the recorded worksite, building number and entrance. All matched
  incidents share crew lookups for the latest roster date and the preceding
  two calendar dates. Each roster lookup allows up to 24 requests.
- The client requests up to 100 records per page. It handles short pages with
  continuation cursors and fails on an incomplete required capture. A heating
  request that receives HTTP 429 with a valid `Retry-After` of 1 to 60 seconds
  waits and retries once. Transport errors, invalid data and exhausted limits
  stop the publication and preserve the previous site. A successful lookup may
  return no report, no match or an unknown measure.

Check the station date, unit, three causes and source against the municipal
station report. The home station chart consumes the same station history through
`timeline.json` and its HTML bootstrap. This adds no upstream requests. For
a shared date, verify the listing count against the Toplo timeline and the
station total and the three cause counts against the crisis report's daily
table. Check the same values in `timeline.json`. A missing cause breaks only
its own line, and a reported zero appears on the count axis. Compare the
incident headline with its own listing snapshot.
Verify that each homepage chart has its own range and that selecting an
observation leaves the other chart on its selected day. Check the listings
heading opens the incident dialog and Escape returns focus to that link.
While 30 November 2026 is in the station window, both station charts show
the linked publication marker before the first reading on 2 December.

Check a bulletin dated 11 December 2026 with a station reading from 16 December
and a source check on 16 December in Sofia. Both charts and the daily table
should show the 16 December reading. The source credit and `stations.reportDate`
in `timeline.json` should still show 11 December.

When a dispatch repair is newer than the station totals, verify its own date
on the crisis report and the last reported station date on the home chart.
For a matched incident, check the municipal report date and the separate Toplo
deadline. A difference between publishers is expected.

## Pressure zone categories

The complete count includes accidents, repairs, zones with disrupted heat supply
and zones without heat supply. The supported API types are `accident`, `repair`,
`disrupted-heat-supply-zone` and `no-heat-supply-zone`. Keep category totals,
filters, detail labels and sharing images consistent. Missing zone restoration
estimates remain unknown.

Deploy consumer support before the provider starts saving these zone types.
Accident-and-repair-only captures remain valid. This consumer update adds no
API requests, required response fields, secrets or repository variables. Before
the provider rollout, zone category totals remain zero and their filters return
no records. The announcement marker appears when the latest observation reaches
3 December 2026; older observations keep their original timestamps and counts.

[OboApp PR #729](https://github.com/oboapp/oboapp/pull/729) adds the upstream
crawler and shared schema support, which then reaches the deployed
`vbuch/oboapp` provider. Its API and crawler must both use the expanded shared
schema. A provider with an older API schema can reject captures saved by the
updated crawler.

After the provider rollout, run a current-data publication and verify all four
categories in `incidents.json` and any dated captures containing zones. Check
the counter, category totals, each type filter, zone detail pages and both
sharing image sizes. Preserve the captures' actual observation timestamps.
Historical counts stay as recorded. New zones contribute to additions and the
complete-list total when they first enter provider captures.

The timeline marks the 3 December 2026 announcement as “Нови данни за
топлоподаването” and links to the [Facebook post](https://www.facebook.com/www.toplo.bg/posts/pfbid026ye5YqP47gwLbD2D7ZDHNqG3CZK3LmQB7A7kUceDW5pvmxTZjGZegCxnNVpjpRVEl).
The [official website announcement](https://toplo.bg/new_funct) confirms the date
and the names “Зони с нарушено топлоподаване” and “Зони без топлоподаване”. The
announcement date is separate from the first provider capture that includes
zones. Verify the marker's source link with a keyboard and check that all
timeline annotations remain readable on desktop, 320px portrait and phone
landscape. A missing observation on the announcement date stays unknown.

Preview a mixed listing without API access:

```sh
node build.mjs --data test/fixtures/timeline.json --incidents test/fixtures/incidents-pressure-zones.json
```

## Publication flow

`.github/workflows/pages.yml` runs on main-branch pushes, manual dispatches and
the schedule at minutes 7 and 37 of every hour. Scheduled Actions can start late;
the source observation time remains the user-visible check time.

Production publication requires the `main` branch, including manual dispatches.
Dispatches on other branches run the fixture checks and save a preview artifact.

The check job installs locked dependencies, runs tests and builds a reviewable
fixture artifact. The production jobs run when `PUBLISH_ENABLED` is `true`.
They fetch the timeline, current incident listing and bounded daily incident
history, build the static output and publish `dist/` through GitHub Pages.
It publishes the HTML, public JSON, sharing images and hosting files together.
Concurrency limits overlapping publications for the same Git reference.

Current-data builds also request Sofia temperature history from Open-Meteo's
archive API. This request uses no API key. Weather failure publishes the valid
incident data with a temperature-unavailable notice. OboApp failures stop
publication except for the documented unavailable-day response for dated
incident history. A successful incident-changes response with unavailable
coverage publishes that explicit unknown state.

Pull requests run tests and build fixture previews. They do not publish to the
production Pages environment. Use a preview artifact to review a pull request.

Production fetches require valid timeline and current incident responses.
Missing current incident data, invalid responses or build failures leave the
previous successful site in place. GitHub may cache public responses and social
platforms may cache their own sharing previews.

## Daily incident history

Current-data builds publish a rolling window of 14 Sofia calendar days, ending
on the current complete incident listing's observation date. They reuse that
listing for the final day and fetch each preceding date once through
`GET /v1/sources/toplo-bg/incidents?date=YYYY-MM-DD`. All incident pages share the
fetched history. The provider selects the last complete capture from each
requested day. Each row keeps its actual source-check timestamp.

There are at most 13 dated requests plus the existing timeline and current
listing requests. With the incident-changes request, publication uses at most
16 OboApp requests for these incident datasets. Each request
uses the configured `X-Api-Key`, the same HTTPS and redirect restrictions, a
15-second timeout and the existing 1 MB response limit. Requests have no
automatic retry. Weather is a separate public request.

A dated `503` with
`{"error":"No complete incident listing is available for the requested date"}`
publishes an unavailable day. Authentication, rate limits, other server errors,
network failures and malformed or inconsistent captures stop the build. A
verified empty capture remains an empty list. Null history, an empty capture,
an incident absent from a complete capture and a present incident without an
estimate retain their distinct meanings.

`incident-daily.json` contains the public source, locality, window dates and
`daily` entries with a date and either the complete validated snapshot or null.
Each incident page includes the same data in its initial HTML. Browser refreshes
read this same-origin file and preserve valid existing data after a failed or
older refresh. They never call the authenticated provider API.

The deployed provider's earliest retained detailed capture is
`2026-11-11T15:55:42.543Z`, verified on 13 November 2026. Earlier dates in the
requested window can therefore be unavailable even when aggregate counts or
first-record estimates exist. Daily samples can omit changes within a day. A
first-record baseline stays in the first-versus-current cards and supplies no
missing daily position.

Each incident table starts at the first available daily capture within the
window that contains its stable ID. Leading days are omitted from that table;
the public 14-day history keeps them. After the first row, show changes in
listing state, position, total or the announced deadline's source calendar date.
Later check times and the normal daily countdown do not add rows. Repeated
unchanged unavailable or absent days use a date range. An earlier
`firstObservedAt` does not add empty rows. The displayed coverage period still
ends on the current observation date when the latest change row is older.
Previous-day comparisons use the full daily samples, including hidden unchanged
rows. The published and embedded capture data remain complete.

The window moves with the latest complete incident observation. A source outage
keeps that observation date as its end. The site continues to generate pages
only for current incidents; retaining removed records needs the provider's full
capture history. The published daily data expire as they leave the window.

Fixture builds use no network. Supply
`--incident-daily test/fixtures/incident-daily.json` with `--data` and
`--incidents` for a custom offline history preview. The fixture must pass the
same source, locality, date, timestamp, completeness and identity validation.

After publication, inspect `incident-daily.json` and open a current incident.
Check that the table starts at the first available capture containing the
incident and then shows changed states or values. Check an unchanged incident
over several days, a total-only change, a deadline correction, a missing
estimate and repeated missing or absent days shown as ranges. Confirm that the
coverage period reaches the current observation even when its row is omitted.
Check dated position/total and deadline rows against complete captures. Compare
only the preceding calendar day's full sample with the current capture, using
explicit dates even when that sample has no row in the change table.
Verify gap, empty-list, absent-record and missing-estimate wording. Check an
older source observation, changed listing ID and deadline changes in both
directions. Check desktop, 320px portrait and phone landscape layouts, keyboard
access and the first-versus-current cards. Daily history must be readable in
the initial HTML before JavaScript runs.

## Temperature history

The weather source is [Open-Meteo's Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api),
using ECMWF IFS at `42.6977, 23.3219`. The model covers history from 2017 and
updates every six hours. Each build requests at most the latest 366
incident-calendar days, ending no later than yesterday in Sofia. The provider
can return forecast-filled hours for today, so exclude today's unfinished mean
even when every hourly slot has a numeric value.

The build requests hourly Celsius values in UTC and calculates daily means in
`Europe/Sofia`. A complete local day requires all 23, 24 or 25 hours. Missing
hours or null values produce an unknown daily mean. The public `weather` field
inside `timeline.json` records the provider, model, coordinates, timezone and
daily `{ date, meanC }` values. It is also present in the initial HTML bootstrap.
The browser reads this same-origin file with the incident timeline.

`node build.mjs --fetch --require-current` fetches weather automatically after
validating the incident data. Failed, malformed or timed-out weather responses
produce `weather: null` and a build warning. The incident snapshot and its source
observation time remain intact. A supplied weather fixture must pass validation.

The standard fixture timeline includes sample temperature values and needs no
network. Use `--weather test/fixtures/weather.json` to supply a separate weather
fixture when building another timeline. These samples are for development.

Keep Open-Meteo beside OboApp in the bottom credit, with the
[CC BY 4.0 licence link](https://creativecommons.org/licenses/by/4.0/).
Keep the daily-average explanation and model source in the Open-Meteo footer
details, accessible by pointer, touch and keyboard. See the provider's
[attribution requirements](https://open-meteo.com/en/licence).
The [free API terms](https://open-meteo.com/en/terms) permit personal,
noncommercial sites without advertising and limit usage to fewer than 10,000
calls per day. Recheck the terms before changing the site's business model.

After publication, inspect the `weather` metadata and date range in
`timeline.json`. Select yesterday or an older chart day to check the °C value,
then today's incident point to check the missing-temperature label. Confirm that a weather failure
leaves the counter and incident list usable.

## Heating season milestone

The chart marks 29 October 2026, when Toplofikatsia Sofia began the phased
heating rollout for the 2026/2027 season. The [source announcement](https://toplo.bg/heating_season2627)
was published on 28 October 2026. It schedules schools and kindergartens first,
followed by residential and administrative buildings. Keep the marker on the
event date rather than the announcement's publication date.

This milestone is maintained in the website source. For a correction or another
season, verify the provider's announcement, record its link and distinguish the
announced event date from the publication date. Update the product specification
and relevant regression checks in the same change, then rebuild the site.

The displayed period starts at the earlier of 29 October 2026 and one calendar
month before today's date in `Europe/Sofia`. Clamp the day to the last day of
the previous month when needed. The right edge follows the latest observation.
Earlier supplied observations remain in the public data and can provide the
preceding calendar day's count for a comparison at the left edge. Missing dates
in the displayed period stay blank. The website does not backfill source history.

Check timelines with observations before and after the start of the displayed
period, including one whose first observation is after 29 October 2026. Confirm
the exact left-edge date, visible milestone, readable Bulgarian label and source
link. Check the month-end calculation and Sofia's calendar-day boundary. A missing
incident observation on the milestone date must remain a gap. Verify a daily
comparison against an available preceding day outside the displayed period.
Verify the source link with a keyboard and inspect the annotation at desktop
width, 320px phone width and phone landscape.

## Routine release

1. Update the relevant specification when intended behavior changes.
2. Run `pnpm test` and a fixture build from the repository root.
3. Check affected browser behavior and sharing output as described in `AGENTS.md`.
4. Open a pull request and wait for its required checks.
5. Merge the tested change to `main`.
6. Follow the Pages workflow to a successful build and deployment.
7. Check `https://nastud.site/`, `timeline.json`, `incidents.json` and `incident-daily.json`.
8. Confirm that the displayed count equals the incident count and that the counter and list use the same original observation timestamp.
9. Open the list from the “Аварии, ремонти и зони” heading, change a sort and filter, and check the first result. Close with Escape and verify that focus returns to the heading. Check phone layout when the release changes layout.
10. For sharing changes, verify initial-HTML metadata and that the landscape and square image URLs return valid PNGs.

For incident wording changes, check a one-day age, an older record, a future
start and a record without a start date. Day counts refer to the source-check
date. Check earlier, later, equal and missing completion estimates; each
comparison must name the first saved estimate and distinguish which estimate
is missing.

For incident pages, open a record from the numbered list and use its browser URL.
Check that list numbering follows the selected sort and filter while the detail
position uses all current records ordered by oldest reported start. Refresh the
list with a focused record link and confirm that focus stays on its action.
Check the detail page at desktop width, 320px phone width and phone landscape.
Check that the address and current deadline lead the page, the position is
secondary, and no dedicated copy-link control is shown. Compare unknown and
passed estimates and a missing first capture. The first and latest checks use
readable cards with distinct check dates, deadlines and plain days-remaining
labels. Open “Още подробности” with a keyboard and check the extra dates and
changed-start warning. Check the chronological daily position and deadline table,
its requested period, original check times and previous-day comparison. The
table uses complete daily samples; intermediate changes within each day need a
future full-history response.

Each publication generates `incident/{encoded-id}/index.html`, `share.png` and
`share-square.png` for every current incident. The path uses URL-safe base64 of
the stable `id`, preserving the link when `accidentId` changes. Inspect initial
HTML metadata, the incident canonical URL, the source observation time and both
image sizes. Hosting under a path prefix must preserve asset and JSON reads.
The bundled font and its licence remain at the site root.

The generated `404.html` lets old incident links check the current listing after
their static page leaves a later publication. Its base URL uses the configured
site path prefix. The local development server serves the same fallback with
HTTP 404. Verify an old incident path and an ordinary unknown path. A record
absent from a newer complete capture must show no current position and must not
claim confirmed resolution. A network failure must retain the last valid
snapshot and its source-check time.

For graph or footer changes, select a day with the arrow keys on each chart and
check the values for that source. At narrow widths, check the
date, count units and temperature unit. Values must not shift the graph when a daily
comparison or temperature is missing. Verify the selected count's change arrow and amount against
the preceding calendar day's count; a gap must omit the change. The chart has no
visible “от вчера” caption. The main comparison below the big count uses
“от вчера” only for a current-day Sofia observation and yesterday's baseline.
Older observations name the baseline date. Preserve the full source timestamp
and omit the generic old-data message for a valid observation.
Open the Open-Meteo details using pointer and keyboard,
then close with Escape. Check the details at 320px and in phone landscape.
In phone landscape, confirm that the road and its controls are hidden, the
chart uses the freed height and the source credits remain available. Rotate
back to portrait and confirm that the road returns.

For road changes, confirm that the covers drift while the page is visible and
release steam when activated. Keyboard focus on a cover pauses movement for a
stable target. Pointer input, leaving the cover, and returning to a visible
page must let movement resume. A system reduced-motion preference intentionally
keeps the road still. On macOS, check the accessibility motion preference when
investigating a still road; a Windows browser review cannot verify a reported
MacBook-specific failure.

Use a manual dispatch after configuration changes or after an API deployment
becomes ready. A production build can be run locally with the two environment
variables configured:

```sh
node build.mjs --fetch --require-current
```

## Initial repository cutover

The following procedure records the verified migration. The previous Pages
site and consumer-only Actions configuration have been removed from OboApp.

1. Extract `counter/` from OboApp using Git subtree history through commit `ead7ffc68fc1411582a85045c2bf15a96a1ca648`.
2. Place the standalone scripts, `src/`, assets and tests at this repository's root. Retain the font license and relevant source license.
3. Configure the standalone workflow, repository variable, secret, Pages source and deployment environment.
4. Keep `PUBLISH_ENABLED` false and verify the fixture artifact and tests from the new repository before transferring the live domain.
5. Configure the authorized API secret, set `PUBLISH_ENABLED` to true and publish a real-data build at `https://vbuch.github.io/nastud/` while this repository's custom domain remains unset. Confirm both API reads, the deployed list and matching observation timestamps before changing the current live site.
6. Disable OboApp's `counter-pages.yml` publisher and wait for any active publication to finish.
7. Clear the old custom-domain assignment, assign `nastud.site` to `vbuch/nastud` and verify the new Pages configuration and HTTPS. The new repository already has a successful production deployment at this point.
8. Preserve the existing valid DNS configuration. Moving between repositories under the same GitHub account does not by itself require changing the existing GitHub Pages address records. Verify the live counter, list, JSON and sharing URLs at the custom domain.
9. Merge the OboApp extraction cleanup, retain its provider-owned history archive and API documentation, and remove the retired Pages site and consumer-only Actions configuration.

GitHub's repository custom-domain setting is required. A generated `CNAME` file
alone does not transfer that setting. Follow
[GitHub's domain documentation](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
for DNS or certificate changes.

## Recovery and rollback

If a workflow fails, inspect its first failing step and preserve the last
successful release. Check API authentication, endpoint availability and response
validation before changing the frontend. A provider rollout can temporarily
return `503` until the provider has a complete detailed capture.

If fresh JSON is published but the browser shows an older page, compare its
observation timestamp with the published JSON and reload after the deployment
finishes. Preserve the original capture time when reporting older data.

For a faulty code release, revert the focused change through a pull request,
run the normal checks and republish. Re-running a workflow uses the code for
that workflow run and fetches current API data. It does not restore an exact old
data snapshot. Use a retained known-good build artifact when an exact static
artifact restoration is required, and preserve its recorded observation time.

If the initial hosting cutover fails, restore the previous domain assignment
and publisher only after confirming the new publisher is disabled. Keep one
active production publisher throughout recovery.

## Provider boundary

OboApp operates crawling, snapshot persistence, daily recording, source-history
imports and the public API. The historical count import archive remains in
OboApp under `ingest/data/source-daily-counts/`. Escalate provider data or API
problems to that repository. Na Stud does not need Firebase, GCP or database
credentials.
