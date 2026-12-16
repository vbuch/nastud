import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite, fetchHeatingData, fetchIncidentDailyHistory, fetchIncidents, fetchTimeline, getIncidentsUrl } from "../build.mjs";
import { normalizeTimeline, presentation, serializeData } from "../data.mjs";
import { getIncidentPath } from "../src/incident-history.js";
import { getDailyHistoryDates } from "../src/incident-daily.js";
import { normalizeStationSeries } from "../src/station-series.js";
import { normalizeTimeline as normalizeClientTimeline } from "../src/app.js";

const fixture = JSON.parse(await readFile(new URL("./fixtures/timeline.json", import.meta.url), "utf8"));
const incidents = JSON.parse(await readFile(new URL("./fixtures/incidents.json", import.meta.url), "utf8"));
const pressureZones = JSON.parse(await readFile(new URL("./fixtures/incidents-pressure-zones.json", import.meta.url), "utf8"));

test("the public timeline and bootstrap retain separate incident and station counts for the same day", async () => {
  const { stationHistory } = JSON.parse(await readFile(new URL("./fixtures/heating.json", import.meta.url), "utf8"));
  const day = stationHistory.reportDate;
  const listing = { count: 39, observedAt: day + "T18:30:00Z" };
  const data = { ...fixture, current: listing, daily: [...fixture.daily, { date: day, ...listing }] };
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-station-timeline-"));
  try {
    const { html } = await buildSite({ data, heating: { stationHistory }, outDirectory });
    const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));
    const bootstrap = /<script id="initial-timeline" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
    assert.deepEqual(JSON.parse(bootstrap[1]), published);
    assert.equal(published.daily.find((row) => row.date === day).count, 39);
    assert.equal(published.current.count, 39);
    assert.deepEqual(published.stations.daily.find((row) => row.date === day), {
      date: day, without: 649, pressure: 517, outages: 107, planned: 25,
    });
    assert.equal(published.stations.reportDate, "2026-12-11");
    assert.deepEqual(published.stations.daily.at(-1), {
      date: "2026-12-16", without: 760, pressure: 368, outages: 371, planned: 21,
    });
    assert.deepEqual(normalizeClientTimeline(published).stations, published.stations);
    assert.deepEqual(published.stations, normalizeStationSeries(stationHistory));
    assert.ok(!Object.hasOwn(published.stations, "repairs"));
    assert.equal(published.stations.observedAt, stationHistory.observedAt);
    assert.equal(published.stations.sourceReadAt, stationHistory.sourceReadAt);
    const rebuilt = await buildSite({ data: published, outDirectory });
    assert.deepEqual(rebuilt.timeline.stations, published.stations);
    const missing = await buildSite({ data: published, heating: { stationHistory: null }, outDirectory });
    assert.equal(missing.timeline.stations, null);
    assert.deepEqual(missing.timeline.current, published.current);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("the municipal station series preserves missing days, unknown counts, and verified zeroes", async () => {
  const { stationHistory } = JSON.parse(await readFile(new URL("./fixtures/heating.json", import.meta.url), "utf8"));
  const daily = [
    { date: "2026-12-07", without: null, pressure: 7, outages: null, planned: 0 },
    { date: "2026-12-09", without: 0 },
  ];
  const value = { ...stationHistory, daily, sourceReadAt: null };
  assert.deepEqual(normalizeStationSeries(value).daily, [
    daily[0],
    { ...daily[1], pressure: null, outages: null, planned: null },
  ]);
  assert.equal(normalizeStationSeries(value).sourceReadAt, null);
  assert.equal(normalizeTimeline({ ...fixture, stations: undefined }).stations, null);
  const invalidDaily = [
    [daily[1], daily[0]], [daily[0], daily[0]], [{ date: "2026-02-31", without: 0 }],
    [{ date: "2026-12-17", without: 0 }], [{ date: "2026-11-11", without: 0 }],
    [{ date: "2026-11-16", without: 0 }, { date: "2026-12-16", without: 760 }],
    [{ date: "2026-12-09", without: -1 }], [{ date: "2026-12-09", without: "4" }],
    [{ ...daily[0], pressure: -1 }], [{ ...daily[0], outages: "7" }], [{ ...daily[0], planned: 2.5 }],
  ];
  for (const invalid of invalidDaily) {
    assert.throws(() => normalizeStationSeries({ ...value, daily: invalid }));
  }
  assert.throws(() => normalizeStationSeries({ ...value, sourceUrl: "https://example.test/data" }));
  assert.throws(() => normalizeStationSeries({ ...value, observedAt: "2026-12-11" }));
  assert.throws(() => normalizeStationSeries({ ...value, sourceReadAt: "2026-12-17T00:00:00Z" }));
});

test("publishes independent station and incident totals and municipal details only on matched pages", async () => {
  const heating = JSON.parse(await readFile(new URL("./fixtures/heating.json", import.meta.url), "utf8"));
  const history = JSON.parse(await readFile(new URL("./fixtures/incident-daily.json", import.meta.url), "utf8"));
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-heating-"));
  const options = { outDirectory, data: fixture, incidents, incidentDaily: history, heating, siteUrl: "https://example.com/preview/" };
  try {
    const { html, timeline } = await buildSite(options);
    assert.match(html, /href="\.\/kriza\/">Кризата с парното в София/);
    assert.equal(timeline.current.count, incidents.count);
    assert.equal(timeline.current.observedAt, incidents.observedAt);
    const heatingPage = await readFile(join(outDirectory, "kriza/index.html"), "utf8");
    assert.match(heatingPage, /class="station-count">760</);
    const crisisUrl = "https://example.com/preview/kriza/";
    assert.ok(heatingPage.includes('<link rel="canonical" href="' + crisisUrl + '">'));
    assert.ok(heatingPage.includes('<meta property="og:url" content="' + crisisUrl + '">'));
    const previousPage = await readFile(join(outDirectory, "heating/index.html"), "utf8");
    assert.match(previousPage, /http-equiv="refresh" content="0;\s*url=\.\.\/kriza\/"/i);
    assert.match(previousPage, /<a href="\.\.\/kriza\/">[^<]+<\/a>/);
    assert.ok(previousPage.includes('<link rel="canonical" href="' + crisisUrl + '">'));
    const sitemap = await readFile(join(outDirectory, "sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("<loc>" + crisisUrl + "</loc>"));
    assert.doesNotMatch(sitemap, /\/heating\/<\/loc>/);
    const matched = await readFile(join(outDirectory, getIncidentPath("repair"), "index.html"), "utf8");
    assert.match(matched, /<h2>Какво съобщава общината<\/h2>/);
    const unmatched = await readFile(join(outDirectory, getIncidentPath("oldest"), "index.html"), "utf8");
    assert.doesNotMatch(unmatched, /<h2>Какво съобщава общината<\/h2>/);
    const enriched = JSON.parse(await readFile(join(outDirectory, "incidents.json"), "utf8"));
    assert.equal(enriched.municipalReports[0].incidentId, "repair");
    await buildSite({ ...options, incidents: enriched, heating: null });
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("heating reads use the configured origin and API key and preserve missing reports", async (context) => {
  const paths = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://api.example.test");
    assert.equal(options.headers["X-Api-Key"], "test-key");
    assert.equal(options.redirect, "error");
    paths.push(url.pathname);
    const data = url.pathname.endsWith("/heating-links") ? { link: null } : { reports: [], nextCursor: null };
    return Response.json(data);
  });
  const result = await fetchHeatingData("https://api.example.test/v1/sources/toplo-bg/timeline", "test-key", incidents);
  assert.deepEqual(result, { stationHistory: null, restorations: [], municipalReports: [] });
  assert.deepEqual(paths, ["/v1/heating-reports", "/v1/heating-reports", ...incidents.incidents.map(() => "/v1/heating-links")]);
});

test("uses yesterday for today's snapshot and preserves explicit dates for an older snapshot", () => {
  const timeline = normalizeTimeline(fixture);
  assert.equal(presentation(timeline, new Date("2026-11-09T20:40:00Z")).comparison, "С 4 по-малко от вчера.");
  const stale = presentation(timeline, new Date("2026-11-10T10:00:00Z"));
  assert.match(stale.observedLabel, /9 ноември/);
  assert.equal(stale.comparison, "С 4 по-малко от 8 ноември.");
  assert.equal(stale.notice, "");
  assert.equal(stale.currentDatetime, fixture.current.observedAt);
});

test("handles a real zero using the API's daily baseline", () => {
  const timeline = normalizeTimeline({ ...fixture, current: { ...fixture.current, count: 0 } });
  assert.equal(timeline.comparison.count, 103);
  assert.equal(timeline.comparison.change, -103);
  const values = presentation(timeline, new Date("2026-11-20T12:00:00Z"));
  assert.equal(values.count, "0");
  assert.equal(values.notice, "");
  assert.equal(values.currentDatetime, fixture.current.observedAt);
});

test("omits a comparison when yesterday is missing", () => {
  assert.equal(normalizeTimeline({ ...fixture, daily: [] }).comparison, null);
});

test("uses the new nightly closing count after the next Sofia day begins", () => {
  const daily = [
    ...fixture.daily.filter((day) => {
      return day.date !== "2026-11-10";
    }),
    { date: "2026-11-10", count: 98, observedAt: "2026-11-10T20:30:00.000Z" },
  ];
  const timeline = normalizeTimeline({
    ...fixture,
    current: { count: 95, observedAt: "2026-11-11T05:00:00.000Z" },
    daily,
  });

  assert.deepEqual(timeline.daily, daily);
  assert.deepEqual(timeline.comparison, {
    date: "2026-11-10",
    count: 98,
    observedAt: "2026-11-10T20:30:00.000Z",
    change: -3,
  });
  assert.equal(presentation(timeline, new Date("2026-11-11T05:10:00Z")).comparison, "С 3 по-малко от вчера.");
});

test("rejects malformed or mismatched source data", () => {
  assert.throws(() => normalizeTimeline({ ...fixture, current: { count: -1, observedAt: fixture.current.observedAt } }));
  assert.throws(() => normalizeTimeline({ ...fixture, daily: [{ date: "2026-11-08", count: 103, observedAt: "2026-11-09T12:00:00Z" }] }));
  assert.throws(() => normalizeTimeline({ ...fixture, sourceType: "another-source" }));
});

test("rejects observation times without an explicit timezone", () => {
  for (const observedAt of ["2026-11-09T20:30:00", "2026-11-09"]) {
    assert.throws(() => normalizeTimeline({
      ...fixture,
      current: { count: 99, observedAt },
    }), /observation time is invalid/);
  }
});

test("normalizes explicit timezone offsets before comparing calendar dates", () => {
  const timeline = normalizeTimeline({
    ...fixture,
    current: { count: 99, observedAt: "2026-11-09T22:30:00+02:00" },
  });

  assert.equal(timeline.current.observedAt, "2026-11-09T20:30:00.000Z");
  assert.equal(timeline.comparison.change, -4);
});

test("escapes JSON bootstrap values that could close its script element", () => {
  assert.equal(serializeData({ value: "</script>" }).includes("<"), false);
});

test("builds crawler-visible metadata and real landscape and square PNG cards", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-build-"));
  try {
    const { html, imageName } = await buildSite({ data: fixture, outDirectory, now: new Date("2026-11-09T20:40:00Z") });
    assert.match(html, /99 аварии, ремонти и зони/);
    assert.match(html, /property="og:title" content="Аварии, ремонти и зони на Топлофикация \| На студ"/);
    assert.match(html, /property="og:description" content="Последният публикуван брой и дневната история на авариите, ремонтите и зоните без или с нарушено топлоподаване\. С данни от OboApp\."/);
    assert.match(html, /property="og:image"/);
    assert.match(html, new RegExp("https://nastud\\.site/" + imageName.replace(".", "\\.")));
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /rel="canonical"/);
    assert.equal(html.includes("{{"), false);
    assert.equal((await readFile(join(outDirectory, "CNAME"), "utf8")).trim(), "nastud.site");
    for (const [name, expectedHeight] of [[imageName, 630], ["share-square.png", 1200]]) {
      const png = await readFile(join(outDirectory, name));
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), expectedHeight);
    }
    const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));
    assert.equal(published.current.count, 99);
    assert.equal(published.comparison.change, -4);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("publishes exactly the supplied API dates and counts without a historical-file input", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-api-build-"));
  const daily = [
    { date: "2026-11-08", count: 104, observedAt: "2026-11-08T20:30:00.000Z" },
    { date: "2026-11-10", count: 98, observedAt: "2026-11-10T20:30:00.000Z" },
  ];
  const current = { count: 95, observedAt: "2026-11-11T05:00:00.000Z" };
  try {
    await buildSite({
      data: { ...fixture, current, daily },
      outDirectory,
      requireCurrent: true,
      now: new Date("2026-11-11T05:10:00Z"),
    });
    const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));

    assert.deepEqual(published.current, current);
    assert.deepEqual(published.daily, daily);
    assert.deepEqual(published.comparison, { ...daily[1], change: -3 });
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("refuses to publish an unavailable snapshot as a false count", async () => {
  await assert.rejects(buildSite({ data: { ...fixture, current: null }, requireCurrent: true }), /current snapshot is required/);
});

test("publishes the full listing and aligns the counter with its successful source check", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-list-build-"));
  const input = structuredClone(incidents);
  input.incidents[0].name = "</script><img src=x onerror=alert(1)>";
  try {
    const { html, timeline } = await buildSite({ data: fixture, incidents: input, outDirectory });
    const published = JSON.parse(await readFile(join(outDirectory, "incidents.json"), "utf8"));
    const bootstrap = /<script id="initial-incidents" type="application\/json">([\s\S]*?)<\/script>/.exec(html);

    assert.equal(published.incidents.length, input.count);
    assert.equal(published.incidents[0].firstEstimatedEnd, input.incidents[0].firstEstimatedEnd);
    assert.deepEqual(timeline.current, { count: input.count, observedAt: input.observedAt });
    assert.ok(bootstrap);
    assert.equal(JSON.parse(bootstrap[1]).incidents[0].name, input.incidents[0].name);
    assert.equal(bootstrap[1].includes("<"), false);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("publishes a complete mixed listing with pressure zone pages and unknown estimates", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-zones-build-"));
  try {
    const { html, timeline } = await buildSite({ data: fixture, incidents: pressureZones, outDirectory });
    const published = JSON.parse(await readFile(join(outDirectory, "incidents.json"), "utf8"));

    assert.deepEqual(timeline.current, { count: pressureZones.count, observedAt: pressureZones.observedAt });
    assert.deepEqual(published.incidents, pressureZones.incidents);
    assert.match(html, /5 аварии, ремонти и зони/);
    assert.match(html, /<option value="disrupted-heat-supply-zone">Зони с нарушено топлоподаване<\/option>/);
    assert.match(html, /<option value="no-heat-supply-zone">Зони без топлоподаване<\/option>/);

    const zoneLabels = new Map([
      ["disrupted-heat-supply-zone", "Зона с нарушено топлоподаване"],
      ["no-heat-supply-zone", "Зона без топлоподаване"],
    ]);
    const zones = published.incidents.filter((incident) => {
      return zoneLabels.has(incident.type);
    });
    assert.deepEqual(zones.map((zone) => {
      return zone.type;
    }), [...zoneLabels.keys()]);
    for (const zone of zones) {
      assert.equal(zone.estimatedEnd, null);
      assert.equal(zone.firstEstimatedEnd, null);
      const path = getIncidentPath(zone.id);
      const detail = await readFile(join(outDirectory, path, "index.html"), "utf8");
      assert.ok(detail.includes(zoneLabels.get(zone.type)));
      assert.match(detail, /Няма обявена дата за приключване/);
      assert.match(detail, /от 5<\/span>/);
      for (const [name, height] of [["share.png", 630], ["share-square.png", 1200]]) {
        const png = await readFile(join(outDirectory, path, name));
        assert.equal(png.subarray(1, 4).toString(), "PNG");
        assert.equal(png.readUInt32BE(16), 1200);
        assert.equal(png.readUInt32BE(20), height);
      }
    }
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("derives the incident endpoint on the configured API origin without timeline query parameters", () => {
  assert.equal(
    getIncidentsUrl("https://api.example.com/v1/sources/toplo-bg/timeline?days=366#history"),
    "https://api.example.com/v1/sources/toplo-bg/incidents",
  );
  assert.throws(() => getIncidentsUrl("https://api.example.com/v1/messages"), /Toplo source timeline/);
});

test("fetches each previous daily capture once with authentication and reuses the current capture", async (context) => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    requests.push({ target, options });
    const date = target.searchParams.get("date");
    if (date < "2026-11-09") {
      return Response.json({ error: "No complete incident listing is available for the requested date" }, { status: 503 });
    }
    return Response.json({ ...incidents, observedAt: date + "T20:00:00Z" });
  });
  const history = await fetchIncidentDailyHistory("https://api.example.com/v1/sources/toplo-bg/timeline?days=366", "private-test-key", incidents);
  assert.equal(requests.length, 13);
  assert.equal(new Set(requests.map(({ target }) => {
    return target.searchParams.get("date");
  })).size, 13);
  assert.equal(history.startDate, "2026-10-29");
  assert.equal(history.endDate, "2026-11-11");
  assert.equal(history.daily[0].snapshot, null);
  assert.equal(history.daily.at(-2).snapshot.observedAt, "2026-11-10T20:00:00Z");
  assert.equal(history.daily.at(-1).snapshot.observedAt, incidents.observedAt);
  for (const { target, options } of requests) {
    assert.equal(target.origin, "https://api.example.com");
    assert.equal(target.pathname, "/v1/sources/toplo-bg/incidents");
    assert.equal(options.headers["X-Api-Key"], "private-test-key");
    assert.equal(options.redirect, "error");
  }
  assert.equal(JSON.stringify(history).includes("private-test-key"), false);
});

test("daily publication rejects unrelated outages, malformed captures and response-size overruns", async (context) => {
  const apiUrl = "https://api.example.com/v1/sources/toplo-bg/timeline";
  const invalid = [
    () => Response.json({ error: "Storage unavailable" }, { status: 503 }),
    () => Response.json({ error: "Unauthorized" }, { status: 401 }),
    () => Response.json({ error: "Rate limited" }, { status: 429 }),
    () => Response.json(incidents),
    () => Response.json({ ...incidents, observedAt: "2026-10-29T15:00:00Z", count: 4 }),
    () => new Response("bad json"),
    () => new Response(" ".repeat(1_000_001)),
    () => new Response("{}", { headers: { "content-length": "1000001" } }),
    () => {
      throw new Error("Network failure");
    },
  ];
  context.mock.method(globalThis, "fetch", invalid[0]);
  for (const response of invalid) {
    globalThis.fetch = response;
    await assert.rejects(fetchIncidentDailyHistory(apiUrl, "test-key", incidents));
  }
});

test("publishes daily history as public JSON and escaped useful initial incident HTML", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-daily-build-"));
  const history = JSON.parse(await readFile(new URL("./fixtures/incident-daily.json", import.meta.url), "utf8"));
  try {
    await buildSite({ data: fixture, incidents, incidentDaily: history, outDirectory });
    const published = JSON.parse(await readFile(join(outDirectory, "incident-daily.json"), "utf8"));
    const html = await readFile(join(outDirectory, getIncidentPath("oldest"), "index.html"), "utf8");
    const bootstrap = /<script id="initial-incident-daily" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
    assert.deepEqual(published, JSON.parse(bootstrap[1]));
    assert.equal(published.daily.length, 14);
    assert.deepEqual(published.daily.map((day) => {
      return day.date;
    }), getDailyHistoryDates(incidents.observedAt));
    assert.match(html, /<table/);
    assert.match(html, /2026-11-10T/);
    assert.match(html, /Промени по дни/);
    const tableBody = /<tbody>([\s\S]*?)<\/tbody>/.exec(html)[1];
    assert.equal((tableBody.match(/<tr /g) ?? []).length, 3);
    assert.match(tableBody, /09\.11\.2026/);
    assert.doesNotMatch(tableBody, /29\.10\.2026|Няма дневна проверка|Не е в списъка/);
    const repairHtml = await readFile(join(outDirectory, getIncidentPath("repair"), "index.html"), "utf8");
    const repairBody = /<tbody>([\s\S]*?)<\/tbody>/.exec(repairHtml)[1];
    assert.match(repairBody, /Не е в списъка \(общо 2\)/);
    assert.equal(bootstrap[1].includes("<"), false);

    const mismatched = structuredClone(history);
    mismatched.daily.at(-1).snapshot.incidents[0].estimatedEnd = null;
    await assert.rejects(buildSite({ data: fixture, incidents, incidentDaily: mismatched, outDirectory }), /current complete capture/);
    await assert.rejects(buildSite({ data: fixture, incidentDaily: history, outDirectory }), /current complete capture/);
    assert.deepEqual(JSON.parse(await readFile(join(outDirectory, "incident-daily.json"), "utf8")), published);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("fetches authenticated listing data and refuses unavailable or partial listings", async (context) => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url: String(url), options });
    return Response.json(incidents);
  });
  const result = await fetchIncidents("https://api.example.com/v1/sources/toplo-bg/timeline?days=366", "test-key");
  assert.equal(result.count, 3);
  assert.equal(requests[0].url, "https://api.example.com/v1/sources/toplo-bg/incidents");
  assert.equal(requests[0].options.headers["X-Api-Key"], "test-key");
  assert.equal(requests[0].options.redirect, "error");

  globalThis.fetch = async () => {
    return new Response("Unavailable", { status: 503 });
  };
  await assert.rejects(fetchIncidents("https://api.example.com/v1/sources/toplo-bg/timeline", "test-key"), /HTTP 503/);
  globalThis.fetch = async () => {
    return Response.json({ ...incidents, count: 4 });
  };
  await assert.rejects(fetchIncidents("https://api.example.com/v1/sources/toplo-bg/timeline", "test-key"));
});

