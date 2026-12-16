import { makeCountAxis, makeTimelinePath, svgElement } from "./chart.js";
import { CRISIS_PUBLICATION } from "./crisis-publication.js";
import { STATION_CAUSES, STATION_HISTORY_DAYS, stationWindowEnd } from "./station-series.js";

const DAY = 86_400_000;
const measures = [{ key: "without", label: "Общо без топлоподаване" }, ...STATION_CAUSES];
const dateLabel = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "long", timeZone: "UTC" });
const tickLabel = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "short", timeZone: "UTC" });

export function getStationPlot(stations) {
  const rows = stations?.daily.filter((day) => {
    return measures.some(({ key }) => Number.isFinite(day[key]));
  }) ?? [];
  if (!rows.length) {
    return null;
  }
  const counts = rows.flatMap((day) => measures.map(({ key }) => day[key]).filter(Number.isFinite));
  const publication = Date.parse(CRISIS_PUBLICATION.date);
  const windowEnd = Date.parse(stationWindowEnd(stations));
  const markPublication = publication <= windowEnd && publication >= windowEnd - (STATION_HISTORY_DAYS - 1) * DAY;
  let start = Date.parse(rows[0].date);
  let end = Date.parse(rows.at(-1).date);
  if (markPublication) {
    start = Math.min(start, publication);
    end = Math.max(end, publication);
  }
  return { rows, start, end, markPublication, axis: makeCountAxis([0, ...counts]) };
}

