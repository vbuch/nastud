import assert from "node:assert/strict";
import test from "node:test";
import { renderHeatingPage } from "../heating-page.mjs";
import { CRISIS_PUBLICATION } from "../src/crisis-publication.js";

const canonicalUrl = "https://nastud.site/kriza/";
const stationCapture = {
  reportDate: "2026-12-11",
  observedAt: "2026-12-11T18:17:00Z",
  sourceUrl: "https://toplo.sofia.bg/data/bulletin.json",
};

function renderDays(daily, reportDate = stationCapture.reportDate) {
  return renderHeatingPage({
    canonicalUrl,
    stationHistory: { ...stationCapture, reportDate, daily },
    restorations: [],
  });
}

test("the crisis report identifies its sources and shares its Bulgarian title", () => {
  const html = renderDays([]);
  assert.match(html, /<h1>Кризата с парното в София<\/h1>/);
  assert.match(html, /Данни от кризисния щаб и от Топлофикация София\./);
  assert.match(html, /<title>Кризата с парното в София \| На студ<\/title>/);
  assert.match(html, /property="og:title" content="Кризата с парното в София \| На студ"/);
  assert.ok(html.includes('<link rel="canonical" href="' + canonicalUrl + '">'));
  assert.ok(html.includes('<meta property="og:url" content="' + canonicalUrl + '">'));
});

test("station history distinguishes missing totals, missing dates and zero at the chart and daily table", () => {
  const html = renderDays([
    { date: "2026-12-02", without: 600, pressure: 333 },
    { date: "2026-12-03", without: 500, pressure: 444 },
    { date: "2026-12-05", without: 400 },
    { date: "2026-12-06", without: null },
    { date: "2026-12-07", without: 0, total: 1000, pressure: null, planned: 0, outages: 0 },
  ]);
  assert.match(html, /class="station-count">0<\/p>/);
  assert.match(html, /<g class="trend-without"><path class="trend-line" d="M171\.43,[\d.]+ L257\.14,[\d.]+"\/>/);
  assert.match(html, /<g class="trend-pressure"><path class="trend-line" d="M171\.43,[\d.]+ L257\.14,[\d.]+"\/>/);
  assert.equal((html.match(/h0\.01/g) || []).length, 8);
  assert.match(html, /class="muted gap-row"><th scope="row"><time datetime="2026-12-04"/);
  assert.match(html, /class="mobile-label" aria-hidden="true">Недостатъчно налягане<\/span>444<\/td>/);
  assert.match(html, /class="mobile-label" aria-hidden="true">Планови ремонти<\/span>0<\/td>/);
  assert.match(html, /Недостатъчно налягане<\/dt><dd><span class="unknown">Няма данни/);
  assert.doesNotMatch(html, /class="station-change"/);
  assert.match(html, /datetime="2026-12-11T18:17:00Z"/);
  assert.match(html, /href="https:\/\/toplo\.sofia\.bg\/data\/bulletin\.json"/);
});

test("the crisis chart plots independently reported causes across gaps even when station totals are unknown", () => {
  const html = renderDays([
    { date: "2026-12-01", pressure: 900, outages: 25, planned: 0 },
    { date: "2026-12-02", pressure: 800, outages: null, planned: 10 },
    { date: "2026-12-03", outages: 30, planned: 0 },
    { date: "2026-12-05", pressure: 300, outages: 0 },
  ]);
  assert.doesNotMatch(html, /<g class="trend-without">/);
  assert.match(html, /<g class="trend-pressure"><path class="trend-line" d="M120\.00,[\d.]+ L240\.00,[\d.]+"\/>/);
  assert.match(html, /<g class="trend-outages"><g class="trend-points">/);
  assert.match(html, /<g class="trend-planned"><path class="trend-line" d="M120\.00,124\.00 L240\.00,[\d.]+ M240\.00,[\d.]+ L360\.00,124\.00"\/>/);
  assert.equal((html.match(/h0\.01/g) || []).length, 9);
  assert.match(html, /Аварии: 0<\/title>/);
  assert.match(html, /Недостатъчно налягане: 900<\/title>/);
  assert.match(html, /<li class="trend-planned">.+Планови ремонти<\/li>/);
});

test("the crisis bulletin launch is linked on its own date inside the reporting window", () => {
  const firstCount = { date: "2026-12-02", without: 733 };
  const html = renderDays([firstCount]);
  assert.ok(html.includes('<a href="' + CRISIS_PUBLICATION.sourceUrl + '"><time datetime="2026-11-30">'));
  assert.ok(html.includes(CRISIS_PUBLICATION.label + "</a>"));
  assert.match(html, /class="trend-publication-line" d="M0\.00,0 V124"/);
  assert.match(html, /class="trend-points"><path d="M600\.00,[\d.]+ h0\.01"/);
  assert.equal((html.match(/ h0\.01/g) || []).length, 1);
  const future = renderDays([{ date: "2026-11-29", without: 3 }], "2026-11-29");
  assert.doesNotMatch(future, /class="trend-publication-line"/);
  const expired = renderDays([firstCount], "2026-12-30");
  assert.doesNotMatch(expired, /class="trend-publication-line"/);
  const boundary = renderDays([firstCount], "2026-12-29");
  assert.match(boundary, /class="trend-publication-line"/);
});