test("rejects insecure API URLs and credentials embedded in URLs before sending a key", async () => {
  await assert.rejects(fetchTimeline("http://api.example.com/v1/sources/toplo-bg/timeline", "test-key"), /HTTPS/);
  await assert.rejects(fetchTimeline("https://user:password@api.example.com/v1/sources/toplo-bg/timeline", "test-key"), /credentials/);
});

test("publishes the same validated temperature history in HTML and public JSON", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-weather-build-"));
  try {
    const { html, timeline } = await buildSite({ data: fixture, incidents, outDirectory });
    const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));
    const bootstrap = /<script id="initial-timeline" type="application\/json">([\s\S]*?)<\/script>/.exec(html);

    assert.deepEqual(published.weather, fixture.weather);
    assert.deepEqual(JSON.parse(bootstrap[1]).weather, published.weather);
    assert.deepEqual(timeline.current, { count: incidents.count, observedAt: incidents.observedAt });
    assert.match(await readFile(join(outDirectory, "weather.js"), "utf8"), /normalizeWeather/);
    assert.match(html, /https:\/\/open-meteo.com\//);
    assert.match(html, /https:\/\/creativecommons.org\/licenses\/by\/4.0\//);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("a weather outage preserves the incident publication and original observation time", async (context) => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-weather-failure-"));
  const warnings = [];
  context.mock.method(console, "warn", (message) => {
    warnings.push(message);
  });
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "archive-api.open-meteo.com");
    assert.equal(options.headers["X-Api-Key"], undefined);
    return new Response("Unavailable", { status: 503 });
  });
  try {
    const { timeline } = await buildSite({
      data: fixture,
      incidents,
      outDirectory,
      fetchWeatherHistory: true,
      requireCurrent: true,
      now: new Date("2026-11-20T12:00:00Z"),
    });
    const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));

    assert.equal(published.weather, null);
    assert.deepEqual(published.current, { count: incidents.count, observedAt: incidents.observedAt });
    assert.deepEqual(published.daily, fixture.daily);
    assert.deepEqual(timeline.weather, null);
    assert.equal(warnings.length, 1);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("rejects malformed supplied temperature data before generating a site", async () => {
  await assert.rejects(buildSite({
    data: fixture,
    weather: { ...fixture.weather, daily: [{ date: "2026-11-07", meanC: "0" }] },
  }));
});

