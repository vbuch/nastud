import { previousDate } from "./data.mjs";
import {
  STATION_HISTORY_DAYS, stationWindowEnd, validateHeatingDate, validateHeatingTimestamp,
} from "./src/station-series.js";

const MUNICIPAL_SOURCE = "sofia-heating-dashboard";
const NEWS_SOURCE = "toplo-bg-news";
const STATION_COUNTS = ["total", "withHeating", "without", "outages", "planned", "pressure"];
const RESTORATION_COUNTS = [
  "accidentsResolved", "stationsRestoredAfterAccidents",
  "plannedRepairsResolved", "stationsRestoredAfterPlannedRepairs",
];
const MAX_PAGES_PER_CAPTURE = 3;
const MAX_REQUESTS_PER_READER = 24;
const NEWS_DAYS = 4;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function publisherUrl(value, source) {
  const url = new URL(value);
  const origin = source === NEWS_SOURCE ? "https://toplo.bg" : "https://toplo.sofia.bg";
  if (url.origin !== origin || url.username || url.password) {
    throw new Error("Unexpected heating report publisher URL");
  }
  return url.href;
}

function counts(record, fields) {
  const result = {};
  for (const field of fields) {
    const value = record[field] ?? null;
    if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error("Invalid heating report count: " + field);
    }
    result[field] = value;
  }
  return result;
}

function isReportId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function captureMemberIds(summary) {
  const ids = summary.payload.memberIds;
  if (!Array.isArray(ids) || !ids.every(isReportId) || new Set(ids).size !== ids.length) {
    throw new Error("Invalid heating capture membership");
  }
  return ids;
}

function sourceReadTime(report) {
  const saved = Date.parse(report.observedAt);
  const read = Date.parse(validateHeatingTimestamp(report.payload.sourceReadAt ?? report.observedAt));
  if (read > saved) {
    throw new Error("Heating capture read time follows its save time");
  }
  return read;
}

// API pages arrive in descending publisher day, save time and ID order.
// Municipal captures on the same day can finish storing in a different
// order from the original source reads.
function latestCapture(current, candidates, source) {
  for (const candidate of candidates) {
    if (source === NEWS_SOURCE) {
      return current ?? candidate;
    }
    const readTime = sourceReadTime(candidate);
    if (!current || (candidate.reportDate === current.reportDate && readTime > sourceReadTime(current))) {
      current = candidate;
    }
  }
  return current;
}

