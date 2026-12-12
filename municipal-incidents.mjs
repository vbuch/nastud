import { previousDate } from "./data.mjs";
import { fetchLatestMunicipalCapture } from "./heating-reports.mjs";
import { isMunicipalTimestamp, normalizeMunicipalReports } from "./src/municipal.js";

const source = "sofia-heating-dashboard";
const versionIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const clockOptions = { dateStyle: "short", timeStyle: "medium", hourCycle: "h23" };
const sofiaClock = new Intl.DateTimeFormat("en-GB", { ...clockOptions, timeZone: "Europe/Sofia" });
const storedClock = new Intl.DateTimeFormat("en-GB", { ...clockOptions, timeZone: "UTC" });

function isVersionId(value) {
  return typeof value === "string" && versionIdPattern.test(value);
}

function readMatch(response, incident, observedAt) {
  if (response?.link === null) {
    return null;
  }
  const link = response?.link;
  if (!link || link.locality !== "bg.sofia" || link.toploIncidentId !== incident.id
    || !["matched", "review", "unmatched"].includes(link.status) || !Array.isArray(link.candidates)) {
    throw new Error("Invalid municipal matching decision");
  }
  if (link.status !== "matched") {
    return null;
  }
  const candidate = link.candidates[0];
  if (link.candidates.length !== 1 || !candidate || typeof candidate.outageId !== "string"
    || !candidate.outageId.trim() || candidate.outageId.length > 512 || !isVersionId(candidate.outageReportId)
    || !Array.isArray(candidate.matchedAddresses) || !candidate.matchedAddresses.length
    || !candidate.matchedAddresses.every((address) => typeof address === "string" && address.trim())
    || !isMunicipalTimestamp(link.toploObservedAt) || !isMunicipalTimestamp(link.startAt)
    || !isMunicipalTimestamp(link.municipalObservedAt)) {
    throw new Error("Municipal match is missing its evidence");
  }

  // The provider matches Toplo's displayed clock to the Sofia-local outage start.
  // A reused ID can refer to an occurrence with a different reported start.
  if (Date.parse(link.toploObservedAt) > Date.parse(observedAt) || !incident.reportedStart?.endsWith("Z")
    || storedClock.format(new Date(incident.reportedStart)) !== sofiaClock.format(new Date(link.startAt))
    || new Date(incident.reportedStart).getUTCMilliseconds() !== new Date(link.startAt).getUTCMilliseconds()) {
    return null;
  }
  return link;
}

function addressWords(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.normalize("NFC").toLocaleLowerCase("bg-BG")
    .replace(/ж\s*\.?\s*к(?=[.\s])/gu, "жк ")
    .replace(/[„“”"«».,№]/gu, " ")
    .replace(/\s+/gu, " ").trim();
}

function retainsMatchedWorksite(incident, decision, location) {
  // An older decision identifies a particular numbered worksite. Keep every
  // building and entrance qualifier when comparing it with the current listing.
  const worksite = addressWords(location);
  const supported = decision.candidates[0].matchedAddresses.some((address) => {
    const key = addressWords(address);
    return key && (worksite === key || worksite.startsWith(key + " вх ") || worksite.startsWith(key + " вход "));
  });
  if (!supported) {
    return false;
  }
  const neighborhood = addressWords(incident.name).replace(/^част от\s+/u, "").replace(/^жк\s+/u, "");
  return incident.addresses.split(/[;\r\n]+/u).some((address) => {
    const words = addressWords(address);
    return words === worksite || (words.startsWith("бл ") && "жк " + neighborhood + " " + words === worksite);
  });
}

async function fetchMatchedOutage(timelineUrl, fetchJson, link) {
  const candidate = link.candidates[0];
  const url = new URL("../../heating-reports", timelineUrl);
  url.search = new URLSearchParams({ source, dataset: "outages", id: candidate.outageReportId });
  const page = await fetchJson(url);
  const record = page?.reports?.[0];
  if (!Array.isArray(page?.reports) || page.reports.length !== 1 || page.nextCursor !== null
    || record?.id !== candidate.outageReportId || record.source !== source || record.dataset !== "outages"
    || record.itemKey !== "row:" + candidate.outageId || record.payload?.id !== candidate.outageId
    || !isMunicipalTimestamp(record.payload.start) || Date.parse(record.payload.start) !== Date.parse(link.startAt)
    || !isMunicipalTimestamp(record.observedAt) || Date.parse(record.observedAt) > Date.parse(link.municipalObservedAt)) {
    throw new Error("Municipal outage does not match the cited version");
  }
  return record;
}

async function fetchCrews(timelineUrl, fetchJson) {
  const assignments = new Map();
  const latest = await fetchLatestMunicipalCapture(timelineUrl, fetchJson, "teams");
  if (!latest) {
    return assignments;
  }
  const previous = previousDate(latest.summary.reportDate);
  const captures = [latest];
  for (const date of [previous, previousDate(previous)]) {
    const capture = await fetchLatestMunicipalCapture(timelineUrl, fetchJson, "teams", date);
    if (capture) {
      captures.push(capture);
    }
  }
  for (const { summary, members } of captures) {
    if (summary.payload.metadata?.date !== summary.reportDate) {
      throw new Error("Municipal crew roster has a different publication date");
    }
    for (const crew of members) {
      if (crew.reportDate !== summary.reportDate || crew.payload.asOf !== summary.reportDate) {
        throw new Error("Municipal crew assignment does not match the roster date");
      }
      const { outageId, work, equipment } = crew.payload;
      if (typeof outageId !== "string" || !outageId.trim()) {
        continue;
      }
      let description = typeof work === "string" ? work.trim() : "";
      if (typeof equipment === "string" && equipment.trim()) {
        description += (description ? ". " : "") + "Техника: " + equipment.trim();
      }
      const entries = assignments.get(outageId) ?? [];
      entries.push({ date: crew.reportDate, work: description || "Посочен е екип." });
      assignments.set(outageId, entries);
    }
  }
  return assignments;
}

export async function fetchMunicipalIncidents(timelineUrl, snapshot, fetchJson) {
  const reports = [];
  for (const incident of snapshot.incidents) {
    if (!incident.reportedStart || !["accident", "repair"].includes(incident.type)) {
      continue;
    }
    const url = new URL("../../heating-links", timelineUrl);
    url.searchParams.set("incidentId", incident.id);
    const link = readMatch(await fetchJson(url), incident, snapshot.observedAt);
    if (!link) {
      continue;
    }
    const record = await fetchMatchedOutage(timelineUrl, fetchJson, link);
    if (Date.parse(link.toploObservedAt) < Date.parse(snapshot.observedAt)
      && !retainsMatchedWorksite(incident, link, record.payload.location)) {
      continue;
    }
    if ((incident.type === "accident" && record.payload.kind === "planned")
      || (incident.type === "repair" && record.payload.kind === "outage")) {
      continue;
    }
    reports.push({
      incidentId: incident.id,
      outageId: record.payload.id,
      reportDate: record.reportDate,
      asOf: record.payload.asOf,
      stage: record.payload.stage ?? null,
      forecast: record.payload.forecast ?? null,
      crews: [],
    });
  }
  if (reports.length) {
    const assignments = await fetchCrews(timelineUrl, fetchJson);
    for (const report of reports) {
      report.crews = assignments.get(report.outageId) ?? [];
    }
  }
  return normalizeMunicipalReports(reports, snapshot);
}
