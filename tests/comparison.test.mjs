import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import {
  diffLines,
  fileTree,
  changes,
  versionTree,
  findCounterexample,
  teachingCode,
  expectedRate,
  rateCase,
  commonCases,
  probes,
} from "../lib/comparison.ts";
import { validateCode } from "../lib/preview.ts";
import { snapshot } from "./fixtures/react-project.mjs";
import { sourceFiles } from "../lib/project-files.ts";

test("line diff aligns repeated lines, marks edits, normalizes CRLF and preserves both inputs", () => {
  const before = "one\nsame\nsame\nold\nend";
  const after = "one\r\nsame\r\nnew\r\nend\r\n";
  const cases = [
    [before, after],
    ["", "new"],
    ["old", ""],
    ["", ""],
    ["\n", "\n\n"],
    ["a\nb\nc", "c\nb\na"],
    ["a\n".repeat(1400) + "x", "b\n".repeat(1400) + "x"],
  ];
  for (const [a, b] of cases) {
    const rows = diffLines(a, b);
    for (const [side, input] of [
      ["left", a],
      ["right", b],
    ]) {
      const selected = rows.filter((row) => row[side] !== undefined);
      assert.equal(selected.map((r) => r.text).join("\n"), input.replace(/\r\n/g, "\n"));
      assert.deepEqual(
        selected.map((r) => r[side]),
        selected.map((_, i) => i + 1),
      );
    }
  }
  const rest = { css: "body{}", js: "" };
  const diff = changes({ ...rest, html: before }, { ...rest, html: after });
  assert.deepEqual(
    diff.map((d) => [d.file, d.added, d.removed]),
    [
      ["html", 2, 2],
      ["css", 0, 0],
      ["js", 0, 0],
    ],
  );
});

test("history groups sibling branches by actual parent while retaining linear edits and missing ancestors", () => {
  const v = (seq, parent) => ({ seq, id: String(seq), parent: parent ? String(parent) : null });
  const versions = [v(7, 99), v(6, 2), v(5, 3), v(4, 2), v(3, 1), v(2, 1), v(1)];
  const tree = versionTree(versions);
  assert.deepEqual(
    tree.map((t) => [t.version.seq, t.depth]),
    [
      [1, 0],
      [2, 1],
      [4, 2],
      [6, 2],
      [3, 1],
      [5, 1],
      [7, 0],
    ],
  );
  assert.deepEqual(tree[2].rails, [0]);
  assert.deepEqual(tree[3].rails, [0]);
  assert.equal(versions[0].seq, 7);
});

test("shared replay keeps only supported controls, does not assume arbitrary app behavior", () => {
  const v1 = { scenario: "requests-v1" },
    v2 = { scenario: "requests-v2" },
    generic = { scenario: "generic" };
  assert.equal(commonCases(v1, v2, []).length, 1);
  assert.equal(commonCases(v2, v2, []).length, 2);
  assert.equal(commonCases(generic, generic, []).length, 0);
  const coffee = {
    html: ["plus", "coupon", "subtotal", "discount", "total"]
      .map((id) => 'data-testid="' + id + '"')
      .join(" "),
  };
  const sample = commonCases(generic, generic, [coffee, coffee])[0];
  assert.equal(sample.assertion.expected, "¥40");
  assert.deepEqual(
    sample.steps.map((s) => s.target.label),
    ["增加一杯", "使用优惠券"],
  );
  assert.equal(commonCases(generic, generic, [coffee, { html: "" }]).length, 0);
});

test("independent oracle checks ordering, service isolation, timestamp ties and the 5xx interval", () => {
  assert.deepEqual(
    probes.map((p) => expectedRate(p.rows)),
    ["0.0%", "0.0%", "33.3%", "50.0%", "50.0%"],
  );
  assert.equal(expectedRate([]), "—");
  assert.equal(rateCase([]).steps[0].kind, "check");
  for (const p of probes) assert.ok(JSON.stringify(p.rows).length <= 500);
});

const input = (recipe) => JSON.parse(recipe.steps.find((s) => s.kind === "input").value);
const observation = (actual, status = "pass") => ({
  actual,
  status,
  rule: "rate",
  source: "browser",
  durationMs: 1,
});
const noChange = () => {};

// Only run the fixed, authored teaching sample in an offline DOM double. Real
// project code is never executed in Node and never enters this test helper.
function simulateTeaching(recipe) {
  const controls = { logs: {}, apply: {}, dedup: {}, rate: {} };
  const document = { querySelector: (selector) => controls[selector.match(/"(.+?)"/)[1]] };
  runInNewContext(teachingCode.js, { document });
  for (const action of recipe.steps) {
    const el = document.querySelector(action.target.selector);
    if (action.kind === "input") el.value = action.value;
    if (action.kind === "click") el.onclick();
    if (action.kind === "check") {
      el.checked = action.checked;
      el.onchange();
    }
  }
  const actual = controls.rate.textContent;
  return observation(actual, actual === recipe.assertion.expected ? "pass" : "fail");
}

