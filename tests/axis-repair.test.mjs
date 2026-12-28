import assert from "node:assert/strict";
import test from "node:test";
import { repairAxis } from "../lib/axis-repair.ts";

// Trusted regression fixture only. The production adapter never imports source.
const preamble = `
export const calls = [];
export let placements = 0;
function addRandom(board) { placements++; return board; }
function slideRow(row) {
  calls.push(row.slice());
  const values = row.filter(Boolean);
  const merged = [];
  let gained = 0;
  for (let i = 0; i < values.length; i++) {
    let n = values[i];
    if (n === values[i + 1]) { n *= 2; gained += n; i++; }
    merged.push(n);
  }
  while (merged.length < row.length) merged.push(0);
  return { row: merged, gained };
}
`;

const adapter = `function move(board, dir) {
  let gained = 0;
  let changed = false;
  const next = board.map(row => row.slice());
  const rotate = b => b[0].map((_, c) => b.map(row => row[c]).reverse());
  const applyLeft = b => {
    let g = 0;
    let ch = false;
    const res = b.map(row => {
      const {row: nr, gained: rg} = slideRow(row);
      g += rg;
      if (nr.some((v, i) => v !== row[i])) ch = true;
      return nr;
    });
    return {board: res, gained: g, changed: ch};
  };
  let cur = next;
  const times = dir === 'left' ? 0 : dir === 'up' ? 1 : dir === 'right' ? 2 : 3;
  for (let t = 0; t < times; t++) { cur = rotate(cur); }
  const r = applyLeft(cur);
  gained = r.gained;
  changed = r.changed;
  cur = r.board;
`;
const loop = "  for (let t = 0; t < times; t++) cur = rotate(cur);\n";
const tail = "  return { board: cur, gained, changed };\n}";
const fixture = preamble + "export " + adapter + loop + tail;
const path = "src/domain/motion.js";
let serial = 0;
async function loadFixture(source = fixture) {
  const before = Object.freeze({ [path]: source });
  const after = repairAxis(before);
  assert.notEqual(after, before);
  assert.equal(before[path], source);
  const url = "data:text/javascript;base64," + Buffer.from(after[path]).toString("base64");
  return import(url + "#" + serial++);
}

test("vertical moves stay in the original columns, including empty columns", async () => {
  const { move, calls } = await loadFixture();
  const board = [
    [0, 2, 0, 8],
    [0, 0, 0, 8],
    [0, 2, 4, 2],
    [0, 4, 0, 0],
  ];
  const original = structuredClone(board);
  assert.deepEqual(move(board, "up"), {
    board: [
      [0, 4, 4, 16],
      [0, 4, 0, 2],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    gained: 20,
    changed: true,
  });
  assert.deepEqual(move(board, "down"), {
    board: [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 4, 0, 16],
      [0, 4, 4, 2],
    ],
    gained: 20,
    changed: true,
  });
  assert.deepEqual(calls, [
    [0, 0, 0, 0],
    [2, 0, 2, 4],
    [0, 0, 4, 0],
    [8, 8, 2, 0],
    [0, 0, 0, 0],
    [4, 2, 0, 2],
    [0, 4, 0, 0],
    [0, 2, 8, 8],
  ]);
  assert.deepEqual(board, original);
});

test("left and right each invoke the existing reducer exactly once per row", async () => {
  const { move, calls } = await loadFixture();
  const board = [
    [2, 2, 4, 0],
    [2, 2, 2, 2],
    [0, 4, 4, 4],
  ];
  assert.deepEqual(move(board, "left"), {
    board: [
      [4, 4, 0, 0],
      [4, 4, 0, 0],
      [8, 4, 0, 0],
    ],
    gained: 20,
    changed: true,
  });
  assert.deepEqual(move(board, "right"), {
    board: [
      [0, 0, 4, 4],
      [0, 0, 4, 4],
      [0, 0, 4, 8],
    ],
    gained: 20,
    changed: true,
  });
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[3], [0, 4, 2, 2]);
});

test("blocked moves and plain shifts retain the API and independent placement policy", async () => {
  const extra = "  if (changed) cur = addRandom(cur);\n";
  const model = await loadFixture(fixture.replace(tail, extra + tail));
  const blocked = [
    [2, 4],
    [4, 2],
  ];
  for (const dir of ["up", "down", "left", "right"]) {
    const result = model.move(blocked, dir);
    assert.deepEqual(result, { board: blocked, gained: 0, changed: false });
    assert.notEqual(result.board[0], blocked[0]);
  }
  assert.deepEqual(
    model.move(
      [
        [0, 2],
        [0, 0],
      ],
      "unknown",
    ),
    {
      board: [
        [0, 2],
        [0, 0],
      ],
      gained: 0,
      changed: false,
    },
  );
  assert.equal(model.placements, 0);
  assert.deepEqual(
    model.move(
      [
        [0, 2],
        [0, 0],
      ],
      "down",
    ),
    {
      board: [
        [0, 0],
        [0, 2],
      ],
      gained: 0,
      changed: true,
    },
  );
  assert.equal(model.placements, 1);
});

test("JSX and neighboring declarations are preserved and repair is idempotent", () => {
  const filename = "src/App.jsx";
  const before =
    "import React from 'react';\nexport default function App() {\n" +
    preamble.replaceAll("export ", "");
  const after = "\nreturn <article>{move.name}</article>;\n}";
  for (const suffix of [
    loop,
    loop.replace("< times", "< (4 - times) % 4"),
    loop.replace("< times", "< 4 - times"),
    loop.replace("0; t < times", "times; t < 4"),
    "",
  ]) {
    const files = {
      [filename]: before + adapter + suffix + tail + after,
      "src/styles.css": "div{}",
    };
    const result = repairAxis(files);
    assert.notEqual(result, files);
    assert.ok(result[filename].startsWith(before + adapter.split("const rotate")[0]));
    assert.ok(result[filename].endsWith(tail + after));
    assert.equal(result["src/styles.css"], files["src/styles.css"]);
    assert.equal(repairAxis(result), result);
  }
});

test("do not rewrite unrelated, ambiguous, already corrected or incomplete code", () => {
  for (const text of [
    fixture.replace("'up' ? 1", "'up' ? 3").replace("'right' ? 2 : 3", "'right' ? 2 : 1"),
    fixture.replace(".reverse()", ""),
    fixture.replace("function move(", "function another("),
    fixture.replace("g += rg", "g += rg * 2"),
    fixture.replace("return { board: cur", "return { board: next"),
    fixture.replace(
      loop,
      "  for (let t = 0; t < times; t++) { cur = rotate(cur); addRandom(cur); }\n",
    ),
    fixture.replace(tail, "  console.log(r);\n" + tail),
    fixture.slice(0, -3),
    "/*" + fixture + "*/",
    "const sample = " + JSON.stringify(fixture),
  ]) {
    const files = { [path]: text };
    assert.equal(repairAxis(files), files);
  }
  const twins = { [path]: fixture, "src/other.js": fixture };
  assert.equal(repairAxis(twins), twins);
});
