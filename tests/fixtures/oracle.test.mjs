import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const load = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const { assertions } = load("acceptance.json");
const data = {
  a: load("requests-a.json"),
  b: load("requests-b.json"),
  c: load("requests-c.json"),
  empty: [],
};

// Independent fixture check. Never import logic from the generated application.
function observe({ fixture, service, deduplicate }, fault) {
  let rows = data[fixture].filter((row) => service === "*" || row.service === service);
  if (deduplicate) {
    const latest = new Map();
    for (const row of rows) {
      const key = fault === "idOnly" ? row.requestId : JSON.stringify([row.service, row.requestId]);
      const prev = latest.get(key);
      if (
        !prev ||
        fault === "inputOrder" ||
        Date.parse(row.at) > Date.parse(prev.at) ||
        (fault !== "firstTie" && Date.parse(row.at) === Date.parse(prev.at))
      ) {
        latest.set(key, row);
      }
    }
    rows = [...latest.values()];
  }
  const failedIds = rows
    .filter((row) => row.status >= 500 && row.status < 600)
    .map((row) => row.requestId)
    .sort();
  return {
    total: rows.length,
    failures: failedIds.length,
    rate: rows.length ? ((100 * failedIds.length) / rows.length).toFixed(1) + "%" : "—",
    failedIds,
  };
}

for (const { fixture, service, deduplicate, ...expected } of assertions) {
  test([fixture, service, deduplicate ? "latest" : "raw"].join(" / "), () => {
    assert.deepEqual(observe({ fixture, service, deduplicate }), expected);
  });
}
test("Negative control catches both out-of-order deduplication mistakes", () => {
  const wrong = assertions.filter((c) => observe(c, "inputOrder").rate !== c.rate);
  assert.deepEqual(
    wrong.map((c) => [c.fixture, c.service]),
    [
      ["b", "*"],
      ["b", "checkout"],
    ],
  );
});
test("C detects cross-service merging and incorrect timestamp ties", () => {
  for (const fault of ["idOnly", "firstTie"]) {
    const wrong = assertions.filter((c) => observe(c, fault).rate !== c.rate);
    assert.deepEqual(
      wrong.map((c) => c.fixture),
      ["c"],
      fault,
    );
  }
});
