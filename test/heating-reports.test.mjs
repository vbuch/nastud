import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchLatestMunicipalCapture, fetchRestorations, fetchStationHistory,
  normalizeRestorations, normalizeStationHistory,
} from "../heating-reports.mjs";

const origin = "https://api.example.test/v1/sources/toplo-bg/timeline";
const dashboard = "https://toplo.sofia.bg/data/bulletin.json";
const observedAt = "2026-12-11T19:23:00Z";
const publicationDate = "2026-12-11";

function station(id, date, data = {}) {
  return {
    id, source: "sofia-heating-dashboard", dataset: "station-series",
    itemKey: "status:" + date, reportDate: date, sourceUrl: dashboard, observedAt,
    payload: { kind: "status", date, ...data },
  };
}

function stationCapture(ids) {
  return {
    ...station("capture", publicationDate), itemKey: "summary",
    payload: { metadata: { asOf: publicationDate }, memberIds: ids },
  };
}

function response(reports, nextCursor = null) {
  return { reports, nextCursor };
}

test("the municipal publication uses its exact earlier rows, sorted by report day", async () => {
  const first = station("first", "2026-12-07", { without: 0 });
  const current = station("new", publicationDate, { without: 649, pressure: 517 });
  const replaced = station("replaced", publicationDate, { without: 1000 });
  const manifest = stationCapture([current.id, first.id]);
  const requests = [];
  const result = await fetchStationHistory(origin, async (url) => {
    assert.equal(url.origin, "https://api.example.test");
    assert.equal(url.pathname, "/v1/heating-reports");
    assert.equal(url.searchParams.get("source"), manifest.source);
    assert.equal(url.searchParams.get("dataset"), manifest.dataset);
    requests.push(url);
    if (url.searchParams.has("cursor")) {
      return response([current]);
    }
    if (url.searchParams.has("id")) {
      assert.equal(url.searchParams.get("id"), first.id);
      assert.equal(url.searchParams.has("reportDate"), false);
      return response([first]);
    }
    return response([manifest, replaced], "next");
  });
  assert.equal(requests.length, 3);
  assert.equal(result.observedAt, observedAt);
  assert.equal(result.reportDate, publicationDate);
  assert.deepEqual(result.daily.map((row) => [row.date, row.without, row.pressure]), [
    ["2026-12-07", 0, null], [publicationDate, 649, 517],
  ]);
});

test("an empty archive supplies no station publication, and missing members reject it", async () => {
  assert.equal(await fetchStationHistory(origin, async () => response([])), null);
  await assert.rejects(fetchStationHistory(origin, async (url) => {
    if (url.searchParams.has("id")) {
      return response([]);
    }
    return response([stationCapture(["missing"])]);
  }), /Missing heating capture member/);
});

test("capture queries stay on the requested date and fail on pagination loops", async () => {
  const calls = [];
  await assert.rejects(fetchLatestMunicipalCapture(origin, async (url) => {
    calls.push(url.searchParams.get("reportDate"));
    return response([], "same-cursor");
  }, "teams", publicationDate), /Repeated heating report cursor/);
  assert.deepEqual(calls, [publicationDate, publicationDate]);
});

test("a capture outside the request budget is unavailable as a whole", async () => {
  let calls = 0;
  const ids = Array.from({ length: 25 }, (_, index) => "id-" + index);
  await assert.rejects(fetchLatestMunicipalCapture(origin, async () => {
    calls += 1;
    return response([stationCapture(ids)]);
  }, "station-series"), /request limit/);
  assert.equal(calls, 1);
});

test("latest municipal membership uses source read time even across pages", async () => {
  const slow = stationCapture([]);
  slow.payload.sourceReadAt = "2026-12-11T19:00:00Z";
  const current = {
    ...stationCapture([]), id: "corrected", observedAt: "2026-12-11T19:22:00Z",
  };
  current.payload.sourceReadAt = "2026-12-11T19:10:00Z";
  const result = await fetchLatestMunicipalCapture(origin, async (url) => {
    if (url.searchParams.has("cursor")) {
      return response([current]);
    }
    return response([slow], "next");
  }, "station-series");
  assert.equal(result.summary.id, current.id);
  slow.payload.sourceReadAt = "2026-12-11T20:55:00Z";
  await assert.rejects(fetchStationHistory(origin, async () => response([slow])), /read time/);
});

