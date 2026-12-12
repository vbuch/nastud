import { getSofiaDateKey } from "./app.js";
import { isDate } from "./incident-daily.js";

export const MUNICIPAL_OUTAGES_URL = "https://toplo.sofia.bg/bez-parno/";
export const MUNICIPAL_MATCH_NOTE = "OboApp свързва двата записа по съвпадение на адреса и началото.";
const dateOptions = { timeZone: "Europe/Sofia", dateStyle: "long" };
const dayFormatter = new Intl.DateTimeFormat("bg-BG", dateOptions);
const clockFormatter = new Intl.DateTimeFormat("bg-BG", { ...dateOptions, timeStyle: "short" });

export function isMunicipalTimestamp(value) {
  return typeof value === "string" && isDate(value.slice(0, 10))
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function isDatedValue(value) {
  return isDate(value) || isMunicipalTimestamp(value);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 20000;
}

export function normalizeMunicipalReports(reports, snapshot) {
  if (!Array.isArray(reports) || reports.length > snapshot.incidents.length) {
    throw new Error("Invalid municipal incident reports");
  }
  const remainingIds = new Set(snapshot.incidents.map((incident) => {
    return incident.id;
  }));
  const outageIds = new Set();
  return reports.map((report) => {
    if (!report || !remainingIds.delete(report.incidentId) || !hasText(report.outageId)
      || outageIds.has(report.outageId) || !isDate(report.reportDate) || !isDatedValue(report.asOf)
      || (isDate(report.asOf) ? report.asOf : getSofiaDateKey(report.asOf)) !== report.reportDate
      || (report.stage !== null && !hasText(report.stage))
      || (report.forecast !== null && !isDatedValue(report.forecast)) || !Array.isArray(report.crews)) {
      throw new Error("Invalid matched municipal incident");
    }
    outageIds.add(report.outageId);
    const crews = report.crews.map((crew) => {
      if (!crew || !isDate(crew.date) || !hasText(crew.work)) {
        throw new Error("Invalid municipal crew assignment");
      }
      return { date: crew.date, work: crew.work };
    });
    return {
      incidentId: report.incidentId,
      outageId: report.outageId,
      reportDate: report.reportDate,
      asOf: report.asOf,
      stage: report.stage,
      forecast: report.forecast,
      crews,
    };
  });
}

function formatMunicipalDate(value) {
  if (isDate(value)) {
    return dayFormatter.format(new Date(value + "T12:00:00Z"));
  }
  return clockFormatter.format(new Date(value));
}

export function getMunicipalView(snapshot, id) {
  const report = snapshot.municipalReports?.find((entry) => {
    return entry.incidentId === id;
  });
  if (!report) {
    return null;
  }
  const facts = [
    ["Данни към", formatMunicipalDate(report.asOf)],
    ["Етап на ремонта", report.stage ?? "Няма посочен етап"],
    ["Прогноза на общината", report.forecast ? formatMunicipalDate(report.forecast) : "Няма посочена прогноза"],
  ];
  for (const crew of report.crews) {
    facts.push(["Екип на " + formatMunicipalDate(crew.date), crew.work]);
  }
  return facts;
}
