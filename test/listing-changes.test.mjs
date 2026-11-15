import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getListingChanges, normalizeTimeline } from "../data.mjs";
import { normalizeTimeline as normalizeClientTimeline, formatListingChanges, formatListingChangesDetails } from "../src/app.js";
import { normalizeIncidentDailyHistory } from "../src/incident-daily.js";
import { buildSite } from "../build.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/timeline.json", import.meta.url), "utf8"));
const history = normalizeIncidentDailyHistory(JSON.parse(await readFile(new URL("./fixtures/incident-daily.json", import.meta.url), "utf8")));
const current = history.daily.at(-1).snapshot;
const timeline = normalizeTimeline({ ...fixture, current });

test("counts stable ID additions and removals despite changed listing IDs and fields", () => {
  assert.deepEqual(getListingChanges(history, current, timeline.comparison), { added: 2, removed: 1 });
  assert.equal(timeline.comparison.change, 1);
  const unchanged = { ...current, incidents: history.daily.at(-2).snapshot.incidents, count: 2 };
  assert.deepEqual(getListingChanges(history, unchanged, timeline.comparison), { added: 0, removed: 0 });
});

test("preserves unknown history, count mismatches and timestamp mismatches", () => {
  assert.equal(getListingChanges(null, current, timeline.comparison), null);
  assert.equal(getListingChanges(history, null, timeline.comparison), null);
  assert.equal(getListingChanges(history, current, null), null);
  const missing = structuredClone(history);
  missing.daily.at(-2).snapshot = null;
  assert.equal(getListingChanges(missing, current, timeline.comparison), null);
  assert.equal(getListingChanges(history, current, { ...timeline.comparison, count: 99 }), null);
  assert.equal(getListingChanges(history, current, { ...timeline.comparison, observedAt: "2026-11-10T19:36:00Z" }), null);
});

test("verified empty listings support real zeroes and removals", () => {
  const empty = { ...current, count: 0, incidents: [] };
  assert.deepEqual(getListingChanges(history, empty, timeline.comparison), { added: 0, removed: 2 });
  const emptyBaseline = structuredClone(history);
  emptyBaseline.daily.at(-2).snapshot = { ...emptyBaseline.daily.at(-2).snapshot, count: 0, incidents: [] };
  assert.deepEqual(getListingChanges(emptyBaseline, current, { ...timeline.comparison, count: 0 }), { added: 3, removed: 0 });
});

test("browser validates breakdown consistency and preserves optional older publications", () => {
  const data = { ...timeline, listingChanges: { added: 2, removed: 1 } };
  assert.deepEqual(normalizeClientTimeline(data).listingChanges, data.listingChanges);
  assert.equal(normalizeClientTimeline(timeline).listingChanges, null);
  for (const listingChanges of [{ added: -1, removed: 0 }, { added: 1.5, removed: 0.5 }, { added: 4, removed: 3 }, { added: 0, removed: 0 }]) {
    assert.throws(() => normalizeClientTimeline({ ...data, listingChanges }), /Invalid listing changes/);
  }
  assert.throws(() => normalizeClientTimeline({ ...data, comparison: null }), /Invalid listing changes/);
  assert.throws(() => normalizeClientTimeline({ ...data, comparison: { ...data.comparison, date: "2026-11-09" } }), /Invalid listing changes/);
  assert.equal(formatListingChanges({ added: 0, removed: 0 }), "0 добавени · 0 премахнати");
  const details = formatListingChangesDetails(data, new Date("2026-11-15T12:00:00Z"));
  assert.match(details, /21:35 на 10 ноември/);
  assert.match(details, /17:00 на 11 ноември/);
  assert.match(details, /между тези две проверки/);
});

test("Sofia dates select the previous calendar day across midnight and daylight saving", () => {
  const baseline = { ...current, observedAt: "2026-10-25T20:00:00Z" };
  const next = { ...current, observedAt: "2026-10-25T22:15:00Z" };
  const daily = { daily: [{ date: "2026-10-25", snapshot: baseline }] };
  assert.deepEqual(getListingChanges(daily, next, { count: baseline.count, observedAt: baseline.observedAt }), { added: 0, removed: 0 });
});

test("build publishes the same breakdown and original timestamps in HTML and JSON", async (context) => {
  const outDirectory = await mkdtemp(join(tmpdir(), "nastud-listing-changes-"));
  context.after(async () => {
    await rm(outDirectory, { recursive: true, force: true });
  });
  const result = await buildSite({ data: fixture, incidents: current, incidentDaily: history, outDirectory });
  const published = JSON.parse(await readFile(join(outDirectory, "timeline.json"), "utf8"));
  assert.deepEqual(published.listingChanges, { added: 2, removed: 1 });
  assert.match(result.html, /2 добавени · 1 премахнати/);
  assert.match(result.html, /21:35 на 10 ноември/);
  assert.doesNotMatch(result.html, /id="listing-changes" hidden/);
});