test("an actual last-row-wins sample shrinks to two reversed X events, after checking every shorter subset", async () => {
  assert.equal(validateCode(teachingCode)[0].status, "pass");
  const seen = [];
  const result = await findCounterexample(
    async (r) => simulateTeaching(r),
    (trial) => seen.push(trial),
    new AbortController().signal,
  );
  assert.equal(result.minimal, true);
  assert.deepEqual(seen, result.trials);
  assert.deepEqual(
    seen.slice(0, 6).map((t) => t.rows.length),
    [4, 0, 1, 1, 1, 1],
  );
  assert.deepEqual(
    result.witness.rows.map((r) => [r.requestId, r.status]),
    [
      ["X", 200],
      ["X", 503],
    ],
  );
  assert.equal(result.witness.check.expected, "0.0%");
  assert.equal(result.witness.check.actual, "100.0%");
});

test("clean runs do not invent counterexamples and missing controls never become rate failures", async () => {
  const good = await findCounterexample(
    async (r) => observation(r.assertion.expected),
    noChange,
    new AbortController().signal,
  );
  assert.equal(good.witness, undefined);
  assert.equal(good.trials.length, probes.length);
  assert.ok(good.trials.every((t) => t.check.status === "pass"));
  const missing = await findCounterexample(
    async () => observation("找不到唯一匹配的元素", "fail"),
    noChange,
    new AbortController().signal,
  );
  assert.equal(missing.witness, undefined);
  assert.ok(missing.trials.every((t) => t.check.status === "unknown"));
});

test("inconclusive reductions do not certify a minimum, and cancellation stops further replays", async () => {
  const outcome = await findCounterexample(
    async (r) => (input(r).length === 1 ? observation("未能连接", "unknown") : simulateTeaching(r)),
    noChange,
    new AbortController().signal,
  );
  assert.equal(outcome.witness.rows.length, 2);
  assert.equal(outcome.minimal, false);
  const controller = new AbortController();
  let runs = 0;
  await assert.rejects(
    findCounterexample(
      async (recipe) => {
        runs++;
        controller.abort();
        return simulateTeaching(recipe);
      },
      noChange,
      controller.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(runs, 1);
});

test("project tree preserves deeply nested files and duplicate basenames without touching the input", () => {
  const paths = Object.freeze([
    "src/App.jsx",
    "src/views/checkout/cards/price/rows/Item.jsx",
    "src/views/orders/Item.jsx",
    "index.html",
    "src/styles.css",
    "src/views/checkout/Chart.jsx",
  ]);
  const tree = fileTree(paths);
  assert.deepEqual(
    tree.map((node) => node.name),
    ["src", "index.html"],
  );
  assert.equal(tree[0].children[0].name, "views");
  function walk(nodes) {
    return nodes.flatMap((node) => (node.children ? walk(node.children) : node.path));
  }
  assert.deepEqual(walk(tree).sort(), [...paths].sort());
});

test("project diff distinguishes a moved component and a new library from the unchanged stylesheet", () => {
  const saved = snapshot();
  const files = sourceFiles(saved);
  const next = { html: "", css: "", js: "", files };
  files["src/App.jsx"] = files["src/App.jsx"].replace(
    "./components/View.jsx",
    "./routes/main/View.jsx",
  );
  files["src/routes/main/View.jsx"] =
    'import clsx from "clsx";\n' +
    files["src/components/View.jsx"].replace("<main>", '<main className={clsx("card")}>');
  delete files["src/components/View.jsx"];
  assert.equal(validateCode(next)[0].status, "pass");
  const diff = changes(saved, next);
  assert.equal(diff.find((f) => f.file === "src/components/View.jsx").kind, "deleted");
  assert.equal(diff.find((f) => f.file === "src/routes/main/View.jsx").kind, "added");
  assert.ok(
    diff
      .find((f) => f.file === "package.json")
      .rows.some((row) => !row.left && row.text.includes("clsx")),
  );
  assert.ok(diff.some((f) => f.file === "src/styles.css" && f.added === 0 && f.removed === 0));
  assert.equal(changes(next, saved).find((f) => f.file === "src/routes/main/View.jsx").kind, "deleted");
  assert.ok(changes(next, next).every((f) => f.added === 0 && f.removed === 0));
});

test("a legacy-to-flexible migration keeps CSS aligned and finds shared replay targets across files", () => {
  const html = '<button data-testid="plus"/><button data-testid="coupon"/>';
  const labels = '<b data-testid="subtotal"/><b data-testid="discount"/><b data-testid="total"/>';
  const before = { html: html + labels, css: "button { color: red; }", js: "" };
  const after = {
    html: "",
    css: "",
    js: "",
    files: {
      "src/App.jsx":
        'import React from "react"; import Totals from "./views/Totals.jsx"; export default function App(){return <main>' +
        html +
        "<Totals /></main>}",
      "src/views/Totals.jsx":
        'import React from "react"; export default function Totals(){return <div>' + labels + "</div>}",
      "src/styles.css": before.css,
    },
  };
  assert.equal(validateCode(after)[0].status, "pass");
  const diff = changes(before, after);
  assert.ok(diff.some((f) => f.file === "src/styles.css" && f.added === 0 && f.removed === 0));
  const generic = { scenario: "generic" };
  assert.equal(commonCases(generic, generic, [before, after])[0].id, "sample-coffee");
});
