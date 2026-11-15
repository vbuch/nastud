import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeTimeline } from "../data.mjs";
import { normalizeTimeline as normalizeClientTimeline, formatListingChanges, formatListingChangesDetails } from "../src/app.js";
import { normalizeIncidentChanges, getObservedListingChanges } from "../src/incident-changes.js";
import { buildSite, fetchIncidentChanges } from "../build.mjs";

async function fixture(name) {
  return JSON.parse(await readFile(new URL("./fixtures/" + name + ".json", import.meta.url), "utf8"));
}

const source = await fixture("timeline");
const incidents = await fixture("incidents");
const changes = await fixture("incident-changes");
const timeline = normalizeTimeline({ ...source, current: incidents });
const published = { ...timeline, incidentChanges: changes, listingChanges: changes.totals };

test("uses provider transitions including temporary records above endpoint counts", () => {
  assert.deepEqual(normalizeIncidentChanges(changes).totals, { added: 4, removed: 3 });
  assert.deepEqual(getObservedListingChanges(changes, timeline.current, timeline.comparison), changes.totals);
  assert.deepEqual(normalizeClientTimeline(published).listingChanges, changes.totals);
  assert.equal(formatListingChanges(changes.totals), "4 добавени · 3 премахнати");
  const details = formatListingChangesDetails(published, new Date("2026-11-15T12:00:00Z"));
  for (const text of [/5 запазени проверки/, /повторни появи/, /21:35 на 10 ноември/, /17:00 на 11 ноември/, /Пауза между проверки/, /неизвестна/]) {
    assert.match(details, text);
  }
});

test("requires matching endpoint timestamps even when counts match", () => {
  assert.equal(getObservedListingChanges(changes, { ...timeline.current, observedAt: "2026-11-11T14:30:00Z" }, timeline.comparison), null);
  assert.equal(getObservedListingChanges(changes, timeline.current, null), null);
  assert.equal(getObservedListingChanges(changes, timeline.current, { ...timeline.comparison, count: 99 }), null);
  assert.equal(getObservedListingChanges(changes, timeline.current, { ...timeline.comparison, observedAt: "2026-11-10T19:30:00Z" }), null);
  assert.throws(() => normalizeClientTimeline({ ...published, listingChanges: { added: 2, removed: 1 } }), /must match/);
  const mismatch = { ...published, current: { ...timeline.current, observedAt: "2026-11-11T14:30:00Z" }, listingChanges: null };
  assert.equal(normalizeClientTimeline(mismatch).listingChanges, null);
  assert.match(formatListingChangesDetails(mismatch), /не съвпада/);
});

test("preserves unavailable reasons instead of calculating endpoint fallback totals", () => {
  for (const reason of ["missing_baseline", "missing_end", "missing_incident_details", "capture_limit_exceeded", "missing_history"]) {
    const unavailable = structuredClone(changes);
    unavailable.totals = null;
    unavailable.coverage.status = "unavailable";
    unavailable.coverage.reasons = [reason];
    if (reason === "missing_baseline" || reason === "missing_end") {
      unavailable[reason === "missing_baseline" ? "baseline" : "end"] = null;
      unavailable.netChange = null;
    }
    const data = { ...published, listingChanges: null, incidentChanges: unavailable };
    assert.equal(normalizeClientTimeline(data).incidentChanges.totals, null);
    assert.equal(getObservedListingChanges(unavailable, timeline.current, timeline.comparison), null);
    assert.match(formatListingChanges(null, unavailable), /Няма данни/);
    assert.ok(formatListingChangesDetails(data).length > 0);
  }
  const stale = structuredClone(changes);
  stale.coverage.latestObservedAt = changes.end.observedAt;
  stale.coverage.stale = true;
  assert.match(formatListingChangesDetails({ ...published, incidentChanges: stale }), /60 минути/);
});

test("verified empty endpoints support zero and temporary transitions", () => {
  const empty = structuredClone(changes);
  empty.baseline.count = 0;
  empty.end.count = 0;
  empty.netChange = 0;
  empty.totals = { added: 0, removed: 0 };
  assert.deepEqual(normalizeIncidentChanges(empty).totals, { added: 0, removed: 0 });
  empty.totals = { added: 3, removed: 3 };
  assert.deepEqual(normalizeIncidentChanges(empty).totals, { added: 3, removed: 3 });
  assert.equal(formatListingChanges({ added: 0, removed: 0 }), "0 добавени · 0 премахнати");
});

