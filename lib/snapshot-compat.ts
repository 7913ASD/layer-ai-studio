import { parse } from "acorn";
import { repairAxis } from "./axis-repair.ts";
import { assertSourceFiles } from "./file-policy.ts";
import type { AppCode } from "./preview";

// Older generations were instructed to replace persistent state with memory.
// Only adapt the recognized hook and preserve its original initializer and
// actions. Hand-written persistence and unrelated lists remain untouched.
function restoreTodoState(files: Record<string, string>) {
  const path = "src/hooks/usePersistentTodos.js";
  const source = files[path];
  const app = files["src/App.jsx"];
  if (
    !source ||
    !app ||
    !/\busePersistentTodos\s*\(\s*\)/.test(app) ||
    !/<TodoForm\s+onAdd\s*=\s*\{\s*addTodo\s*\}/.test(app) ||
    !app.includes("clearCompleted")
  )
    return files;
  let alreadyStored = false;
  const program = parse(source, {
    sourceType: "module",
    ecmaVersion: 2022,
    onToken(token) {
      if (
        ["localStorage", "indexedDB", "layerInitial", "useLayerSave"].includes(
          source.slice(token.start, token.end),
        )
      )
        alreadyStored = true;
    },
  });
  if (alreadyStored) return files;
  for (const node of program.body) {
    const fn =
      node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration"
        ? node.declaration
        : node;
    if (fn?.type !== "FunctionDeclaration" || fn.id?.name !== "usePersistentTodos") continue;
    for (const statement of fn.body.body) {
      if (statement.type !== "VariableDeclaration" || statement.declarations.length !== 1) continue;
      const { id, init } = statement.declarations[0];
      if (
        id.type !== "ArrayPattern" ||
        id.elements[0]?.type !== "Identifier" ||
        id.elements[0].name !== "todos" ||
        init?.type !== "CallExpression" ||
        !["useState", "React.useState"].includes(
          source.slice(init.callee.start, init.callee.end),
        ) ||
        init.arguments.length !== 1
      )
        continue;
      const arg = init.arguments[0];
      if (arg.type === "SpreadElement") continue;
      const original = source.slice(arg.start, arg.end);
      const load = `() => {
    try {
      const saved = JSON.parse(localStorage.getItem("todos"));
      if (Array.isArray(saved)) return saved;
    } catch {}
    const layerInitial = (${original});
    return typeof layerInitial === "function" ? layerInitial() : layerInitial;
  }`;
      const save = `
  useLayerSave(() => {
    try { localStorage.setItem("todos", JSON.stringify(todos)); } catch {}
  }, [todos]);`;
      return {
        ...files,
        [path]:
          'import { useEffect as useLayerSave } from "react";\n' +
          source.slice(0, arg.start) +
          load +
          source.slice(arg.end, statement.end) +
          save +
          source.slice(statement.end),
      };
    }
  }
  return files;
}

// Apply the same view of an old snapshot to editing, preview, generation
// context, sharing and ZIP. Never mutate the database or rewrite history.
export function compatibleSnapshot(code: AppCode, includeOriginal = false): AppCode {
  if (!code.files) return code;
  try {
    const files = restoreTodoState(repairAxis(code.files));
    if (files === code.files) return code;
    assertSourceFiles(files);
    return { ...code, files, ...(includeOriginal && { checkedFiles: code.files }) };
  } catch {
    return code;
  }
}