function reportReader(apiOrigin, fetchJson, source, dataset, stationWindow = false) {
  const records = new Map();
  const requestLimit = stationWindow ? (STATION_HISTORY_DAYS + 1) * MAX_PAGES_PER_CAPTURE : MAX_REQUESTS_PER_READER;
  let requests = 0;
  let archiveFloor;

  async function read(filters) {
    requests += 1;
    if (requests > requestLimit) {
      throw new Error("Heating report request limit exceeded");
    }
    const url = new URL("/v1/heating-reports", apiOrigin);
    url.search = new URLSearchParams({ source, dataset, limit: "100", ...filters });
    const page = await fetchJson(url);
    if (!Array.isArray(page?.reports) || page.reports.length > 100
      || (page.nextCursor !== null && (typeof page.nextCursor !== "string" || !page.nextCursor))) {
      throw new Error("Invalid heating reports page");
    }
    for (const report of page.reports) {
      if (!isReportId(report?.id) || report.source !== source || report.dataset !== dataset
        || typeof report.itemKey !== "string" || !report.itemKey || !isObject(report.payload)
        || (filters.reportDate && report.reportDate !== filters.reportDate)
        || (filters.id && report.id !== filters.id)) {
        throw new Error("Unexpected heating report");
      }
      validateHeatingDate(report.reportDate);
      validateHeatingTimestamp(report.observedAt);
      publisherUrl(report.sourceUrl, source);
      records.set(report.id, report);
    }
    if (!filters.id && !filters.reportDate) {
      if (page.nextCursor === null) {
        archiveFloor = "";
      } else if (page.reports.length) {
        archiveFloor = page.reports.at(-1).reportDate;
      }
    }
    return page;
  }

  async function* pages(filters) {
    const cursors = new Set();
    let cursor = null;
    for (let index = 0; index < MAX_PAGES_PER_CAPTURE; index += 1) {
      const page = await read(cursor ? { ...filters, cursor } : filters);
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor)) {
        throw new Error("Repeated heating report cursor");
      }
      yield page;
      if (!cursor) {
        return;
      }
      cursors.add(cursor);
    }
  }

  // IDs carry no date. With a season of archived members, scan just the
  // published window and intersect its rows with this exact manifest.
  async function stationMembers(summary, ids) {
    const membership = new Set(ids);
    // Descending report dates put all updates newer than the bulletin before its summary.
    const daily = [...records.values()]
      .filter((row) => membership.has(row.id) && row.payload.kind === "status")
      .map((row) => row.payload);
    let date = stationWindowEnd({
      reportDate: summary.reportDate,
      sourceReadAt: summary.payload.sourceReadAt,
      observedAt: summary.observedAt,
      daily,
    });
    for (let day = 0; day < STATION_HISTORY_DAYS; day += 1) {
      if (archiveFloor === undefined || date <= archiveFloor) {
        let cursor = null;
        for await (const page of pages({ reportDate: date })) {
          cursor = page.nextCursor;
        }
        if (cursor) {
          throw new Error("Incomplete municipal station history within page limit");
        }
      }
      date = previousDate(date);
    }
    return [...records.values()].filter((row) => {
      return membership.has(row.id) && row.reportDate > date;
    });
  }

  async function findSummary(matches, reportDate = null) {
    const filters = reportDate === null ? {} : { reportDate: validateHeatingDate(reportDate) };
    let summary;
    let ids;
    let cursor = null;
    let decided = false;
    for await (const page of pages(filters)) {
      if (!decided) {
        summary = latestCapture(summary, page.reports.filter(matches), source);
        if (summary && page.reports.length) {
          ids = captureMemberIds(summary);
          const last = page.reports.at(-1);
          // A slow store can finish after a newer source read. Unseen rows
          // cannot win once their save time is already at or before that read.
          decided = source === NEWS_SOURCE || last.reportDate < summary.reportDate
            || Date.parse(last.observedAt) <= sourceReadTime(summary);
        }
      }
      cursor = page.nextCursor;
      if (!cursor || (decided && ids.every((id) => records.has(id)))) {
        break;
      }
    }
    if (cursor && !decided) {
      throw new Error("No complete heating capture within page limit");
    }
    return summary ?? null;
  }

  async function loadMembers(summary) {
    const ids = captureMemberIds(summary);
    const missing = ids.filter((id) => !records.has(id));
    let members;
    if (stationWindow && missing.length > 12) {
      if (archiveFloor === "") {
        throw new Error("Missing heating capture members in the archive");
      }
      members = await stationMembers(summary, ids);
    } else {
      if (missing.length > requestLimit - requests) {
        throw new Error("Heating capture exceeds request limit");
      }
      for (const id of missing) {
        // Members can have an earlier effective date than their publication.
        const page = await read({ id });
        if (page.reports.length !== 1 || page.nextCursor !== null) {
          throw new Error("Missing heating capture member");
        }
      }
      members = ids.map((id) => records.get(id));
    }
    if (members.some((row) => Date.parse(row.observedAt) > Date.parse(summary.observedAt))) {
      throw new Error("Heating capture member was observed after publication");
    }
    return members;
  }

  async function capture(matches, reportDate = null) {
    const summary = await findSummary(matches, reportDate);
    if (!summary) {
      return null;
    }
    return { summary, members: await loadMembers(summary) };
  }
  return { capture, findSummary, loadMembers };
}

export async function fetchLatestMunicipalCapture(apiOrigin, fetchJson, dataset, reportDate = null) {
  const reader = reportReader(apiOrigin, fetchJson, MUNICIPAL_SOURCE, dataset);
  return reader.capture((row) => row.itemKey === "summary", reportDate);
}

function latestMunicipalRepairs(rows, firstDay) {
  if (!Array.isArray(rows)) {
    throw new Error("Invalid municipal repair rows");
  }
  const latest = new Map();
  for (const row of rows) {
    const date = validateHeatingDate(row?.date);
    const from = row.from == null ? null : validateHeatingDate(row.from);
    const reported = row.reported == null ? null : validateHeatingDate(row.reported);
    if (!["repaired", "restoredPlanned"].includes(row.kind) || (from && from > date)
      || (row.addresses != null
        && (!Array.isArray(row.addresses) || !row.addresses.every((address) => typeof address === "string" && address.trim())))) {
      throw new Error("Invalid municipal repair report");
    }
    if (date >= firstDay && (!latest.has(row.kind) || date > latest.get(row.kind).date)) {
      latest.set(row.kind, {
        kind: row.kind, date, from, reported, addresses: row.addresses ?? null, ...counts(row, ["stations"]),
      });
    }
  }
  return [...latest.values()].sort((left, right) => right.date.localeCompare(left.date));
}

export function normalizeStationHistory(value) {
  if (value === null) {
    return null;
  }
  if (!isObject(value) || !Array.isArray(value.daily)) {
    throw new Error("Invalid municipal station history");
  }
  const reportDate = validateHeatingDate(value.reportDate);
  const observedAt = validateHeatingTimestamp(value.observedAt);
  const sourceReadAt = value.sourceReadAt == null ? null : validateHeatingTimestamp(value.sourceReadAt);
  let firstDay = stationWindowEnd(value);
  for (let index = 1; index < STATION_HISTORY_DAYS; index += 1) {
    firstDay = previousDate(firstDay);
  }
  const dates = new Set();
  const daily = value.daily.map((row) => {
    const { date } = row;
    if (dates.has(date)) {
      throw new Error("Duplicate municipal station history date");
    }
    dates.add(date);
    return { date, ...counts(row, STATION_COUNTS) };
  }).filter((row) => row.date >= firstDay).sort((left, right) => left.date.localeCompare(right.date));
  return {
    reportDate,
    observedAt,
    sourceReadAt,
    sourceUrl: publisherUrl(value.sourceUrl, MUNICIPAL_SOURCE),
    daily,
    repairs: latestMunicipalRepairs(value.repairs ?? [], firstDay),
  };
}

