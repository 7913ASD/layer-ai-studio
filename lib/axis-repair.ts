import jsx from "acorn-jsx";
import { Parser, type FunctionDeclaration, type Node } from "acorn";

const parser = Parser.extend(jsx());
const parse = (source: string) => parser.parse(source, { ecmaVersion: 2022, sourceType: "module" });

// Match the known clockwise-to-left adapter structurally. In particular, a
// counterclockwise rotation or a different direction table must not match.
// Ignore source locations, quote choice and braces around a single expression.
function shape(tree: unknown) {
  return JSON.stringify(tree, function (key, value) {
    if (key === "start" || key === "end" || key === "raw") return undefined;
    const branch =
      (key === "body" && this.type === "ForStatement") ||
      (key === "consequent" && this.type === "IfStatement");
    if (branch && value?.type === "BlockStatement" && value.body.length === 1) return value.body[0];
    return value;
  });
}

const adapter = parse(`
  let gained = 0;
  let changed = false;
  const next = board.map((row) => row.slice());
  const rotate = (b) => b[0].map((_, c) => b.map((row) => row[c]).reverse());
  const applyLeft = (b) => {
    let g = 0;
    let ch = false;
    const res = b.map((row) => {
      const { row: nr, gained: rg } = slideRow(row);
      g += rg;
      if (nr.some((v, i) => v !== row[i])) ch = true;
      return nr;
    });
    return { board: res, gained: g, changed: ch };
  };
  let cur = next;
  const times = dir === "left" ? 0 : dir === "up" ? 1 : dir === "right" ? 2 : 3;
  for (let t = 0; t < times; t++) cur = rotate(cur);
  const r = applyLeft(cur);
  gained = r.gained;
  changed = r.changed;
  cur = r.board;
`).body.map(shape);

const rotations = new Set(
  ["0; t < times", "0; t < 4 - times", "0; t < (4 - times) % 4", "times; t < 4"].map((test) =>
    shape(parse("for (let t = " + test + "; t++) cur = rotate(cur);").body[0]),
  ),
);

// Read each line in the requested direction and write it through the same
// coordinates. The existing slideRow remains solely responsible for merging.
const replacement = `let cur = next;
{
  const vertical = dir === "up" || dir === "down";
  const reverse = dir === "right" || dir === "down";
  const height = board.length;
  const width = board[0]?.length ?? 0;
  const count = vertical ? width : dir === "left" || dir === "right" ? height : 0;
  const length = vertical ? height : width;
  for (let line = 0; line < count; line++) {
    const cells = Array.from({ length }, (_, i) => {
      const pos = reverse ? length - 1 - i : i;
      return vertical ? [pos, line] : [line, pos];
    });
    const result = slideRow(cells.map(([y, x]) => board[y][x]));
    gained += result.gained;
    cells.forEach(([y, x], i) => {
      if (result.row[i] !== board[y][x]) changed = true;
      cur[y][x] = result.row[i];
    });
  }
}`;

function* nodes(roots: Node[]) {
  const queue = [...roots];
  while (queue.length) {
    const node = queue.pop()!;
    yield node;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) queue.push(child);
      } else if (value?.type) queue.push(value);
    }
  }
}

function match(fn: FunctionDeclaration) {
  if (
    fn.id?.name !== "move" ||
    fn.async ||
    fn.generator ||
    fn.params.length !== 2 ||
    !fn.params.every((p, i) => p.type === "Identifier" && p.name === ["board", "dir"][i])
  )
    return;
  const body = fn.body.body;
  if (!adapter.every((expected, i) => shape(body[i]) === expected)) return;
  let end = adapter.length;
  if (rotations.has(shape(body[end]))) end++;
  // Preserve the caller's return and any separate random placement. Bail out
  // on unknown tail logic that depends on a local this edit would remove.
  const last = body.at(-1);
  if (last?.type !== "ReturnStatement" || last.argument?.type !== "ObjectExpression") return;
  const fields = new Map<string, Node>();
  for (const prop of last.argument.properties) {
    if (prop.type !== "Property" || prop.computed || prop.key.type !== "Identifier") return;
    fields.set(prop.key.name, prop.value);
  }
  const board = fields.get("board");
  if (!board || !fields.has("gained") || !fields.has("changed")) return;
  for (const node of nodes(body.slice(end))) {
    if (node.type !== "Identifier" || !("name" in node)) continue;
    if (["rotate", "applyLeft", "times", "r"].includes(String(node.name))) return;
  }
  for (const node of nodes([board])) {
    if (node.type === "Identifier" && "name" in node && node.name === "cur")
      return { start: body[3].start, end: body[end - 1].end };
  }
}

// Parse only. Never evaluate a project's source in the host process.
export function repairAxis(files: Record<string, string>): Record<string, string> {
  let hit: { path: string; start: number; end: number } | undefined;
  for (const [path, text] of Object.entries(files)) {
    if (!/\.jsx?$/.test(path) || !text.includes("slideRow") || !text.includes("applyLeft"))
      continue;
    try {
      for (const node of nodes([parse(text)])) {
        if (node.type !== "FunctionDeclaration") continue;
        const span = match(node as FunctionDeclaration);
        if (!span) continue;
        if (hit) return files;
        hit = { path, ...span };
      }
    } catch {
      return files;
    }
  }
  if (!hit) return files;
  const { path, start, end } = hit;
  const text = files[path];
  const indent = text.slice(text.lastIndexOf("\n", start - 1) + 1, start).match(/^\s*/)?.[0] ?? "";
  const fixed =
    text.slice(0, start) + replacement.replaceAll("\n", "\n" + indent) + text.slice(end);
  return { ...files, [path]: fixed };
}
