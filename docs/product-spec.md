# Product specification

This is the canonical product specification for [nastud.site](https://nastud.site/).
The website helps people see how many Toplofikatsia Sofia incidents are listed,
how that count changes and which current records are oldest or have the largest
deadline extensions.

## Counter and observation time

- Count all listed accidents, repairs, zones without heat supply and zones with disrupted heat supply, including records with unusable map geometry or a completion estimate that has passed.
- Make “Аварии, ремонти и зони” in the heading open the full incident dialog. Style it as the existing underlined text and keep the observation time beside it.
- Show a prominent count and the source-check time in `Europe/Sofia`.
- Always include the calendar date, including today: “към 00:07 на 10 ноември”. Include the year when needed to distinguish an older observation.
- A verified count of zero displays `0`. With no current observation, display an unavailable state instead of a false zero.
- The count and incident list in each publication use the same incident snapshot's count and `observedAt`.
- Preserve the full observation date and time when data is old or a refresh fails. Omit the generic old-data message below the count. Keep an unavailable-data notice when there is no observation.

## Daily history and comparison

- Display separate charts for Toplo listings and municipal substation reports beneath the counter. Each chart has its own count scale, calendar range, selection and related link.
- Start the listings chart at the earlier of 29 October 2026 and one calendar month before today's date in `Europe/Sofia`. When the previous month has fewer days, use its last day. End the period at the latest known listing.
- Plot daily observations in calendar order with proportional spacing. Keep missing dates as gaps.
- Show only observations within the displayed period. Keep earlier supplied observations available for daily comparisons, and leave any period before the first available observation blank.
- Include the latest observation for its Sofia calendar day. When a stored daily point shares that date, use the newer observation for the plotted point.
- Let pointer, touch and keyboard interaction select a point and show its date, source-check time and count.
- Compare the current count with the previous Sofia calendar day's closing count. Derive the baseline from the API's daily records.
- Show the comparison directly below the big count. Use “С 2 повече от вчера.” or “С 2 по-малко от вчера.” only when the displayed observation is from today in Sofia and the baseline is yesterday. Use the explicit baseline date for an older observation or another comparison day. Omit the comparison if that day's baseline is unavailable.
- Below the net comparison, show “10 добавени · 5 премахнати” using OboApp's observed transitions across every retained capture from the preceding Sofia day's closing check through the current check. Include temporary appearances and reappearances; these counts can exceed endpoint incident counts. Added minus removed must equal the net change. Keep verified zeroes.
- Require both endpoint counts and exact observation times to match the displayed current count and net comparison. A mismatch keeps display totals unavailable until a later publication aligns the captures. Do not substitute differences between two lists.
- Make the breakdown a keyboard-accessible disclosure with both actual endpoint dates and times, number of detailed checks, repeated-appearance semantics, observed gap intervals and provider staleness when reported. Explain the usual 30-minute schedule from 07:00 through 22:30, that changes between checks may be missed, that continuity is unknown and that listing removal does not confirm restored service. Escape closes it and keeps focus on its summary. Keep it compact at desktop, phone and landscape sizes, with keyboard scrolling for long explanations.
- When the provider returns unavailable totals, show “Няма данни за добавени и премахнати” and explain missing endpoints, missing incident details, an exceeded capture limit or missing history. Keep provider coverage in public data. Omit the breakdown when no changes response is supplied.
- A missing historical date remains unknown. The website does not maintain or backfill its own source history.
- Plot Toplo listings and temperature on the listings chart, with a separate
  °C axis. Its heading opens the incident list. Plot the municipal station
  total, low pressure, faults and planned repairs together on the crisis
  chart. Use the same station colors and dates on the home and crisis pages.
- Start each selection on the latest observation in its own chart. Support
  pointer, touch and keyboard selection within that chart. Show
  “няма данни” for a missing measure, keep reported zeroes and break each line
  across its own gaps. The listing check time belongs to the listing alone.
  Selecting a chart day leaves the headline on its current listing snapshot.
- Give the graph most of the timeline space. Keep the selected date and values
  in a compact readout. Use short visible labels for the counts on phones,
  preserve their full accessible names and keep the layout stable at gaps.
- Beside the selected incident count, show the change from the previous calendar day as `↑ 2`, `↓ 2` or `→ 0`. Compare against that day's closing count using the supplied observations, including a preceding day outside the displayed period. Omit the change when the preceding calendar day is missing. Describe the direction and amount in the chart's accessible label.

### Heating season milestone

- Mark 29 October 2026 as the start of the phased heating rollout for the 2026/2027 season in Sofia. Use the event date from [Toplofikatsia Sofia's announcement](https://toplo.bg/heating_season2627), published on 28 October 2026.
- Show a compact chart annotation with the date, a Bulgarian label describing the phased start and a link to the announcement. Keep it readable and accessible by keyboard on desktop and phones.
- Position the marker by its Sofia calendar date within the displayed period. Keep it visible when available incident observations start after 29 October 2026. A missing observation on the milestone date remains unknown.

### Pressure zone announcement

- Mark 3 December 2026 with “Нови данни за топлоподаването”, linking to [Toplofikatsia Sofia's Facebook announcement](https://www.facebook.com/www.toplo.bg/posts/pfbid026ye5YqP47gwLbD2D7ZDHNqG3CZK3LmQB7A7kUceDW5pvmxTZjGZegCxnNVpjpRVEl). The date and category names are also confirmed by the [official website announcement](https://toplo.bg/new_funct).
- The marker identifies the announcement date. Each zone first contributes to the count when it appears in a complete provider capture. Preserve older counts as recorded and keep missing days unknown.
- Use the same accessible source links and date positioning as the heating milestone. Keep multiple annotations readable at desktop width, 320px portrait and phone landscape.

### Outside temperature

- Overlay Sofia's daily mean outside temperature on the same dates, with a separate right-hand axis in °C. Label the incident count and temperature series clearly, using different colors and a dashed temperature line.
- Use Open-Meteo's ECMWF IFS historical model at Sofia city coordinates `42.6977, 23.3219`. Explain the calculated daily model averages in the footer's weather details.
- Calculate averages from hourly temperatures at two metres above ground, grouped into `Europe/Sofia` calendar days. Require every hour in the local day, including 23-hour and 25-hour days at daylight saving changes.
- Fetch temperature history during publication for up to the latest 366 calendar days of the incident timeline, ending at yesterday in Sofia. Keep today's unfinished daily mean unknown, even if the provider returns populated forecast hours. Leave missing and incomplete days unknown, and break the temperature line at gaps. Never move a temperature onto another date.
- Use the listing chart's dates for the temperature overlay. Preserve gaps in
  weather coverage and show the available measures for the selected date.
- Add Open-Meteo and a CC BY 4.0 licence link to the bottom credit alongside OboApp. Selecting Open-Meteo opens a small disclosure about daily averages, the ECMWF IFS model and a provider link. A hover hint points to these details. Support touch and keyboard activation; Escape closes the details and keeps focus on the label.
- A weather request failure leaves the incident chart available. Explain unavailability in the footer details and keep missing values explicit when selecting a chart day. Browser refreshes read only the site's bundled public timeline JSON.
- The overlay supports visual comparison of all listed accidents, repairs and heat supply zones with temperature. The count includes active listed records, so this view does not establish the number of new incidents or a causal relationship.

## Citywide heating report

- Link to `kriza/` from the timeline with “Кризата с парното в София”. Use the
  same page heading and introduce the sources with “Данни от кризисния щаб и
  от Топлофикация София.” Keep `heating/` as a static redirect for older links.
- Mark 30 November 2026, the day Sofia Municipality began publishing its heating
  crisis bulletin. In both station charts, include that date when it falls in
  the 30-day reporting window. The first dated station count is 2 December.
  Link the marker to the [municipality's announcement](https://www.sofia.bg/bg/web/guest/w/8205651).
- Keep the listing counter, its historical series and daily changes tied to the
  complete Toplo listing.
- Show the latest dated municipal station total and the number affected by
  faults, planned repairs and low pressure. Show the total number of stations
  when the source provides it. Calculate a daily change only between known
  totals on consecutive dates in this series.
- Use the latest complete municipal bulletin. Show up to 30 calendar days
  ending on the later of the bulletin date and the latest station reading.
  Repair updates leave this period unchanged. Plot the total and the three
  cause counts with a legend. Break each line at its own missing values and
  dates, and provide the daily numbers in a keyboard-accessible table.
  Credit the publisher with the original bulletin date and the source-read
  time when available. Identify an archive timestamp as such.
- Show recent Toplo reports with separate counts for faults repaired, planned
  work completed and stations restored after each. Keep the effective date,
  publication date and link to the original slide. Show the municipality's
  latest repair address lists since the start of the station-history window
  with their reported periods. A dispatch update can follow the last station
  count. A list of addresses supplies no repair or station count.
- Link to the municipal map, the education lookup and the crisis bulletin.
  Keep station and restoration reports readable in the initial HTML at 320px.

## Full incident list

- Keep the compact main view and open the full list from “Аварии, ремонти и зони” in the heading. Keep the heading text stable after data refreshes. Include the Toplo source link in the dialog and the no-JavaScript fallback.
- Use a native dialog with its own scrolling content, a visible close button and a source-check timestamp.
- Include every record from the validated incident snapshot. Show the total and visible count.
- Offer filters for all entries and each of the four categories: accidents, repairs, zones with disrupted heat supply and zones without heat supply. Count each category explicitly in the list summary.
- Offer four sorts: oldest reported start, largest net deadline extension, newest reported start and earliest current estimate. Default to oldest reported start.
- Sort missing comparison values after known values. Retain negative deadline changes as earlier corrections.
- Use stable secondary ordering for records with equal sort values.
- Number visible records from 1 in the selected sort and filter. Explain that these numbers follow the displayed list. Link each record's title and detail action to its own shareable page.
- Each record shows its name, affected addresses, category, reported age, reported start, current estimate, first recorded estimate and first capture date when available. Name zone categories as “Зона с нарушено топлоподаване” and “Зона без топлоподаване” in the list, detail page and sharing images.
- Label missing dates and baselines clearly. Do not manufacture estimates.
- Calculate age in calendar days relative to the snapshot's Sofia date. Display “От посоченото начало: 1 ден” or the plural day count. Use “Началото е в деня на проверката.” for the same calendar day and “Посоченото начало е след датата на проверката.” for a future start. Keep the underlying future age at zero, and omit the age when the start is unknown. Explain the reference date once in the dialog.
- Display source incident dates as source calendar dates. Their displayed clock values and `Z` suffix have unresolved timezone semantics, so the interface does not promise precise elapsed hours.
- Describe a deadline extension as the current estimate minus the first estimate OboApp captured. That first capture can be later than the original announcement.
- Use “Текущият срок е с 1 ден по-ранен от първия запазен срок.” or “по-късен” to identify both the direction and comparison. Use “около” only for rounded fractional days, and “по-малко от 1 ден” for smaller differences. Equal estimates “съвпадат”; do not imply that no intermediate changes happened. Distinguish a missing current completion estimate from a missing first saved estimate.
- Flag records whose reported start changed from the first saved start. A stable website record does not establish uninterrupted loss of service.
- Flag a current estimate whose source calendar date has passed while its record remains listed.
- Keep records with passed estimates in the list until the provider's current listing removes them.
- Escape and the close button close the dialog. Return keyboard focus to the opener. Offer a source-list link when JavaScript is unavailable.
- Preserve focus on the same incident action after a successful refresh. If the focused record leaves the list, move focus to the sort control.

## Individual incident pages

- Give each current incident a static page at `incident/{encoded-id}/`, using URL-safe base64 of its UTF-8 stable `id`. Changes to `accidentId`, sort or filters do not change its link.
- Lead with the incident name, type and affected addresses. Show the original source-check timestamp as “Последна проверка”. Put the announced deadline and days remaining or overdue first in the summary.
- Show position and total as a smaller secondary card across the complete current listing of all four categories, sorted by oldest reported start with the same stable tie ordering as the list. Use the plain label “Място в списъка”, explain the date ordering and state that the repair order is unknown.
- Keep this comparable position independent of the list's selected sort and type filter. A missing incident has no current position.
- Show the signed calendar days from the source-check date in Sofia to the current estimate's source calendar date. A passed estimate is overdue; an unknown estimate stays unknown.
- When OboApp supplies a matching municipal outage, show “Какво съобщава общината”
  with the dated municipal repair stage, forecast and available crew assignments.
  Explain that OboApp inferred the match from the address and reported start.
  Preserve the municipal report's date precision and the original Toplo deadline
  history. Show only assignments explicitly linked to this municipal outage.
  Omit the section when the match is absent, uncertain or belongs to another
  occurrence. A missing crew assignment leaves attendance unknown.
- Under “Как се промени срокът”, compare the first and latest checks in two readable cards. Each card separates the check date from the announced deadline and describes days remaining or overdue in ordinary Bulgarian. Show the net difference from the first captured estimate above the cards. Stack cards on narrow screens.
- Keep the first-versus-current cards separate from the daily history. Explain that the daily samples can omit changes made within a day. When only the current check is known, say so.
- Use the latest 14 Sofia calendar days as the daily history window, ending on the current listing's observation date. Reuse that current capture for the final day and use OboApp's last complete capture from each preceding day. Start each incident's chronological table at the first available daily capture in that window that contains its stable ID. Under “Промени по дни”, retain this first row and then show changes in listing state, position, complete-list total or announced deadline's source calendar date. A later check time and the natural days-remaining countdown do not add rows.
- For each displayed day, show its actual source-check timestamp, the incident's position and complete-list total, announced deadline and signed calendar days remaining when known. Calculate positions across the complete listing of all four categories with the same oldest-first ordering and tie rules as the current summary.
- After the first appearance, distinguish an unavailable daily capture, an incident absent from a complete capture, a verified empty listing and a listed incident with no estimate. Summarize repeated unchanged unavailable or absent days as a date range. Listing absence does not confirm restoration of service.
- Compare the current capture with the preceding Sofia calendar day only when the incident is present in both. Use the full daily samples for this comparison, including samples omitted from the change table. Compare positions when known and deadlines only when both estimates are known. Name both dates explicitly, including for older observations.
- Label the coverage period and daily sampling clearly. The period runs from the first displayed appearance through the current observation date even when the latest change row is older. Keep first-record baselines outside the table unless a complete dated capture actually supplies that row. An earlier `firstObservedAt` does not add leading empty rows. Aggregate counts and first-record fields do not fill detailed-history gaps.
- Keep the table readable at 320px and accessible with a keyboard. Preserve the current summary, first-versus-current deadline cards and stable incident URL.
- Keep reported start, age, first check and changed-start warning under a keyboard-accessible “Още подробности” disclosure. Preserve distinctions between unknown current and first recorded estimates.
- Use the normal incident URL for browser sharing. Keep the page focused on incident information and omit a dedicated copy-link control.
- Link back to the complete list using the main page's `#incidents` fragment, which opens the incident dialog on arrival.
- Refresh the page from the same public incident snapshot as the main list. Preserve a newer snapshot and its timestamp after an older or failed refresh.
- When a newer complete listing omits the incident, remove its current position and say it is no longer listed. Listing removal does not confirm resolution.
- Publish a custom 404 incident shell so previously shared incident paths can check the current listing after their static page is removed by a later publication. Keep ordinary unknown routes understandable and link back to the main view.
- Keep the detail page scrollable at desktop and phone widths. Supply readable incident details in the initial HTML and give each page its own canonical URL, metadata and landscape and square sharing images.

## Data and failure behavior

- OboApp is the data provider. This website fetches its API during publication and serves the resulting public JSON from its own origin.
- Read the timeline, current incident listing and bounded dated incident listings during publication. Fetch each daily listing once for all incident pages. Reject incomplete, malformed or mismatched responses.
- Require the declared incident count to match the complete list and require unique identities within a capture.
- Use `id`, derived from Toplo's `ContentItemId`, for stable record identity. `accidentId` is a within-capture listing identity and can change between reads.
- Keep unknown estimates and first observations as null values. Never convert missing data into a false zero.
- Accept the four documented record types and reject unsupported types. Pressure zones retain a missing restoration estimate as unknown.
- Preserve historical counts as recorded when the provider adds zone categories. Additions and removals continue to describe changes in listing membership, including newly supported categories.
- A failed API read or invalid build input stops publication, preserving the previous successful release. The documented missing-history response for a dated listing produces an unknown day; other request failures stop publication.
- Browser refresh failures preserve the last valid records and their timestamp. Do not replace a newer incident observation with an older one.
- Refresh the counter data while the page is visible. Refresh incident data when the list opens and while it remains open.
- Treat source text as text. Upstream names or addresses cannot inject markup or executable code.

## Visual design and interaction

- Use a dark charcoal background, deep red details and warm ivory text. Keep the existing CSS color tokens consistent across the site and sharing images.
- Use the bundled Sofia Sans font with system fallbacks. Preserve its OFL license.
- Place the two charts side by side on desktop and stack them on narrow phones. Keep the counter compact and let the page scroll where the charts need more height.
- Support narrow 320px phones, common phone sizes, tablets, desktop widths and short landscape screens without clipping controls or text.
- Give the bottom part of the page a tilted road with depth, moving circular manhole covers and varied positions.
- On phone landscape screens, hide the road, manholes, steam and playful hint to give the charts more room. Keep the source credits in a small footer. Restore the road in portrait.
- Tapping or clicking a cover releases steam and sends the lid into the air. Cycle playful text sounds such as “ПСССТ!”, “ФШШШШ!” and “БУМ!”.
- The road interaction does not change real counts or records. Keep the removed pause button absent.
- Respect reduced-motion preferences and pause background motion when the page is hidden or keyboard interaction needs a stable target.
- Read the focused manhole's current `:focus-visible` state when animating, so a change between keyboard and pointer input cannot leave the road paused from a cached focus state.
- Keep “с данни от OboApp и Open-Meteo” faint at the bottom right, with links to `https://oboapp.online` and `https://open-meteo.com/`, plus a small CC BY 4.0 licence link. Keep the credit readable on narrow phones without competing with the counter or overlapping the road hint.
- Keep Bulgarian text neutral or use informal ти when addressing the visitor.

## Social sharing and public hosting

- Use `https://nastud.site/` as the production canonical URL and serve it over HTTPS.
- Put meaningful title, description, canonical, Open Graph and Twitter metadata in the initial HTML so social crawlers can read it without running JavaScript.
- Generate real PNG sharing images at 1200 by 630 and 1200 by 1200 using the bundled font.
- Include the observed count and original source-check time in sharing output.
- Keep `share.png` as a stable path. Version its URL with a content hash so new previews can update while previously published links remain usable.
- Generate the static hosting files, sitemap and robots file as part of the same publication.
- Keep the counter, list, JSON and sharing images in one coherent release.

## Acceptance checks

Automated tests cover observation dates, real zero values, missing baselines,
stale data, input validation, list completeness, sorting, missing and earlier
estimates, source-date handling, safe bootstrap data and sharing image output.
Daily incident checks cover capture-date validation, tied and unknown starts,
changed listing IDs, missing days, empty captures, absence and reappearance,
deadline comparisons and Sofia midnight and daylight-saving boundaries.

Browser review covers the main view, graph interaction, full-list opening,
sorting, filtering, scrolling, close and focus behavior at desktop and phone
widths. Release review verifies that the live list and counter share the same
count and observation timestamp.

Temperature checks cover date alignment, daylight saving changes, negative and
zero values, incomplete days, provider failures and the independent °C axis.