export async function fetchStationHistory(apiOrigin, fetchJson) {
  const reader = reportReader(apiOrigin, fetchJson, MUNICIPAL_SOURCE, "station-series", true);
  const capture = await reader.capture((row) => row.itemKey === "summary");
  if (!capture) {
    return null;
  }
  const { summary, members } = capture;
  if (summary.payload.metadata?.asOf?.slice(0, 10) !== summary.reportDate) {
    throw new Error("Station report date differs from its publication");
  }
  const daily = [];
  const repairs = [];
  for (const member of members) {
    const { kind, date } = member.payload;
    if (!["status", "repaired", "restoredPlanned"].includes(kind)
      || member.reportDate !== date || member.itemKey !== kind + ":" + date) {
      throw new Error("Unexpected station series member");
    }
    if (kind === "status") {
      daily.push(member.payload);
    } else {
      repairs.push(member.payload);
    }
  }
  return normalizeStationHistory({
    reportDate: summary.reportDate, observedAt: summary.observedAt, sourceReadAt: summary.payload.sourceReadAt,
    sourceUrl: summary.sourceUrl, daily, repairs,
  });
}

export function normalizeRestorations(value) {
  if (!Array.isArray(value)) {
    throw new Error("Invalid Toplo restoration reports");
  }
  const reports = value.map((record) => {
    const effectiveDate = validateHeatingDate(record?.effectiveDate);
    const articleDate = validateHeatingDate(record.articleDate);
    if (effectiveDate > articleDate) {
      throw new Error("Restoration date follows publication date");
    }
    return {
      effectiveDate, articleDate,
      observedAt: validateHeatingTimestamp(record.observedAt),
      sourceUrl: publisherUrl(record.sourceUrl, NEWS_SOURCE),
      imageUrl: publisherUrl(record.imageUrl, NEWS_SOURCE),
      ...counts(record, RESTORATION_COUNTS),
    };
  });
  return reports.sort((left, right) => {
    return right.effectiveDate.localeCompare(left.effectiveDate)
      || right.articleDate.localeCompare(left.articleDate)
      || left.imageUrl.localeCompare(right.imageUrl);
  });
}

function restorationRows({ summary, members }) {
  if (summary.payload.articleDate !== summary.reportDate || !Array.isArray(summary.payload.images)) {
    throw new Error("Invalid Toplo article capture");
  }
  const rows = [];
  for (const member of members) {
    const payload = member.payload;
    if (member.sourceUrl !== summary.sourceUrl || payload.articleDate !== summary.reportDate) {
      throw new Error("Unexpected Toplo article member");
    }
    if (payload.kind !== "restoration-summary") {
      continue;
    }
    const image = summary.payload.images.find((item) => {
      return item.imageUrl === payload.imageUrl && item.imageSha256 === payload.imageSha256
        && Array.isArray(item.memberIds) && item.memberIds.includes(member.id);
    });
    if (!image || !isObject(payload.summary) || member.reportDate !== payload.effectiveDate) {
      throw new Error("Invalid Toplo restoration slide");
    }
    const metrics = counts(payload.summary, RESTORATION_COUNTS);
    if (Object.values(metrics).some((count) => count !== null)) {
      rows.push({
        ...metrics, effectiveDate: payload.effectiveDate, articleDate: payload.articleDate,
        observedAt: member.observedAt, sourceUrl: member.sourceUrl, imageUrl: payload.imageUrl,
      });
    }
  }
  return rows;
}

export async function fetchRestorations(apiOrigin, fetchJson) {
  const reader = reportReader(apiOrigin, fetchJson, NEWS_SOURCE, "slides");
  const isArticle = (row) => row.payload.kind === "article-capture";
  const latest = await reader.findSummary(isArticle);
  if (!latest) {
    return [];
  }
  const articles = [latest];
  let date = latest.reportDate;
  for (let offset = 1; offset < NEWS_DAYS; offset += 1) {
    date = previousDate(date);
    const article = await reader.findSummary(isArticle, date);
    if (article) {
      articles.push(article);
    }
  }
  // Searching earlier publication dates also reads effective-date records
  // referenced by the newer articles. Resolve remaining IDs only afterwards.
  const rows = [];
  for (const summary of articles) {
    const members = await reader.loadMembers(summary);
    rows.push(...restorationRows({ summary, members }));
  }
  return normalizeRestorations(rows);
}
