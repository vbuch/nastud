const DAY_MILLISECONDS = 86_400_000;
export const STATION_HISTORY_DAYS = 30;

export function validateHeatingDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) {
    throw new Error("Invalid heating report date");
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid heating report date");
  }
  return value;
}

export function validateHeatingTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value))) {
    throw new Error("Invalid heating observation time");
  }
  validateHeatingDate(value.slice(0, 10));
  return value;
}

export function normalizeStationSeries(value) {
  if (value == null) {
    return null;
  }
  if (!Array.isArray(value.daily) || value.daily.length > STATION_HISTORY_DAYS) {
    throw new Error("Invalid municipal station series");
  }
  const reportDate = validateHeatingDate(value.reportDate);
  const observedAt = validateHeatingTimestamp(value.observedAt);
  const sourceUrl = new URL(value.sourceUrl);
  if (sourceUrl.origin !== "https://toplo.sofia.bg" || sourceUrl.username || sourceUrl.password) {
    throw new Error("Unexpected municipal station series source");
  }
  const sourceReadAt = value.sourceReadAt == null ? null : validateHeatingTimestamp(value.sourceReadAt);
  if (sourceReadAt !== null && Date.parse(sourceReadAt) > Date.parse(observedAt)) {
    throw new Error("Invalid municipal station source read time");
  }
  const firstDay = Date.parse(reportDate) - (STATION_HISTORY_DAYS - 1) * DAY_MILLISECONDS;
  let previousDate = "";
  const daily = value.daily.map((row) => {
    const date = validateHeatingDate(row?.date);
    if (date <= previousDate || date > reportDate || Date.parse(date) < firstDay) {
      throw new Error("Invalid municipal station observation date");
    }
    if (row.without !== null && (!Number.isSafeInteger(row.without) || row.without < 0)) {
      throw new Error("Invalid count of stations without heating");
    }
    previousDate = date;
    return { date, without: row.without };
  });
  return {
    reportDate,
    sourceUrl: sourceUrl.href,
    observedAt,
    sourceReadAt,
    daily,
  };
}