export function createStationChart(root) {
  const chart = root.querySelector("#station-chart");
  if (!chart) {
    return null;
  }
  const svg = root.querySelector("#station-svg");
  const button = root.querySelector("#station-interaction");
  const marker = root.querySelector("#station-publication");
  const empty = root.querySelector("#station-empty");
  const readout = root.querySelector("#station-readout");
  const date = root.querySelector("#station-date");
  const series = measures.map(({ key, label }) => {
    return { key, label, value: root.querySelector("#station-" + key), focus: null };
  });
  let plot = null;
  let points = [];
  let cursor;
  let selectedDate;

  function select(index) {
    const point = points[index];
    selectedDate = point.row.date;
    date.dateTime = selectedDate;
    date.textContent = dateLabel.format(point.timestamp);
    cursor.setAttribute("x1", point.x);
    cursor.setAttribute("x2", point.x);
    const descriptions = [];
    for (const { key, label, focus, value } of series) {
      const count = point.row[key];
      const known = Number.isFinite(count);
      value.textContent = known ? String(count) : "няма данни";
      value.classList.toggle("st-selection-missing", !known);
      descriptions.push(label + ": " + value.textContent);
      focus.setAttribute("visibility", known ? "visible" : "hidden");
      if (known) {
        focus.setAttribute("cx", point.x);
        focus.setAttribute("cy", point[key]);
      }
    }
    button.setAttribute("aria-label", date.textContent + ". " + descriptions.join(". ") + ". Използвай стрелките за друг ден.");
  }

  function draw() {
    svg.replaceChildren();
    points = [];
    empty.hidden = Boolean(plot);
    button.disabled = !plot;
    readout.hidden = !plot;
    date.hidden = !plot;
    marker.hidden = !plot?.markPublication;
    if (!plot) {
      svg.setAttribute("aria-label", "Няма данни за станциите без топлоподаване.");
      return;
    }
    const { rows, start, end, axis, markPublication } = plot;
    const width = Math.max(100, chart.clientWidth);
    const height = Math.max(64, chart.clientHeight);
    const left = String(axis.high).length * 7 + 9;
    const right = width - 8;
    const bottom = height - 23;
    function x(timestamp) {
      return end === start ? (left + right) / 2 : left + (timestamp - start) / (end - start) * (right - left);
    }
    let top = 9;
    if (markPublication) {
      marker.href = CRISIS_PUBLICATION.sourceUrl;
      const markerDate = dateLabel.format(Date.parse(CRISIS_PUBLICATION.date));
      const fullLabel = markerDate + " · " + CRISIS_PUBLICATION.label;
      marker.textContent = width < 480 ? markerDate + " · Първи бюлетин" : fullLabel;
      marker.setAttribute("aria-label", fullLabel);
      const markerX = x(Date.parse(CRISIS_PUBLICATION.date));
      marker.style.left = Math.max(0, Math.min(markerX, width - marker.offsetWidth)) + "px";
      top = marker.offsetHeight + 9;
      svg.append(svgElement("line", { class: "st-chart-milestone-line", x1: markerX, x2: markerX, y1: top - 4, y2: bottom }));
      svg.append(svgElement("path", { class: "st-chart-milestone-cap", d: "M" + markerX + "," + (top - 6) + " l3,3 l-3,3 l-3,-3 Z" }));
    }
    function y(value) {
      return bottom - value / axis.high * (bottom - top);
    }
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("aria-label", "Абонатни станции без топлоподаване, общо и по причини, от "
      + dateLabel.format(start) + " до " + dateLabel.format(end) + ".");
    for (const tick of axis.ticks) {
      if (bottom - top < 58 && tick !== 0 && tick !== axis.high) {
        continue;
      }
      svg.append(svgElement("line", { class: "st-chart-grid", x1: left, x2: right, y1: y(tick), y2: y(tick) }));
      svg.append(svgElement("text", { class: "st-chart-label", x: left - 6, y: y(tick) + 3, "text-anchor": "end" }, tick));
    }
    const middle = start + Math.round((end - start) / (2 * DAY)) * DAY;
    const dates = new Set(width < 260 ? [start, end] : [start, middle, end]);
    for (const tick of dates) {
      let anchor = "middle";
      if (dates.size > 1 && tick === start) {
        anchor = "start";
      } else if (dates.size > 1 && tick === end) {
        anchor = "end";
      }
      svg.append(svgElement("text", { class: "st-chart-label", x: x(tick), y: height - 5, "text-anchor": anchor }, tickLabel.format(tick)));
    }
    points = rows.map((row) => {
      const timestamp = Date.parse(row.date);
      const point = { row, timestamp, x: x(timestamp) };
      for (const { key } of series) {
        point[key] = Number.isFinite(row[key]) ? y(row[key]) : null;
      }
      return point;
    });
    cursor = svgElement("line", { class: "st-chart-cursor", y1: top, y2: bottom });
    svg.append(cursor);
    for (const measure of series) {
      const { key } = measure;
      const isTotal = key === "without";
      const prefix = isTotal ? "st-chart-station" : "st-chart-cause";
      const group = svgElement("g", { class: isTotal ? "st-station-total" : "st-cause-" + key });
      group.append(svgElement("path", { class: prefix + "-line", d: makeTimelinePath(points, key) }));
      for (const point of points) {
        if (point[key] !== null) {
          group.append(svgElement("circle", { class: prefix + "-point", cx: point.x, cy: point[key], r: 2.5 }));
        }
      }
      measure.focus = svgElement("circle", { class: "st-chart-focus " + prefix + "-focus", r: 3.5 });
      group.append(measure.focus);
      svg.append(group);
    }
    const index = points.findIndex((point) => point.row.date === selectedDate);
    select(index < 0 ? points.length - 1 : index);
  }

  function selectAtPointer(event) {
    const x = event.clientX - chart.getBoundingClientRect().left;
    let nearest = 0;
    for (let index = 1; index < points.length; index += 1) {
      if (Math.abs(points[index].x - x) < Math.abs(points[nearest].x - x)) {
        nearest = index;
      }
    }
    if (points.length && points[nearest].row.date !== selectedDate) {
      select(nearest);
    }
  }
  button.addEventListener("pointermove", selectAtPointer);
  button.addEventListener("pointerdown", selectAtPointer);
  button.addEventListener("keydown", (event) => {
    const index = points.findIndex((point) => point.row.date === selectedDate);
    const targets = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: points.length - 1 };
    if (points.length && Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      select(Math.max(0, Math.min(targets[event.key], points.length - 1)));
    }
  });
  return {
    update(stations) {
      if (selectedDate === plot?.rows.at(-1)?.date) {
        selectedDate = undefined;
      }
      plot = getStationPlot(stations);
      draw();
    },
    resize: draw,
  };
}