test("the latest station comparison requires consecutive known day totals", () => {
  const first = { date: "2026-12-02", without: 10 };
  assert.match(renderDays([first, { date: "2026-12-03", without: 6 }]), /С 4 по-малко спрямо <time datetime="2026-12-02"/);
  assert.match(renderDays([first, { date: "2026-12-03", without: 12 }]), /С 2 повече спрямо/);
  assert.match(renderDays([first, { date: "2026-12-03", without: 10 }]), /Същият брой като на/);
  assert.doesNotMatch(renderDays([first, { date: "2026-12-04", without: 5 }]), /class="station-change"/);
  const unknown = renderDays([first, { date: "2026-12-03", without: null }]);
  assert.doesNotMatch(unknown, /class="station-change"/);
  assert.match(unknown, /class="station-count"><span class="unknown">Няма данни/);
});

test("the station chart includes newer readings and credits the original bulletin date", () => {
  const html = renderHeatingPage({
    canonicalUrl,
    stationHistory: {
      ...stationCapture,
      sourceReadAt: "2026-12-16T15:32:37Z",
      observedAt: "2026-12-16T15:32:40Z",
      daily: [
        { date: "2026-12-11", without: 649 },
        { date: "2026-12-16", without: 760, pressure: 368, outages: 371, planned: 21 },
      ],
    },
    restorations: [],
  });
  assert.match(html, /Данни за <time datetime="2026-12-16"/);
  assert.match(html, /class="station-count">760<\/p>/);
  assert.doesNotMatch(html, /class="station-change"/);
  assert.match(html, /последните 30 дни до <time datetime="2026-12-16"/);
  assert.match(html, /class="trend-dates".+<time datetime="2026-12-16"/);
  assert.match(html, /<tr><th scope="row"><time datetime="2026-12-16".+Общо без топлоподаване<\/span>760<\/td>/);
  assert.match(html, /Бюлетин на Столична община<\/a> от <time datetime="2026-12-11"/);
  assert.match(html, /Проверка от OboApp на <time datetime="2026-12-16T15:32:37Z"/);
});

test("the archive timestamp stays distinct from a publisher source read", () => {
  const stationHistory = { ...stationCapture, daily: [{ date: "2026-12-10", without: 5 }] };
  const archived = renderHeatingPage({ canonicalUrl, stationHistory, restorations: [] });
  assert.match(archived, /Данни за <time datetime="2026-12-10"/);
  assert.match(archived, /последните 30 дни до <time datetime="2026-12-11"/);
  assert.match(archived, /Запазено от OboApp на <time datetime="2026-12-11T18:17:00Z"/);
  const checked = renderHeatingPage({
    canonicalUrl,
    stationHistory: { ...stationHistory, sourceReadAt: "2026-12-11T17:55:00Z" },
    restorations: [],
  });
  assert.match(checked, /Проверка от OboApp на <time datetime="2026-12-11T17:55:00Z"/);
  assert.doesNotMatch(checked, /Проверка от OboApp на <time datetime="2026-12-11T18:17:00Z"/);
});

test("publisher repair summaries preserve separate measures, effective dates, publication dates and source links", () => {
  const html = renderHeatingPage({
    canonicalUrl,
    stationHistory: {
      ...stationCapture,
      daily: [],
      repairs: [{
        kind: "repaired",
        from: "2026-12-04",
        date: "2026-12-06",
        reported: "2026-12-07",
        addresses: ["Блок <Б>"],
        stations: null,
      }],
    },
    restorations: [{
      effectiveDate: "2026-12-09",
      articleDate: "2026-12-10",
      observedAt: "2026-12-11T09:00:00Z",
      sourceUrl: "https://toplo.bg/ref",
      imageUrl: "https://toplo.bg/report.jpg",
      accidentsResolved: 9,
      stationsRestoredAfterAccidents: 46,
      plannedRepairsResolved: null,
      stationsRestoredAfterPlannedRepairs: 0,
    }],
  });
  assert.match(html, /Данни за <time datetime="2026-12-09"/);
  assert.match(html, /href="https:\/\/toplo.bg\/ref">Публикация на Топлофикация София<\/a> от <time datetime="2026-12-10"/);
  assert.match(html, /href="https:\/\/toplo.bg\/report.jpg"/);
  assert.match(html, /Отстранени аварии<\/dt><dd>9/);
  assert.match(html, /след авария<\/dt><dd>46/);
  assert.match(html, /Приключени планови ремонти<\/dt><dd><span class="unknown">/);
  assert.match(html, /след планов ремонт<\/dt><dd>0/);
  assert.match(html, /Отстранени аварии · <time datetime="2026-12-04".+ до <time datetime="2026-12-06"/);
  assert.match(html, /Съобщено на <time datetime="2026-12-07"/);
  assert.match(html, /<li>Блок &lt;Б&gt;<\/li>/);
});

test("an unavailable page still links to the municipal services and to the counter", () => {
  const html = renderHeatingPage({ canonicalUrl, stationHistory: null, restorations: [] });
  assert.match(html, /Няма налична справка за абонатните станции/);
  assert.match(html, /Няма налична справка за приключените ремонти/);
  assert.doesNotMatch(html, /class="station-count"|class="station-change"/);
  for (const href of ["../", canonicalUrl, "https://toplo.sofia.bg/", "https://toplo.sofia.bg/byuletin/", "https://toplo.sofia.bg/uchilishta/"]) {
    assert.ok(html.includes('href="' + href + '"'));
  }
});