test("a station update can follow the bulletin date without changing its metadata", async () => {
  const outside = station("outside", "2026-11-16", { without: 456 });
  const earlier = station("earlier", publicationDate, { without: 649 });
  const current = station("current", "2026-12-16", { without: 760, outages: 371, planned: 21, pressure: 368 });
  const capture = stationCapture([outside.id, earlier.id, current.id]);
  capture.observedAt = "2026-12-16T14:00:23Z";
  capture.payload.sourceReadAt = "2026-12-16T14:00:21Z";
  current.observedAt = capture.observedAt;
  const history = await fetchStationHistory(origin, async () => {
    return response([current, capture, earlier, outside]);
  });
  assert.equal(history.reportDate, publicationDate);
  assert.equal(history.observedAt, capture.observedAt);
  assert.equal(history.sourceReadAt, capture.payload.sourceReadAt);
  assert.deepEqual(history.daily.map((row) => [row.date, row.without]), [
    [publicationDate, 649], ["2026-12-16", 760],
  ]);
  assert.deepEqual(normalizeStationHistory(history), history);
});

test("station updates are bounded by the Sofia source read day or archive day when read time is missing", () => {
  const value = {
    reportDate: publicationDate, sourceUrl: dashboard, observedAt: "2026-12-15T22:00:01Z",
    daily: [{ date: "2026-12-16", without: 760 }],
  };
  const justBeforeMidnight = "2026-12-15T21:59:59Z";
  assert.equal(normalizeStationHistory(value).daily[0].date, "2026-12-16");
  assert.throws(() => normalizeStationHistory({ ...value, sourceReadAt: justBeforeMidnight }), /date follows the source check/);
  assert.throws(() => normalizeStationHistory({ ...value, observedAt: justBeforeMidnight }), /date follows the source check/);
});

test("a season-long manifest queries only the latest 30 station days and checks membership", async () => {
  const ids = Array.from({ length: 70 }, (_, index) => "old-" + index);
  const boundary = station("boundary", "2026-11-17", { without: 5 });
  const current = station("current", "2026-12-16", { without: 760 });
  const removed = station("removed", "2026-12-17", { without: 200 });
  const repair = {
    ...station("repair", "2026-12-17"), itemKey: "repaired:2026-12-17",
    payload: { kind: "repaired", date: "2026-12-17", addresses: ["ж.к. Дружба-2, бл. 290"] },
  };
  const manifest = stationCapture([...ids, boundary.id, repair.id, current.id]);
  manifest.observedAt = "2026-12-17T09:00:00Z";
  current.observedAt = "2026-12-16T14:00:23Z";
  repair.observedAt = manifest.observedAt;
  removed.observedAt = manifest.observedAt;
  const requestedDates = [];
  const result = await fetchStationHistory(origin, async (url) => {
    assert.equal(url.searchParams.has("id"), false);
    const date = url.searchParams.get("reportDate");
    if (date) {
      requestedDates.push(date);
      if (date === boundary.reportDate) {
        return response([boundary]);
      }
      return response(date === publicationDate ? [manifest] : []);
    }
    const cursor = url.searchParams.get("cursor");
    const records = cursor === null ? [removed, repair, current, manifest] : [manifest];
    return response(records, cursor === null ? "page1" : cursor + "x");
  });
  assert.deepEqual(result.daily.map((row) => row.date), [boundary.reportDate, current.reportDate]);
  assert.equal(result.repairs[0].date, repair.reportDate);
  // The initial archive pages already covered the five days after the bulletin.
  assert.equal(requestedDates.length, 25);
  assert.equal(requestedDates[0], publicationDate);
  assert.equal(requestedDates.at(-1), boundary.reportDate);
});

test("a dispatch repair can follow the last station total within the same bulletin", async () => {
  const total = station("last-total", publicationDate, { without: 649 });
  const repair = {
    ...station("next-day-repair", "2026-12-12"), itemKey: "repaired:2026-12-12",
    payload: { kind: "repaired", date: "2026-12-12", from: "2026-12-12", addresses: ["ж.к. Дружба-2, бл. 290"] },
  };
  const capture = { ...stationCapture([total.id, repair.id]), observedAt: "2026-12-12T08:00:00Z" };
  repair.observedAt = capture.observedAt;
  const history = await fetchStationHistory(origin, async () => {
    return response([repair, capture, total]);
  });
  assert.equal(history.reportDate, publicationDate);
  assert.deepEqual(history.daily.map((row) => [row.date, row.without]), [[publicationDate, 649]]);
  assert.equal(history.repairs[0].date, repair.reportDate);
  assert.deepEqual(history.repairs[0].addresses, repair.payload.addresses);
  assert.equal(history.repairs[0].stations, null);
});

