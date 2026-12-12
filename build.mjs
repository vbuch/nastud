import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { escapeHtml, normalizeTimeline, presentation, serializeData, sofiaDate } from "./data.mjs";
import { formatListingChanges, formatListingChangesDetails } from "./src/app.js";
import { renderShareImage } from "./share-image.mjs";
import { normalizeIncidents } from "./src/incidents.js";
import { fetchWeather } from "./weather.mjs";
import { buildIncidentPages } from "./incident-page.mjs";
import { getDailyHistoryDates, normalizeIncidentDailyHistory } from "./src/incident-daily.js";
import { normalizeIncidentChanges, getObservedListingChanges } from "./src/incident-changes.js";
import { renderHeatingPage, renderHeatingRedirect } from "./heating-page.mjs";
import { fetchRestorations, fetchStationHistory, normalizeRestorations, normalizeStationHistory } from "./heating-reports.mjs";
import { fetchMunicipalIncidents } from "./municipal-incidents.mjs";
import { normalizeMunicipalReports } from "./src/municipal.js";

const directory = dirname(fileURLToPath(import.meta.url));

async function fetchApiJson(url, apiKey, label, { allowDailyGap = false, retryRateLimit = false } = {}) {
  const target = new URL(url);
  if (target.protocol !== "https:" && !(target.protocol === "http:" && ["localhost", "127.0.0.1"].includes(target.hostname))) {
    throw new Error("The " + label + " API must use HTTPS");
  }
  if (target.username || target.password) {
    throw new Error("The API URL must not contain credentials");
  }
  if (!apiKey) {
    throw new Error("COUNTER_API_KEY is required to fetch the " + label);
  }
  function request() {
    return fetch(target, {
      headers: { "X-Api-Key": apiKey, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  }
  let response = await request();
  if (retryRateLimit && response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    if (Number.isInteger(seconds) && seconds >= 1 && seconds <= 60) {
      await response.body?.cancel();
      await delay(seconds * 1000);
      response = await request();
    }
  }
  if (!response.ok && !(allowDailyGap && response.status === 503)) {
    throw new Error(label + " API returned HTTP " + response.status);
  }
  if (Number(response.headers.get("content-length")) > 1_000_000) {
    throw new Error(label + " response exceeds the expected size");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > 1_000_000) {
        await reader.cancel();
        throw new Error(label + " response exceeds the expected size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!response.ok) {
    if (data.error === "No complete incident listing is available for the requested date") {
      return null;
    }
    throw new Error(label + " API returned HTTP " + response.status);
  }
  return data;
}

export function fetchTimeline(url, apiKey) {
  return fetchApiJson(url, apiKey, "timeline");
}

export function getIncidentsUrl(timelineUrl) {
  const target = new URL(timelineUrl);
  if (!target.pathname.endsWith("/sources/toplo-bg/timeline")) {
    throw new Error("The timeline URL must identify the Toplo source timeline");
  }
  target.pathname = target.pathname.replace(/\/timeline$/, "/incidents");
  target.search = "";
  target.hash = "";
  return target.href;
}

export async function fetchIncidents(timelineUrl, apiKey) {
  return normalizeIncidents(await fetchApiJson(getIncidentsUrl(timelineUrl), apiKey, "incidents"));
}

export async function fetchHeatingData(timelineUrl, apiKey, incidents) {
  const { origin } = new URL(getIncidentsUrl(timelineUrl));
  function readReport(url) {
    if (new URL(url).origin !== origin) {
      throw new Error("Heating requests must use the configured API origin");
    }
    return fetchApiJson(url, apiKey, "heating reports", { retryRateLimit: true });
  }
  const stationHistory = await fetchStationHistory(origin, readReport);
  const restorations = await fetchRestorations(origin, readReport);
  const municipalReports = await fetchMunicipalIncidents(timelineUrl, incidents, readReport);
  return { stationHistory, restorations, municipalReports };
}

export async function fetchIncidentChanges(timelineUrl, apiKey, snapshot) {
  const url = new URL(getIncidentsUrl(timelineUrl));
  url.pathname = url.pathname.replace(/\/incidents$/, "/incident-changes");
  const date = sofiaDate(snapshot.observedAt);
  url.searchParams.set("date", date);
  const changes = normalizeIncidentChanges(await fetchApiJson(url, apiKey, "incident changes"));
  if (!changes || changes.date !== date) {
    throw new Error("Incident changes must match the requested Sofia date");
  }
  return changes;
}

export async function fetchIncidentDailyHistory(timelineUrl, apiKey, snapshot) {
  const current = normalizeIncidents(snapshot);
  const dates = getDailyHistoryDates(current.observedAt);
  const daily = [];
  for (const date of dates) {
    let capture = current;
    if (date !== dates.at(-1)) {
      const url = new URL(getIncidentsUrl(timelineUrl));
      url.searchParams.set("date", date);
      capture = await fetchApiJson(url, apiKey, "daily incidents", { allowDailyGap: true });
    }
    daily.push({ date, snapshot: capture });
  }
  return normalizeIncidentDailyHistory({
    sourceType: current.sourceType,
    locality: current.locality,
    startDate: dates[0],
    endDate: dates.at(-1),
    daily,
  });
}

export async function buildSite({
  data,
  incidents = null,
  incidentDaily = null,
  incidentChanges = null,
  heating = null,
  weather,
  fetchWeatherHistory = false,
  outDirectory = resolve(directory, "dist"),
  siteUrl = "https://nastud.site/",
  requireCurrent = false,
  now = new Date(),
} = {}) {
  const canonical = new URL(siteUrl);
  if (canonical.protocol !== "https:" || canonical.username || canonical.password || canonical.search || canonical.hash) {
    throw new Error("The public site URL must be an HTTPS URL without credentials, query or fragment");
  }
  if (!canonical.pathname.endsWith("/")) {
    canonical.pathname += "/";
  }
  const incidentListing = incidents === null ? null : normalizeIncidents(incidents);
  const history = incidentDaily === null ? null : normalizeIncidentDailyHistory(incidentDaily);
  const historyEnd = history?.daily.at(-1)?.snapshot;
  if (history && (
    !incidentListing
    || history.endDate !== sofiaDate(incidentListing.observedAt)
    || historyEnd?.observedAt !== incidentListing.observedAt
    || JSON.stringify(historyEnd.incidents) !== JSON.stringify(incidentListing.incidents)
  )) {
    throw new Error("Daily incident history must end with the current complete capture");
  }
  const crisisUrl = new URL("kriza/", canonical).href;
  if (heating !== null && (typeof heating !== "object" || Array.isArray(heating))) {
    throw new Error("Invalid heating report data");
  }
  const stationHistory = normalizeStationHistory(heating?.stationHistory ?? null);
  const restorations = normalizeRestorations(heating?.restorations ?? []);
  if (heating?.municipalReports !== undefined) {
    if (!Array.isArray(heating.municipalReports)) {
      throw new Error("Invalid municipal incident reports");
    }
    if (!incidentListing && heating.municipalReports.length > 0) {
      throw new Error("Municipal incident reports require a current incident listing");
    }
    if (incidentListing) {
      incidentListing.municipalReports = normalizeMunicipalReports(heating.municipalReports, incidentListing);
    }
  }
  const timelineInput = data ?? {
    sourceType: "toplo-bg",
    locality: "bg.sofia",
    current: null,
    daily: [],
    comparison: null,
  };
  const timeline = normalizeTimeline({
    ...timelineInput,
    weather: weather === undefined ? timelineInput.weather : weather,
    stations: heating?.stationHistory === undefined ? timelineInput.stations : stationHistory,
    current: incidentListing
      ? { count: incidentListing.count, observedAt: incidentListing.observedAt }
      : timelineInput.current,
  });
  timeline.incidentChanges = normalizeIncidentChanges(incidentChanges);
  timeline.listingChanges = getObservedListingChanges(timeline.incidentChanges, timeline.current, timeline.comparison);
  if (requireCurrent && !timeline.current) {
    throw new Error("A current snapshot is required before publishing");
  }
  const today = sofiaDate(now);
  if (timeline.weather?.daily.some((day) => {
    return day.date >= today && day.meanC !== null;
  })) {
    throw new Error("Weather daily means must be from completed Sofia days");
  }
  if (fetchWeatherHistory) {
    try {
      timeline.weather = await fetchWeather(timeline, { now });
    } catch {
      timeline.weather = null;
      console.warn("Temperature history unavailable. Building the incident timeline with no temperature data.");
    }
  }
  const values = presentation(timeline, now);
  const image = renderShareImage(timeline, { now });
  const imageHash = createHash("sha256").update(image).digest("hex").slice(0, 12);
  const imageName = "share.png";
  const shareUrl = new URL(imageName, canonical);
  shareUrl.searchParams.set("v", imageHash);
  const imageUrl = shareUrl.href;
  const tokens = {
    COUNT: escapeHtml(values.count),
    OBSERVED_LABEL: escapeHtml(values.observedLabel),
    CURRENT_DATETIME: escapeHtml(values.currentDatetime),
    COMPARISON: escapeHtml(values.comparison),
    LISTING_CHANGES_HIDDEN: timeline.incidentChanges ? "" : "hidden",
    LISTING_CHANGES: escapeHtml(formatListingChanges(timeline.listingChanges, timeline.incidentChanges)),
    LISTING_CHANGES_DETAILS: escapeHtml(formatListingChangesDetails(timeline, now)),
    DATA_NOTICE: escapeHtml(values.notice),
    META_TITLE: escapeHtml(values.title),
    META_DESCRIPTION: escapeHtml(values.description),
    SOCIAL_TITLE: "Аварии, ремонти и зони на Топлофикация | На студ",
    SOCIAL_DESCRIPTION: "Последният публикуван брой и дневната история на авариите, ремонтите и зоните без или с нарушено топлоподаване. С данни от OboApp.",
    CANONICAL_URL: escapeHtml(canonical.href),
    OG_IMAGE_URL: escapeHtml(imageUrl),
    INITIAL_DATA: serializeData(timeline),
    INITIAL_INCIDENTS: serializeData(incidentListing),
  };
  const template = await readFile(resolve(directory, "src/index.html"), "utf8");
  const html = template.replace(/\{\{([A-Z_]+)\}\}/g, (match, name) => {
    if (!(name in tokens)) {
      throw new Error("Unknown page template token: " + name);
    }
    return tokens[name];
  });
  if (html.includes("{{")) {
    throw new Error("Unresolved page template token");
  }
  await mkdir(outDirectory, { recursive: true });
  await cp(resolve(directory, "src"), outDirectory, {
    recursive: true,
    filter: (source) => {
      return source !== resolve(directory, "src/incident.html");
    },
  });
  await cp(resolve(directory, "assets"), resolve(outDirectory, "assets"), { recursive: true });
  const incidentPages = await buildIncidentPages({ snapshot: incidentListing, history, canonical, outDirectory, now });
  await Promise.all([
    mkdir(resolve(outDirectory, "kriza"), { recursive: true }),
    mkdir(resolve(outDirectory, "heating"), { recursive: true }),
  ]);
  const sitemapUrls = [canonical.href, crisisUrl, ...incidentPages].map((url) => {
    return "<url><loc>" + escapeHtml(url) + "</loc></url>";
  }).join("");
  await Promise.all([
    writeFile(resolve(outDirectory, "index.html"), html),
    writeFile(resolve(outDirectory, "kriza/index.html"), renderHeatingPage({ stationHistory, restorations, canonicalUrl: crisisUrl })),
    writeFile(resolve(outDirectory, "heating/index.html"), renderHeatingRedirect(crisisUrl)),
    writeFile(resolve(outDirectory, "timeline.json"), JSON.stringify(timeline)),
    writeFile(resolve(outDirectory, "incidents.json"), JSON.stringify(incidentListing)),
    writeFile(resolve(outDirectory, "incident-daily.json"), JSON.stringify(history)),
    writeFile(resolve(outDirectory, imageName), image),
    writeFile(resolve(outDirectory, "share-square.png"), renderShareImage(timeline, { height: 1200, now })),
    writeFile(resolve(outDirectory, ".nojekyll"), ""),
    writeFile(resolve(outDirectory, "CNAME"), canonical.hostname + "\n"),
    writeFile(resolve(outDirectory, "robots.txt"), "User-agent: *\nAllow: /\nSitemap: " + new URL("sitemap.xml", canonical).href + "\n"),
    writeFile(resolve(outDirectory, "sitemap.xml"), '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + sitemapUrls + "</urlset>"),
  ]);
  console.log("Counter built with " + timeline.daily.length + " daily points.");
  return { timeline, incidents: incidentListing, incidentDaily: history, values, html, imageName, outDirectory };
}

async function main() {
  const { values } = parseArgs({
    options: {
      data: { type: "string" },
      incidents: { type: "string" },
      "incident-daily": { type: "string" },
      "incident-changes": { type: "string" },
      weather: { type: "string" },
      heating: { type: "string" },
      out: { type: "string" },
      "site-url": { type: "string" },
      fetch: { type: "boolean" },
      "require-current": { type: "boolean" },
    },
  });
  let data;
  let incidents = null;
  let incidentDaily = null;
  let incidentChanges = null;
  if (values.data) {
    data = JSON.parse(await readFile(resolve(values.data), "utf8"));
  } else if (values.fetch) {
    if (!process.env.COUNTER_TIMELINE_URL) {
      throw new Error("COUNTER_TIMELINE_URL is required");
    }
    data = await fetchTimeline(process.env.COUNTER_TIMELINE_URL, process.env.COUNTER_API_KEY);
    incidents = await fetchIncidents(process.env.COUNTER_TIMELINE_URL, process.env.COUNTER_API_KEY);
  }
  if (values.incidents) {
    incidents = JSON.parse(await readFile(resolve(values.incidents), "utf8"));
  }
  if (values["incident-changes"]) {
    incidentChanges = JSON.parse(await readFile(resolve(values["incident-changes"]), "utf8"));
  } else if (values.fetch && !values.data) {
    incidentChanges = await fetchIncidentChanges(process.env.COUNTER_TIMELINE_URL, process.env.COUNTER_API_KEY, incidents);
  }
  if (values["incident-daily"]) {
    incidentDaily = JSON.parse(await readFile(resolve(values["incident-daily"]), "utf8"));
  } else if (values.fetch && !values.data) {
    incidentDaily = await fetchIncidentDailyHistory(process.env.COUNTER_TIMELINE_URL, process.env.COUNTER_API_KEY, incidents);
  }
  const weather = values.weather
    ? JSON.parse(await readFile(resolve(values.weather), "utf8"))
    : undefined;
  let heating = null;
  if (values.heating) {
    heating = JSON.parse(await readFile(resolve(values.heating), "utf8"));
  } else if (values.fetch && !values.data) {
    heating = await fetchHeatingData(process.env.COUNTER_TIMELINE_URL, process.env.COUNTER_API_KEY, incidents);
  }
  await buildSite({
    data,
    incidents,
    incidentDaily,
    incidentChanges,
    heating,
    weather,
    fetchWeatherHistory: Boolean(values.fetch && !values.data && !values.weather),
    outDirectory: values.out ? resolve(values.out) : undefined,
    siteUrl: values["site-url"],
    requireCurrent: values["require-current"],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
