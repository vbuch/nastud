import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchMunicipalIncidents } from "../municipal-incidents.mjs";
import { getMunicipalView, normalizeMunicipalReports } from "../src/municipal.js";

const timeline = "https://api.example.test/v1/sources/toplo-bg/timeline?days=366";
const incidentId = "съобщение/1";
const outageId = "община №1";
const date = "2026-07-14";
const observedAt = date + "T18:00:00Z";
const listing = {
  observedAt,
  incidents: [{ id: incidentId, type: "repair", reportedStart: "2026-07-12T14:30:00Z" }],
};
const match = {
  locality: "bg.sofia", status: "matched", toploIncidentId: incidentId,
  startAt: "2026-07-12T11:30:00Z", toploObservedAt: observedAt, municipalObservedAt: observedAt,
  candidates: [{ outageId, outageReportId: "outage-v1", matchedAddresses: ["улица 1"] }],
};

function report(dataset, id, itemKey, payload, reportDate = date) {
  return {
    id, itemKey, payload, reportDate, dataset, source: "sofia-heating-dashboard",
    observedAt, sourceUrl: "https://toplo.sofia.bg/data/" + dataset + ".json",
  };
}

function archive({ decision = match, outage = {} } = {}) {
  const calls = [];
  async function fetchJson(url) {
    calls.push(url);
    if (url.pathname === "/v1/heating-links") {
      assert.equal(url.searchParams.get("incidentId"), incidentId);
      return { link: decision };
    }
    assert.equal(url.pathname, "/v1/heating-reports");
    const params = url.searchParams;
    assert.equal(params.get("source"), "sofia-heating-dashboard");
    let rows;
    if (params.get("dataset") === "outages") {
      assert.equal(params.get("id"), "outage-v1");
      rows = [report("outages", "outage-v1", "row:" + outageId, {
        id: outageId, asOf: date + "T16:30:00+03:00", start: match.startAt, forecast: "2026-07-20",
        stage: "Изкопни дейности", ...outage,
      })];
    } else {
      assert.equal(params.get("dataset"), "teams");
      const rosterDate = params.get("reportDate") ?? date;
      if (rosterDate === "2026-07-12") {
        rows = [];
      } else {
        const crew = report("teams", "crew-v2", "row:1", {
          outageId, asOf: rosterDate, n: 1, work: "Смяна на тръба",
        }, rosterDate);
        const old = report("teams", "crew-v1", "row:1", {
          outageId, asOf: rosterDate, n: 1, work: "Проверка",
        }, rosterDate);
        const unrelated = report("teams", "unrelated", "row:2", {
          outageId: "друг адрес", asOf: rosterDate, n: 2, work: "Друг екип",
        }, rosterDate);
        const summary = report("teams", "summary", "summary", {
          metadata: { date: rosterDate }, sourceReadAt: observedAt, memberIds: ["crew-v2", "unrelated"],
        }, rosterDate);
        rows = [summary, crew, old, unrelated];
      }
    }
    return { reports: rows, nextCursor: null };
  }
  return { calls, fetchJson };
}

test("publishes the matched immutable outage and only assignments on complete daily crew rosters", async () => {
  const { calls, fetchJson } = archive();
  const reports = await fetchMunicipalIncidents(timeline, listing, fetchJson);
  assert.deepEqual(reports, [{
    incidentId, outageId, reportDate: date, asOf: date + "T16:30:00+03:00",
    forecast: "2026-07-20", stage: "Изкопни дейности",
    crews: [{ date, work: "Смяна на тръба" }, { date: "2026-07-13", work: "Смяна на тръба" }],
  }]);
  assert.equal(calls.length, 5);
  const facts = getMunicipalView({ municipalReports: reports }, incidentId);
  assert.match(facts[0][1], /16:30/);
  assert.doesNotMatch(facts[2][1], /\d{2}:\d{2}/);
});

test("skips missing, review and unmatched links, and links about another occurrence", async () => {
  for (const decision of [null, { ...match, status: "review" }, { ...match, status: "unmatched", candidates: [] },
    { ...match, startAt: "2026-07-12T14:30:00Z" }, { ...match, toploObservedAt: "2026-07-15T10:00:00Z" }]) {
    const { calls, fetchJson } = archive({ decision });
    assert.deepEqual(await fetchMunicipalIncidents(timeline, listing, fetchJson), []);
    assert.equal(calls.length, 1);
  }
});

test("checks an older address match against the whole current worksite, including its entrance", async () => {
  const decision = {
    ...match,
    toploObservedAt: "2026-07-14T17:00:00Z",
    candidates: [{ ...match.candidates[0], matchedAddresses: ["ул. примерна 5"] }],
  };
  const outage = { location: "ул. Примерна № 5, вх. Б" };
  for (const [addresses, count] of [
    ["ул. „Примерна“ №5, вх. Б", 1],
    ["ул. Друг адрес № 7; ул. Примерна № 5, вх. Б", 1],
    ["ул. Примерна № 50, вх. Б", 0],
    ["ул. Примерна № 5, вх. А", 0],
    ["ул. Примерна № 5", 0],
    ["ул. Друг адрес № 5, вх. Б", 0],
  ]) {
    const { fetchJson } = archive({ decision, outage });
    const updated = { ...listing, incidents: [{ ...listing.incidents[0], name: "Част от Изток", addresses }] };
    const reports = await fetchMunicipalIncidents(timeline, updated, fetchJson);
    assert.equal(reports.length, count, addresses);
  }
});

test("rejects mismatched evidence and preserves unknown forecasts", async () => {
  const wrongOutage = archive({ outage: { id: "another" } });
  await assert.rejects(fetchMunicipalIncidents(timeline, listing, wrongOutage.fetchJson), /cited version/);
  const wrongIncident = archive({ decision: { ...match, toploIncidentId: "another" } });
  await assert.rejects(fetchMunicipalIncidents(timeline, listing, wrongIncident.fetchJson), /matching decision/);
  const changedType = archive({ outage: { kind: "outage" } });
  assert.deepEqual(await fetchMunicipalIncidents(timeline, listing, changedType.fetchJson), []);
  const emptyForecast = archive({ outage: { forecast: null } });
  const reports = await fetchMunicipalIncidents(timeline, listing, emptyForecast.fetchJson);
  assert.equal(reports[0].forecast, null);
  assert.throws(() => normalizeMunicipalReports(reports, { incidents: [{ id: "another" }] }), /matched municipal/);
});
