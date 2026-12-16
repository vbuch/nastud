import { escapeHtml } from "./data.mjs";
import { CRISIS_PUBLICATION } from "./src/crisis-publication.js";
import { getStationPlot } from "./src/station-chart.js";
import { STATION_CAUSES, STATION_HISTORY_DAYS, stationWindowEnd } from "./src/station-series.js";

const dayMs = 86_400_000;
const stationMeasures = [
  { key: "without", label: "Общо без топлоподаване" },
  ...STATION_CAUSES,
];
const numberFormat = new Intl.NumberFormat("bg-BG");
const dateFormat = new Intl.DateTimeFormat("bg-BG", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const shortDateFormat = new Intl.DateTimeFormat("bg-BG", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const observedFormat = new Intl.DateTimeFormat("bg-BG", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Sofia",
});

function timeTag(value, format = dateFormat) {
  return `<time datetime="${escapeHtml(value)}">${format.format(new Date(value))}</time>`;
}

function metric(value) {
  if (value == null) {
    return '<span class="unknown">Няма данни</span>';
  }
  return numberFormat.format(value);
}

function sourceLink(url, label) {
  if (!URL.canParse(url) || new URL(url).protocol !== "https:") {
    return label;
  }
  return `<a href="${escapeHtml(url)}">${label}</a>`;
}

function metricPair(label, value) {
  return `<div><dt>${label}</dt><dd>${metric(value)}</dd></div>`;
}

function renderTrendSeries(daily, { key, label }, start, span, maximum) {
  const segments = [];
  const points = [];
  let previous = null;
  for (const day of daily) {
    const value = day[key];
    if (value == null) {
      continue;
    }
    const timestamp = Date.parse(day.date);
    const x = span === 0 ? 300 : (timestamp - start) / span * 600;
    const y = 124 - value / maximum * 120;
    const coordinate = x.toFixed(2) + "," + y.toFixed(2);
    if (previous !== null && timestamp - previous.timestamp === dayMs) {
      segments.push(`M${previous.coordinate} L${coordinate}`);
    }
    const pointLabel = shortDateFormat.format(timestamp) + " · " + label + ": " + metric(value);
    points.push(`<path d="M${coordinate} h0.01"><title>${pointLabel}</title></path>`);
    previous = { timestamp, coordinate };
  }
  let lines = "";
  if (segments.length > 0) {
    lines = `<path class="trend-line" d="${segments.join(" ")}"/>`;
  }
  return `<g class="trend-${key}">${lines}<g class="trend-points">${points.join("")}</g></g>`;
}

function renderTrend(history) {
  const plot = getStationPlot(history);
  if (!plot) {
    return '<p class="muted">Няма данни за броя на станциите без топлоподаване през този период.</p>';
  }
  const { rows, start, end, axis, markPublication } = plot;
  const span = end - start;
  const first = new Date(start).toISOString().slice(0, 10);
  const last = new Date(end).toISOString().slice(0, 10);
  const maximum = axis.high;
  const measures = stationMeasures.filter(({ key }) => rows.some((day) => day[key] != null));
  const series = measures.map((measure) => renderTrendSeries(rows, measure, start, span, maximum));
  const legend = measures.map(({ key, label }) => {
    return `<li class="trend-${key}"><svg width="26" height="10" aria-hidden="true" focusable="false"><path class="trend-line" d="M2,5 H24"/></svg>${label}</li>`;
  });
  const dateLabels = first === last
    ? timeTag(first, shortDateFormat)
    : timeTag(first, shortDateFormat) + timeTag(last, shortDateFormat);
  let markerLink = "";
  let markerLine = "";
  if (markPublication) {
    const { date, label, sourceUrl } = CRISIS_PUBLICATION;
    const fraction = span === 0 ? 0.5 : (Date.parse(date) - start) / span;
    const x = (fraction * 600).toFixed(2);
    markerLine = `<path class="trend-publication-line" d="M${x},0 V124"/>`;
    markerLink = `<div class="trend-publication" style="--marker-x: ${(fraction * 100).toFixed(2)}%">
      <a href="${escapeHtml(sourceUrl)}">${timeTag(date, shortDateFormat)} · ${escapeHtml(label)}</a>
    </div>`;
  }
  return `<ul class="trend-legend" aria-label="Показатели в графиката">${legend.join("")}</ul>
  <div class="trend">
    ${markerLink}
    <div class="trend-scale" aria-hidden="true"><span>${metric(maximum)}</span><span>${metric(maximum / 2)}</span><span>0</span></div>
    <svg viewBox="0 0 600 128" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <path class="trend-grid" d="M0,4 H600 M0,64 H600 M0,124 H600"/>
      ${markerLine}
      ${series.join("")}
    </svg>
    <div class="trend-dates" aria-hidden="true">${dateLabels}</div>
  </div>`;
}

function renderHistoryTable(daily) {
  const headings = stationMeasures.map(({ label }) => {
    return `<th scope="col">${label}</th>`;
  });
  const rows = [];
  let previous = null;
  for (const day of daily) {
    const timestamp = Date.parse(day.date);
    if (previous !== null && timestamp - previous > dayMs) {
      const gapStart = new Date(previous + dayMs).toISOString().slice(0, 10);
      const gapEnd = new Date(timestamp - dayMs).toISOString().slice(0, 10);
      let dates = timeTag(gapStart);
      if (gapStart !== gapEnd) {
        dates += " до " + timeTag(gapEnd);
      }
      rows.push(`<tr class="muted gap-row"><th scope="row">${dates}</th><td colspan="4">Няма данни</td></tr>`);
    }
    const cells = stationMeasures.map(({ key, label }) => {
      return `<td><span class="mobile-label" aria-hidden="true">${label}</span>${metric(day[key])}</td>`;
    });
    rows.push(`<tr><th scope="row">${timeTag(day.date)}</th>${cells.join("")}</tr>`);
    previous = timestamp;
  }
  return `<details class="trend-table">
    <summary>Стойности по дати</summary>
    <table aria-label="Абонатни станции без топлоподаване по дни и причини">
      <thead><tr><th scope="col">Дата</th>${headings.join("")}</tr></thead>
      <tbody>${rows.join("")}</tbody>
    </table>
  </details>`;
}

function stationComparison(daily) {
  const previous = daily.at(-2);
  const current = daily.at(-1);
  if (previous?.without == null || current.without == null || Date.parse(current.date) - Date.parse(previous.date) !== dayMs) {
    return "";
  }
  const difference = current.without - previous.without;
  const baseline = timeTag(previous.date);
  let description = `Същият брой като на ${baseline}`;
  if (difference !== 0) {
    const direction = difference > 0 ? "повече" : "по-малко";
    description = `С ${metric(Math.abs(difference))} ${direction} спрямо ${baseline}`;
  }
  return `<p class="station-change">${description}</p>`;
}

function sourceCheck(report) {
  if (report.sourceReadAt) {
    return `Проверка от OboApp на ${timeTag(report.sourceReadAt, observedFormat)}.`;
  }
  return `Запазено от OboApp на ${timeTag(report.observedAt, observedFormat)}.`;
}

function renderStations(history) {
  const latest = history?.daily.at(-1);
  if (!latest) {
    return `<section class="heating-section"><h2>Абонатни станции без топлоподаване</h2>
      <p class="muted">Няма налична справка за абонатните станции.</p></section>`;
  }
  const windowEnd = stationWindowEnd(history);
  let denominator = "";
  if (latest.total != null) {
    denominator = `<p class="station-total">от общо ${metric(latest.total)} абонатни станции в София</p>`;
  }
  return `<section class="heating-section" aria-labelledby="stations-title">
    <div class="stations-overview">
      <div>
        <h2 id="stations-title">Абонатни станции без топлоподаване</h2>
        <p class="effective-date">Данни за ${timeTag(latest.date)}</p>
        <p class="station-count">${metric(latest.without)}</p>${denominator}
        ${stationComparison(history.daily)}
      </div>
      <div class="station-causes">
        <h3>Причини за спиране</h3>
        <dl class="heating-metrics">
          ${metricPair("Недостатъчно налягане", latest.pressure)}
          ${metricPair("Аварии", latest.outages)}
          ${metricPair("Планови ремонти", latest.planned)}
        </dl>
        <p class="muted">Брой засегнати абонатни станции по причина.</p>
      </div>
    </div>
    <h3 class="trend-title">Станции без топлоподаване по дни</h3>
    <p class="trend-period">Публикувани стойности за последните ${STATION_HISTORY_DAYS} дни до ${timeTag(windowEnd)} Дните без данни остават празни.</p>
    ${renderTrend(history)}
    ${renderHistoryTable(history.daily)}
    <p class="report-credit">${sourceLink(history.sourceUrl, "Бюлетин на Столична община")} от ${timeTag(history.reportDate)}
      ${sourceCheck(history)}</p>
  </section>`;
}

function renderMunicipalRepairs(history) {
  if (!history?.repairs?.length) {
    return "";
  }
  const entries = history.repairs.map((repair) => {
    const category = repair.kind === "repaired" ? "Отстранени аварии" : "Приключени планови ремонти";
    let period = timeTag(repair.date);
    if (repair.from && repair.from !== repair.date) {
      period = timeTag(repair.from) + " до " + period;
    }
    let locations = '<p class="muted">Няма публикувани адреси.</p>';
    if (repair.addresses?.length > 0) {
      const addresses = repair.addresses.map((address) => {
        return `<li>${escapeHtml(address)}</li>`;
      });
      locations = `<ul aria-label="Адреси в справката">${addresses.join("")}</ul>`;
    }
    const count = repair.stations == null ? "" : `<dl class="heating-metrics">${metricPair("Станции с възстановено топлоподаване", repair.stations)}</dl>`;
    const published = repair.reported ? `<p class="muted">Съобщено на ${timeTag(repair.reported)}</p>` : "";
    return `<details class="repair-report"><summary>${category} · ${period}</summary>
      ${published}${count}${locations}
    </details>`;
  });
  return `<div class="repair-source">
    <h3>Справки на Столична община</h3>
    ${entries.join("")}
    <p class="report-credit">${sourceLink(history.sourceUrl, "Данни на Столична община")}.
      ${sourceCheck(history)}</p>
  </div>`;
}

function renderRestorations(reports, history) {
  let content = '<p class="muted">Няма налична справка за приключените ремонти и възстановеното топлоподаване.</p>';
  if (reports.length > 0) {
    content = reports.map((report, index) => {
      const imageLink = report.imageUrl ? " · " + sourceLink(report.imageUrl, "Оригинална справка") + "." : "";
      return `<details class="repair-report"${index === 0 ? " open" : ""}>
        <summary>Данни за ${timeTag(report.effectiveDate)}</summary>
        <div class="repair-columns">
          <div>
            <h4>Аварии</h4>
            <dl class="heating-metrics">
              ${metricPair("Отстранени аварии", report.accidentsResolved)}
              ${metricPair("Станции с възстановено топлоподаване след авария", report.stationsRestoredAfterAccidents)}
            </dl>
          </div>
          <div>
            <h4>Планови ремонти</h4>
            <dl class="heating-metrics">
              ${metricPair("Приключени планови ремонти", report.plannedRepairsResolved)}
              ${metricPair("Станции с възстановено топлоподаване след планов ремонт", report.stationsRestoredAfterPlannedRepairs)}
            </dl>
          </div>
        </div>
        <p class="report-credit">${sourceLink(report.sourceUrl, "Публикация на Топлофикация София")} от ${timeTag(report.articleDate)}${imageLink}
          ${sourceCheck(report)}</p>
      </details>`;
    }).join("\n");
  }
  return `<section class="heating-section" aria-labelledby="repairs-title">
    <h2 id="repairs-title">Ремонти и възстановено топлоподаване</h2>
    <div class="repair-source">
      <h3>Справки на Топлофикация София</h3>
      ${content}
    </div>
    ${renderMunicipalRepairs(history)}
  </section>`;
}

const reportHeading = "Кризата с парното в София";

export function renderHeatingRedirect(canonicalUrl) {
  return `<!doctype html>
<html lang="bg">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${reportHeading} | На студ</title>
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
    <meta http-equiv="refresh" content="0; url=../kriza/">
  </head>
  <body>
    <p><a href="../kriza/">${reportHeading}</a></p>
  </body>
</html>\n`;
}

export function renderHeatingPage({ stationHistory, restorations, canonicalUrl }) {
  const title = reportHeading + " | На студ";
  const description = "Абонатни станции без топлоподаване по дни, причини за спиране и данни за приключените ремонти в София.";
  return `<!doctype html>
<html lang="bg" class="heating-document">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <meta name="theme-color" content="#25282a">
    <link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
    <meta property="og:type" content="website">
    <meta property="og:locale" content="bg_BG">
    <meta property="og:site_name" content="На студ">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
    <link rel="stylesheet" href="../styles.css">
    <link rel="stylesheet" href="../heating.css">
  </head>
  <body>
    <div id="counter-app" class="heating-app">
      <main class="heating-shell">
        <header class="heating-header">
          <a href="../" class="back-link">← Към брояча на На студ</a>
          <h1>${reportHeading}</h1>
          <p>Данни от кризисния щаб и от Топлофикация София.</p>
        </header>
        ${renderStations(stationHistory)}
        ${renderRestorations(restorations, stationHistory)}
        <section class="heating-section" aria-labelledby="local-title">
          <h2 id="local-title">По адрес и учебно заведение</h2>
          <nav class="municipal-links" aria-label="Справки на Столична община">
            <a href="https://toplo.sofia.bg/">Карта на топлоподаването в София</a>
            <a href="https://toplo.sofia.bg/uchilishta/">Училища, детски градини и общежития</a>
            <a href="https://toplo.sofia.bg/byuletin/">Бюлетин на кризисния щаб</a>
          </nav>
        </section>
        <footer class="heating-footer">С данни от <a href="https://oboapp.online/">OboApp</a></footer>
      </main>
    </div>
  </body>
</html>\n`;
}