test("municipal repairs preserve reported dates, intervals, addresses and nullable aggregate counts", async () => {
  function work(id, kind, date, detail) {
    return {
      ...station(id, date), itemKey: kind + ":" + date,
      payload: { kind, date, ...detail },
    };
  }
  const faults = work("fault", "repaired", "2026-12-08", {
    from: "2026-12-07", reported: "2026-12-09", addresses: ["ул. Врабча № 10"],
  });
  const planned = work("planned", "restoredPlanned", "2026-12-06", { stations: 5 });
  const older = work("earlier", "repaired", "2026-12-01", { stations: 25 });
  const current = stationCapture([planned.id, older.id, faults.id]);
  const result = await fetchStationHistory(origin, async () => response([current, faults, planned, older]));
  assert.deepEqual(result.repairs, [
    { ...faults.payload, stations: null },
    { ...planned.payload, addresses: null, reported: null, from: null },
  ]);
});

function news(id, kind, articleDate, effectiveDate) {
  const sourceUrl = "https://toplo.bg/report-" + articleDate;
  return {
    id, source: "toplo-bg-news", dataset: "slides", itemKey: sourceUrl + "|" + id,
    reportDate: effectiveDate ?? articleDate, sourceUrl, observedAt,
    payload: {
      kind, articleDate, effectiveDate, imageUrl: "https://toplo.bg/media/" + id + ".png",
      imageSha256: "a".repeat(64),
    },
  };
}

function article(id, articleDate, members) {
  const report = news(id, "article-capture", articleDate, null);
  report.payload.memberIds = members.map((member) => member.id);
  report.payload.images = members.map((member) => {
    return {
      imageUrl: member.payload.imageUrl, imageSha256: member.payload.imageSha256, memberIds: [member.id],
    };
  });
  return report;
}

test("recent Toplo articles retain separate restored-station and repair counts from current slides", async () => {
  const map = news("map", "outage-map", publicationDate, null);
  const repaired = news("repairs", "restoration-summary", "2026-12-10", "2026-12-09");
  repaired.payload.summary = { accidentsResolved: 9, stationsRestoredAfterAccidents: 63, plannedRepairsResolved: 0 };
  const replaced = news("old", "restoration-summary", publicationDate, publicationDate);
  replaced.payload.summary = { accidentsResolved: 500 };
  const capture = article("current", publicationDate, [map]);
  const previous = article("previous", "2026-12-10", [repaired]);
  const oldCapture = article("superseded", publicationDate, [replaced]);
  const requests = [];
  const result = await fetchRestorations(origin, async (url) => {
    const date = url.searchParams.get("reportDate");
    requests.push(date);
    if (date === "2026-12-10") {
      return response([previous]);
    }
    if (date) {
      return response([]);
    }
    return response([capture, oldCapture, replaced, map, previous, repaired]);
  });
  assert.deepEqual(requests, [null, "2026-12-10", "2026-12-09", "2026-12-08"]);
  assert.deepEqual(result, [{
    effectiveDate: "2026-12-09", articleDate: "2026-12-10", observedAt,
    sourceUrl: repaired.sourceUrl, imageUrl: repaired.payload.imageUrl,
    accidentsResolved: 9, stationsRestoredAfterAccidents: 63,
    plannedRepairsResolved: 0, stationsRestoredAfterPlannedRepairs: null,
  }]);
});

test("bad dates, unsafe published links, negative counts and duplicate station days are rejected", () => {
  const value = { reportDate: publicationDate, sourceUrl: dashboard, observedAt, daily: [] };
  const row = { date: publicationDate, without: 123 };
  assert.throws(() => normalizeStationHistory({ ...value, daily: [row, row] }), /history date/);
  assert.throws(() => normalizeStationHistory({ ...value, daily: [{ ...row, date: "2026-11-31" }] }), /date/);
  assert.throws(() => normalizeStationHistory({ ...value, daily: [{ ...row, without: -1 }] }), /count/);
  assert.throws(() => normalizeStationHistory({ ...value, reportDate: "2026-02-31" }), /date/);
  assert.throws(() => normalizeStationHistory({ ...value, observedAt: "2026-12-11" }), /time/);
  const slide = {
    effectiveDate: publicationDate, articleDate: publicationDate, observedAt,
    sourceUrl: "https://toplo.bg/report", imageUrl: "javascript:alert(1)",
  };
  assert.throws(() => normalizeRestorations([slide]), /publisher URL/);
});