test("rejects malformed provider totals, dates and coverage in build and browser", () => {
  const mutations = [
    (v) => {
      v.sourceType = "other";
    },
    (v) => {
      v.locality = "bg.plovdiv";
    },
    (v) => {
      v.date = "2026-02-30";
    },
    (v) => {
      v.baselineDate = "2026-11-09";
    },
    (v) => {
      v.end.observedAt = "2026-11-11T15:00:00";
    },
    (v) => {
      v.totals.added = -1;
    },
    (v) => {
      v.totals.added = 1.5;
    },
    (v) => {
      v.netChange = 0;
    },
    (v) => {
      v.totals.removed = 0;
    },
    (v) => {
      v.coverage.detailedCaptureCount = 4;
    },
    (v) => {
      v.coverage.gaps[0].minutes = 564;
    },
    (v) => {
      v.coverage.gaps[0].toObservedAt = "invalid";
    },
    (v) => {
      v.coverage.continuity = "complete";
    },
    (v) => {
      v.coverage.reasons = ["unknown_reason"];
    },
    (v) => {
      v.coverage.status = "unavailable";
    },
    (v) => {
      v.coverage.stale = true;
    },
  ];
  for (const mutate of mutations) {
    const invalid = structuredClone(changes);
    mutate(invalid);
    assert.throws(() => normalizeIncidentChanges(invalid), /Invalid/);
    assert.throws(() => normalizeClientTimeline({ ...published, incidentChanges: invalid }), /Invalid/);
  }
});

test("keeps older publications readable with endpoint bounds", () => {
  assert.equal(normalizeClientTimeline(timeline).listingChanges, null);
  assert.deepEqual(normalizeClientTimeline({ ...timeline, listingChanges: { added: 2, removed: 1 } }).listingChanges, { added: 2, removed: 1 });
  assert.throws(() => normalizeClientTimeline({ ...timeline, listingChanges: { added: 4, removed: 3 } }), /Invalid listing changes/);
});

test("requests one authenticated changes interval for the source observation date", async (context) => {
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, "https://api.example.com/v1/sources/toplo-bg/incident-changes?date=2026-11-11");
    assert.equal(options.headers["X-Api-Key"], "test-key");
    assert.equal(options.redirect, "error");
    return Response.json(changes);
  });
  assert.deepEqual(await fetchIncidentChanges("https://api.example.com/v1/sources/toplo-bg/timeline?days=366", "test-key", incidents), changes);
});

test("selects Sofia dates across midnight and daylight saving and rejects wrong returned dates", async (context) => {
  const winter = { ...changes, date: "2026-10-26", baselineDate: "2026-10-25",
    baseline: { count: 2, observedAt: "2026-10-25T20:00:00Z" },
    end: { count: 3, observedAt: "2026-10-25T22:15:00Z" },
    coverage: { ...changes.coverage, gaps: [] } };
  context.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(new URL(url).searchParams.get("date"), "2026-10-26");
    return Response.json(winter);
  });
  assert.equal((await fetchIncidentChanges("https://api.example.com/v1/sources/toplo-bg/timeline", "test-key", winter.end)).date, "2026-10-26");
  context.mock.method(globalThis, "fetch", async () => {
    return Response.json(changes);
  });
  await assert.rejects(fetchIncidentChanges("https://api.example.com/v1/sources/toplo-bg/timeline", "test-key", winter.end), /requested Sofia date/);
});

test("rejects unavailable HTTP responses, malformed JSON and oversized bodies", async (context) => {
  for (const response of [Response.json({}, { status: 404 }), Response.json({}, { status: 503 }), Response.json({}), new Response("bad json"), new Response(" ".repeat(1_000_001))]) {
    context.mock.method(globalThis, "fetch", async () => {
      return response;
    });
    await assert.rejects(fetchIncidentChanges("https://api.example.com/v1/sources/toplo-bg/timeline", "test-key", incidents));
  }
});

test("publishes provider coverage and totals in HTML and public JSON including unavailable state", async (context) => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-observed-changes-"));
  context.after(async () => {
    await rm(outDirectory, { recursive: true, force: true });
  });
  const result = await buildSite({ data: source, incidents, incidentChanges: changes, outDirectory });
  const data = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));
  assert.deepEqual(data.listingChanges, { added: 4, removed: 3 });
  assert.deepEqual(data.incidentChanges, changes);
  assert.match(result.html, /4 добавени · 3 премахнати/);
  assert.match(result.html, /5 запазени проверки/);
  const unavailable = structuredClone(changes);
  unavailable.totals = null;
  unavailable.coverage.status = "unavailable";
  unavailable.coverage.reasons = ["missing_history"];
  const missing = await buildSite({ data: source, incidents, incidentChanges: unavailable, outDirectory });
  assert.equal(missing.timeline.listingChanges, null);
  assert.match(missing.html, /Няма данни за добавени и премахнати/);
  assert.doesNotMatch(missing.html, /id="listing-changes" hidden/);
});
