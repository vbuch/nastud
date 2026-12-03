import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderIncidentShareImage } from "../share-image.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/incidents.json", import.meta.url), "utf8"));

test("pressure zone sharing images retain distinct types in landscape and square formats", () => {
  const incident = {
    ...fixture.incidents[0],
    name: "Зона около ул. Тест",
    estimatedEnd: null,
    firstEstimatedEnd: null,
  };
  const now = new Date("2026-11-11T15:00:00Z");
  for (const height of [630, 1200]) {
    const images = ["repair", "disrupted-heat-supply-zone", "no-heat-supply-zone"].map((type) => {
      const png = renderIncidentShareImage({ ...incident, type }, fixture, { position: 1, height, now });
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), height);
      return png;
    });

    assert.notDeepEqual(images[1], images[0]);
    assert.notDeepEqual(images[2], images[0]);
    assert.notDeepEqual(images[2], images[1]);
  }
});
