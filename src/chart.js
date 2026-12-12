const DAY_MILLISECONDS = 86_400_000;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

export function makeTimelinePath(points, yField = "y") {
  let path = "";
  let previous = null;
  for (const point of points) {
    const y = point[yField];
    if (!Number.isFinite(y)) {
      previous = null;
      continue;
    }
    const command = !previous || point.timestamp - previous.timestamp > DAY_MILLISECONDS * 1.1 ? "M" : "L";
    path += command + point.x + "," + y + " ";
    previous = point;
  }
  return path.trim();
}

export function svgElement(name, attributes, text) {
  const element = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) {
    element.setAttribute(attribute, String(value));
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

export function makeCountAxis(values) {
  if (!values.length) {
    return null;
  }
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = Math.max(4, maximum - minimum);
  const rawStep = span / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const fraction = rawStep / magnitude;
  let rounded = 10;
  for (const candidate of [1, 2, 5, 10]) {
    if (fraction <= candidate) {
      rounded = candidate;
      break;
    }
  }
  const step = Math.max(1, rounded * magnitude);
  const low = Math.max(0, Math.floor((minimum - step * 0.3) / step) * step);
  const high = Math.max(low + step * 2, Math.ceil((maximum + step * 0.3) / step) * step);
  const ticks = [];
  for (let value = low; value <= high + step * 0.01; value += step) {
    ticks.push(Math.round(value));
  }
  return { low, high, ticks };
}
