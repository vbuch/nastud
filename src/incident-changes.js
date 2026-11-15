const REASONS = new Set([
  "missing_baseline", "missing_end", "missing_incident_details",
  "capture_limit_exceeded", "missing_history",
]);
const sofiaFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit",
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isTimestamp(value) {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function isDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !value.startsWith("0000-") && Number.isFinite(Date.parse(value + "T12:00:00Z"))
    && new Date(value + "T12:00:00Z").toISOString().slice(0, 10) === value;
}

function observation(value, date) {
  if (value === null) {
    return null;
  }
  if (!isRecord(value) || !isCount(value.count) || !isTimestamp(value.observedAt)
    || sofiaFormatter.format(new Date(value.observedAt)) !== date) {
    throw new Error("Invalid incident changes observation");
  }
  return { count: value.count, observedAt: value.observedAt };
}

export function normalizeIncidentChanges(value) {
  if (value === null) {
    return null;
  }
  if (!isRecord(value) || value.sourceType !== "toplo-bg" || value.locality !== "bg.sofia"
    || !isDate(value.date) || !isDate(value.baselineDate)
    || new Date(Date.parse(value.date + "T12:00:00Z") - 86400000).toISOString().slice(0, 10) !== value.baselineDate) {
    throw new Error("Invalid incident changes interval");
  }
  const baseline = observation(value.baseline, value.baselineDate);
  const end = observation(value.end, value.date);
  const netChange = baseline && end ? end.count - baseline.count : null;
  const coverage = value.coverage;
  if (!isRecord(coverage) || !["observed", "unavailable"].includes(coverage.status)
    || !Array.isArray(coverage.reasons) || !coverage.reasons.every((reason) => {
      return REASONS.has(reason);
    })
    || !isCount(coverage.retainedCaptureCount) || !isCount(coverage.detailedCaptureCount)
    || coverage.detailedCaptureCount > coverage.retainedCaptureCount
    || !Number.isFinite(coverage.gapThresholdMinutes) || coverage.gapThresholdMinutes <= 0
    || !Array.isArray(coverage.gaps) || coverage.gaps.length > coverage.retainedCaptureCount
    || coverage.failedChecks !== "not_recorded" || coverage.continuity !== "unknown"
    || !(coverage.latestObservedAt === null || isTimestamp(coverage.latestObservedAt))
    || ![null, true, false].includes(coverage.stale)
    || (coverage.stale !== null && coverage.latestObservedAt === null)
    || !Number.isFinite(coverage.staleAfterMinutes) || coverage.staleAfterMinutes <= 0
    || value.netChange !== netChange) {
    throw new Error("Invalid incident changes coverage");
  }
  let previousGapEnd = -Infinity;
  const gaps = coverage.gaps.map((gap) => {
    if (!isRecord(gap) || !isTimestamp(gap.fromObservedAt) || !isTimestamp(gap.toObservedAt)
      || !Number.isFinite(gap.minutes) || gap.minutes <= coverage.gapThresholdMinutes
      || Math.abs((Date.parse(gap.toObservedAt) - Date.parse(gap.fromObservedAt)) / 60000 - gap.minutes) > 0.000001
      || Date.parse(gap.fromObservedAt) < previousGapEnd
      || (baseline && Date.parse(gap.fromObservedAt) < Date.parse(baseline.observedAt))
      || (end && Date.parse(gap.toObservedAt) > Date.parse(end.observedAt))) {
      throw new Error("Invalid incident changes gap");
    }
    previousGapEnd = Date.parse(gap.toObservedAt);
    return { fromObservedAt: gap.fromObservedAt, toObservedAt: gap.toObservedAt, minutes: gap.minutes };
  });
  let totals = null;
  if (coverage.status === "observed") {
    if (!baseline || !end || coverage.reasons.length !== 0
      || coverage.retainedCaptureCount < 2 || coverage.detailedCaptureCount !== coverage.retainedCaptureCount
      || !isRecord(value.totals) || !isCount(value.totals.added) || !isCount(value.totals.removed)
      || value.totals.added - value.totals.removed !== netChange) {
      throw new Error("Invalid observed incident changes");
    }
    totals = { added: value.totals.added, removed: value.totals.removed };
  } else if (value.totals !== null || coverage.reasons.length === 0) {
    throw new Error("Invalid unavailable incident changes");
  }
  return {
    sourceType: "toplo-bg", locality: "bg.sofia",
    sourceUrl: "https://toplo.bg/accidents-and-maintenance",
    date: value.date, baselineDate: value.baselineDate, baseline, end, netChange, totals,
    coverage: {
      status: coverage.status, reasons: [...coverage.reasons],
      retainedCaptureCount: coverage.retainedCaptureCount, detailedCaptureCount: coverage.detailedCaptureCount,
      gapThresholdMinutes: coverage.gapThresholdMinutes, gaps,
      failedChecks: coverage.failedChecks, continuity: coverage.continuity,
      latestObservedAt: coverage.latestObservedAt, stale: coverage.stale,
      staleAfterMinutes: coverage.staleAfterMinutes,
    },
  };
}

export function getObservedListingChanges(changes, current, comparison) {
  if (!changes?.totals || !current || !comparison
    || changes.end.count !== current.count
    || Date.parse(changes.end.observedAt) !== Date.parse(current.observedAt)
    || changes.baseline.count !== comparison.count
    || Date.parse(changes.baseline.observedAt) !== Date.parse(comparison.observedAt)
    || changes.baselineDate !== comparison.date) {
    return null;
  }
  return changes.totals;
}