test("rejects supplied current-day or future temperature means even when they are numeric", async () => {
  for (const date of ["2026-11-12", "2026-11-13"]) {
    await assert.rejects(buildSite({
      data: fixture,
      weather: { ...fixture.weather, daily: [{ date, meanC: 12.3 }] },
      now: new Date("2026-11-11T22:30:00Z"),
    }), /completed Sofia days/);
  }
});

test("keeps timelines with no weather compatible and builds the unavailable state", async () => {
  const legacyTimeline = structuredClone(fixture);
  delete legacyTimeline.weather;
  assert.equal(normalizeTimeline(legacyTimeline).weather, null);

  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-unavailable-build-"));
  try {
    const { timeline, values } = await buildSite({ outDirectory });
    assert.equal(timeline.weather, null);
    assert.equal(timeline.current, null);
    assert.equal(values.count, "?");
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("publishes stable incident pages with escaped metadata, prefixed canonical URLs and both PNG formats", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-incident-pages-"));
  const input = structuredClone(incidents);
  input.incidents[0].id = '../Изток/"</script>';
  input.incidents[0].name = 'Част от Изток "<img src=x onerror=alert(1)>"';
  input.incidents[0].addresses = 'ул. "Тинтява" №5 </script>';
  const path = getIncidentPath(input.incidents[0].id);
  try {
    await buildSite({ data: fixture, incidents: input, outDirectory, siteUrl: "https://example.com/preview/" });
    const html = await readFile(join(outDirectory, path, "index.html"), "utf8");
    const canonical = "https://example.com/preview/" + path;
    const bootstrap = /<script id="initial-incidents" type="application\/json">([\s\S]*?)<\/script>/.exec(html);

    assert.match(path, /^incident\/[A-Za-z0-9_-]+\/$/);
    assert.ok(html.includes('<link rel="canonical" href="' + canonical + '">'));
    assert.ok(html.includes('<meta property="og:url" content="' + canonical + '">'));
    assert.ok(html.includes('<meta property="og:image" content="' + canonical + 'share.png?v='));
    assert.match(html, /<base href="\.\.\/\.\.\/">/);
    assert.match(html, /class="st-incident-position-value">№ 1<span> от 3<\/span>/);
    assert.match(html, /2026-11-11T15:00:00\.000Z/);
    assert.ok(html.includes('ул. &quot;Тинтява&quot; №5 &lt;/script&gt;'));
    assert.equal(html.includes("<img src=x"), false);
    assert.equal(html.includes("{{"), false);
    assert.equal(JSON.parse(bootstrap[1]).incidents[0].id, input.incidents[0].id);
    assert.match(html, /id="incident-page-type">Авария<\/p>/);
    assert.match(html, /id="incident-page-addresses">ул\. &quot;Тинтява&quot; №5 &lt;\/script&gt;<\/p>/);
    assert.match(html, /class="st-incident-due-date">15 ноември 2026 г\.<\/p>/);
    assert.match(html, /<h2>Как се промени срокът<\/h2>/);
    assert.match(html, /При първата ни проверка/);
    assert.match(html, /При последната проверка/);
    assert.match(html, /class="st-incident-more">\s*<summary>Още подробности<\/summary>/);
    assert.ok(html.indexOf('class="st-incident-deadline-card"') < html.indexOf('class="st-incident-position"'));
    assert.equal(html.includes('id="incident-share"'), false);
    assert.equal(html.includes('class="st-incident-progress-chart"'), false);
    assert.equal(html.includes('class="st-incident-progress-table"'), false);
    assert.ok((await readFile(join(outDirectory, "sitemap.xml"), "utf8")).includes(canonical));
    for (const [name, height] of [["share.png", 630], ["share-square.png", 1200]]) {
      const png = await readFile(join(outDirectory, path, name));
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), height);
    }
    const fallback = await readFile(join(outDirectory, "404.html"), "utf8");
    assert.match(fallback, /<base href="\/preview\/">/);
    assert.match(fallback, /name="robots" content="noindex,follow"/);
    assert.match(fallback, /data-incident-id=""/);
    assert.equal(JSON.parse(/<script id="initial-incidents" type="application\/json">([\s\S]*?)<\/script>/.exec(fallback)[1]).observedAt, input.observedAt);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("keeps an incident-route fallback in a publication with a verified empty listing", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-incident-empty-"));
  try {
    await buildSite({ data: fixture, incidents: { ...incidents, count: 0, incidents: [] }, outDirectory });
    const fallback = await readFile(join(outDirectory, "404.html"), "utf8");
    const bootstrap = /<script id="initial-incidents" type="application\/json">([\s\S]*?)<\/script>/.exec(fallback);
    assert.equal(JSON.parse(bootstrap[1]).count, 0);
    assert.match(fallback, /id="incident-page"/);
    assert.match(fallback, /id="incident-page-notice"/);
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});

test("reconciles generated incident pages and fallback when rebuilding the same output directory", async () => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-incident-rebuild-"));
  const removedPath = getIncidentPath(incidents.incidents[0].id);
  const retainedPath = getIncidentPath(incidents.incidents[2].id);
  const nextListing = {
    ...incidents,
    count: 2,
    observedAt: "2026-11-11T15:30:00.000Z",
    incidents: incidents.incidents.slice(1),
  };
  try {
    await buildSite({ data: fixture, incidents, outDirectory });
    await writeFile(join(outDirectory, "keep.txt"), "Keep unrelated output.");
    assert.ok(await stat(join(outDirectory, removedPath, "share-square.png")));

    await buildSite({ data: fixture, incidents: nextListing, outDirectory });
    for (const filename of ["index.html", "share.png", "share-square.png"]) {
      await assert.rejects(readFile(join(outDirectory, removedPath, filename)), { code: "ENOENT" });
    }
    assert.match(await readFile(join(outDirectory, retainedPath, "index.html"), "utf8"), /class="st-incident-position-value">№ 1<span> от 2<\/span>/);
    const fallback = await readFile(join(outDirectory, "404.html"), "utf8");
    const bootstrap = /<script id="initial-incidents" type="application\/json">([\s\S]*?)<\/script>/.exec(fallback);
    assert.equal(JSON.parse(bootstrap[1]).count, 2);
    assert.equal(JSON.parse(bootstrap[1]).observedAt, nextListing.observedAt);

    await buildSite({ data: fixture, incidents: null, outDirectory });
    await assert.rejects(stat(join(outDirectory, "incident")), { code: "ENOENT" });
    await assert.rejects(readFile(join(outDirectory, "404.html")), { code: "ENOENT" });
    assert.equal(await readFile(join(outDirectory, "keep.txt"), "utf8"), "Keep unrelated output.");
    assert.ok(await stat(join(outDirectory, "assets", "SofiaSans.ttf")));
  } finally {
    await rm(outDirectory, { recursive: true, force: true });
  }
});
