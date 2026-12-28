import { Parser } from "acorn";
import jsx from "acorn-jsx";
import type { Edit, Selection } from "./studio-bridge";

const jsxParser = Parser.extend(jsx());

type Syntax = {
  type: string;
  start: number;
  end: number;
  value?: unknown;
  expression?: Syntax;
  children?: Syntax[];
  openingElement?: {
    name?: { name?: string };
    attributes?: { name?: { name?: string }; value?: Syntax }[];
  };
};
type Slot = {
  file: string;
  start: number;
  end: number;
  tag: string;
  text: string;
  anchors: string[];
};

function literal(node?: Syntax) {
  if (node?.type === "Literal") return node.value;
  if (node?.type === "JSXExpressionContainer" && node.expression?.type === "Literal")
    return node.expression.value;
}

// Match JSX's line folding, but keep spaces on the same line as a tag intact.
function jsxText(node: Syntax) {
  if (node.type !== "JSXText" || typeof node.value !== "string") return literal(node);
  const lines = node.value.replaceAll("\t", " ").split(/\r\n?|\n/);
  return lines
    .map((line, index) => {
      if (index) line = line.replace(/^ +/, "");
      if (index < lines.length - 1) line = line.replace(/ +$/, "");
      return line;
    })
    .filter(Boolean)
    .join(" ");
}

// A canvas is not a source file. Never serialize its DOM back to JSX.
// Only unambiguous literal children in a matching element are writable.
function slots(source: string, file: string): Slot[] {
  const queue: Syntax[] = [
    jsxParser.parse(source, { sourceType: "module", ecmaVersion: 2022 }) as Syntax,
  ];
  const result: Slot[] = [];
  while (queue.length) {
    const node = queue.pop()!;
    const tag = node.openingElement?.name?.name;
    if (node.type === "JSXElement" && typeof tag === "string" && /^[a-z]/.test(tag)) {
      const anchors: string[] = [];
      for (const attr of node.openingElement?.attributes ?? []) {
        const value = literal(attr.value);
        if (typeof value !== "string") continue;
        if (attr.name?.name === "id") anchors.push("#" + value);
        if (attr.name?.name === "data-testid") anchors.push('[data-testid="' + value + '"]');
      }
      for (const child of node.children ?? []) {
        const text = jsxText(child);
        if (typeof text === "string" && text.trim())
          result.push({ file, start: child.start, end: child.end, tag, text, anchors });
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) queue.push(child);
      } else if (value && typeof value === "object" && "type" in value) queue.push(value as Syntax);
    }
  }
  return result;
}

// v3 stored two JSX strings as "app" / "view". v4 uses paths at any depth.
// Parse once per editing session so clicking around doesn't repeatedly walk the project.
export function indexJSX(sources: Record<string, string>) {
  const available = Object.entries(sources)
    .filter(([file]) => file === "app" || file === "view" || file.endsWith(".jsx"))
    .flatMap(([file, source]) => slots(source, file));

  return (target: Selection) => {
    const direct = /^(?:#[\w-]+|\[data-testid="[\w-]+"\])$/.test(target.selector);
    const matches = available.filter(
      (slot) =>
        slot.tag === target.tag &&
        slot.text === target.text &&
        (!direct || slot.anchors.includes(target.selector)),
    );
    return matches.length === 1 ? matches[0] : undefined;
  };
}

export function patchJSX<T extends Record<string, string>>(sources: T, edits: Edit[]): T {
  const next = { ...sources };
  const writable: Record<string, string> = next;
  const find = indexJSX(sources);
  const changes = edits.map(({ target, text }) => {
    const slot = find(target);
    if (!slot || text === undefined || text.length > 500)
      throw Error("无法唯一定位静态 JSX 文案，请在源码中修改或使用对话。");
    // A string child preserves quotes, braces and angle brackets as plain text.
    const value = JSON.stringify(text).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
    return { slot, replacement: "{" + value + "}" };
  });
  const seen = new Set<Slot>();
  for (const { slot, replacement } of changes.sort((a, b) => b.slot.start - a.slot.start)) {
    if (seen.has(slot)) throw Error("多个元素使用同一段 JSX，请在源码中修改。");
    seen.add(slot);
    const { file, start, end } = slot;
    writable[file] = writable[file].slice(0, start) + replacement + writable[file].slice(end);
  }
  return next;
}
