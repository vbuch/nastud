import assert from "node:assert/strict";
import test from "node:test";
import { getStationPlot } from "../src/station-chart.js";
import { CRISIS_PUBLICATION } from "../src/crisis-publication.js";

const publication = Date.parse(CRISIS_PUBLICATION.date);
function day(offset) {
  return new Date(publication + offset * 86_400_000).toISOString().slice(0, 10);
}

test("the municipal chart dates are independent of the listing history and its marker is never a count", () => {
  const rows = [
    { date: day(1), without: null, pressure: 517, outages: null, planned: 0 },
    { date: day(2), without: null, pressure: null, outages: null, planned: null },
    { date: day(3), without: 649, pressure: null, outages: 107, planned: 25 },
  ];
  const chart = getStationPlot({ reportDate: day(3), daily: rows });
  assert.equal(chart.start, publication);
  assert.equal(chart.end, Date.parse(day(3)));
  assert.equal(chart.markPublication, true);
  assert.deepEqual(chart.rows, [rows[0], rows[2]]);
  assert.equal(chart.axis.low, 0);
  assert.ok(chart.axis.high >= 649);
});

test("the bulletin marker uses its actual day within the 30-calendar-day publication window", () => {
  const daily = [{ date: day(28), without: 7 }];
  const boundary = getStationPlot({ reportDate: day(29), daily });
  assert.equal(boundary.start, publication);
  assert.equal(boundary.markPublication, true);
  const later = getStationPlot({ reportDate: day(30), daily });
  assert.equal(later.start, Date.parse(day(28)));
  assert.equal(later.end, later.start);
  assert.equal(later.markPublication, false);
  const before = getStationPlot({ reportDate: day(-1), daily: [{ date: day(-2), pressure: 0 }] });
  assert.equal(before.markPublication, false);
  assert.equal(before.end, Date.parse(day(-2)));
  assert.equal(before.rows.length, 1);
});

test("a station update can move the bulletin marker outside the chart window", () => {
  const chart = getStationPlot({
    reportDate: day(29),
    observedAt: day(30) + "T12:00:00Z",
    daily: [{ date: day(29), without: 7 }, { date: day(30), without: 5 }],
  });
  assert.equal(chart.start, Date.parse(day(29)));
  assert.equal(chart.end, Date.parse(day(30)));
  assert.equal(chart.markPublication, false);
});

test("a report can publish the marker after its last station measurement", () => {
  const chart = getStationPlot({ reportDate: day(1), daily: [{ date: day(-1), outages: 3 }] });
  assert.equal(chart.end, publication);
  assert.equal(chart.rows.at(-1).date, day(-1));
  assert.equal(getStationPlot(null), null);
  assert.equal(getStationPlot({ reportDate: day(1), daily: [{ date: day(1), without: null }] }), null);
});
