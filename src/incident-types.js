const INCIDENT_TYPES = {
  accident: {
    label: "Авария",
    singular: "авария",
    plural: "аварии",
  },
  repair: {
    label: "Ремонт",
    singular: "ремонт",
    plural: "ремонта",
  },
  "disrupted-heat-supply-zone": {
    label: "Зона с нарушено топлоподаване",
    singular: "зона с нарушено топлоподаване",
    plural: "зони с нарушено топлоподаване",
  },
  "no-heat-supply-zone": {
    label: "Зона без топлоподаване",
    singular: "зона без топлоподаване",
    plural: "зони без топлоподаване",
  },
};

export function isIncidentType(type) {
  return typeof type === "string" && Object.hasOwn(INCIDENT_TYPES, type);
}

export function getIncidentTypeLabel(type) {
  if (!isIncidentType(type)) {
    throw new Error("Unknown incident type");
  }
  return INCIDENT_TYPES[type].label;
}

export function formatIncidentTypeCounts(incidents) {
  const counts = new Map(Object.keys(INCIDENT_TYPES).map((type) => {
    return [type, 0];
  }));
  for (const incident of incidents) {
    if (!isIncidentType(incident.type)) {
      throw new Error("Unknown incident type");
    }
    counts.set(incident.type, counts.get(incident.type) + 1);
  }
  return Object.entries(INCIDENT_TYPES).map(([type, labels]) => {
    const count = counts.get(type);
    return count + " " + (count === 1 ? labels.singular : labels.plural);
  }).join(" · ");
}
