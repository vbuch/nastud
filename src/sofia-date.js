export const SOFIA_TIME_ZONE = "Europe/Sofia";

const dayPartsFormatter = new Intl.DateTimeFormat("en", {
  timeZone: SOFIA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getSofiaDateKey(value) {
  const parts = dayPartsFormatter.formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map((part) => {
    return [part.type, part.value];
  }));
  return fields.year + "-" + fields.month + "-" + fields.day;
}
