import { Parser } from "acorn";
import jsx from "acorn-jsx";
import type { ReactSource } from "./react-project";
import type { Edit } from "./studio-bridge";

const jsxParser = Parser.extend(jsx());

type Syntax = {
  type: string;
  start: number;
  end: number;
  value?: unknown;
  expression?: Syntax;
  children?: Syntax[];
  openingElement?: { name?: { name?: string } };
};
type Slot = { file: "view" | "app"; start: number; end: number; tag: string; text: string };

// A canvas is not a source file. Never serialize its DOM back to JSX.
// Only unambiguous literal children in a matching element are writable.
function slots(source: string, file: Slot["file"]): Slot[] {
  const queue: Syntax[] = [
    jsxParser.parse(source, { sourceType: "module", ecmaVersion: 2022 }) as Syntax,
  ];
  const result: Slot[] = [];
  while (queue.length) {
    const node = queue.pop()!;
    const tag = node.openingElement?.name?.name;
    if (node.type === "JSXElement" && tag) {
      for (const child of node.children ?? []) {
        const text =
          child.type === "JSXText"
            ? child.value
            : child.type === "JSXExpressionContainer" && child.expression?.type === "Literal"
              ? child.expression.value
              : undefined;
        if (typeof text === "string" && text.trim())
          result.push({ file, start: child.start, end: child.end, tag, text });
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

export function patchJSX(react: ReactSource, edits: Edit[]): ReactSource {
  const next = { ...react };
  const available = [...slots(react.app, "app"), ...slots(react.view, "view")];
  const changes = edits.map(({ target, text }) => {
    const matched = available.filter((item) => item.tag === target.tag && item.text === target.text);
    if (matched.length !== 1 || text === undefined || text.length > 500)
      throw Error("无法唯一定位静态 JSX 文案，请在源码中修改或使用对话。");
    // A string child preserves quotes, braces and angle brackets as plain text.
    const literal = JSON.stringify(text).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
    return { slot: matched[0], replacement: "{" + literal + "}" };
  });
  const seen = new Set<Slot>();
  for (const { slot, replacement } of changes.sort((a, b) => b.slot.start - a.slot.start)) {
    if (seen.has(slot)) throw Error("多个元素使用同一段 JSX，请在源码中修改。");
    seen.add(slot);
    const { file, start, end } = slot;
    next[file] = next[file].slice(0, start) + replacement + next[file].slice(end);
  }
  return next;
}
