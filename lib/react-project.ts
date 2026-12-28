import { catalog } from "./catalog.mjs";
import { assertSourceFiles } from "./file-policy.ts";
import jsxPlugin from "acorn-jsx";
import { Parser, parse, type Node, type Program } from "acorn";
import { transform } from "sucrase";

export type ReactSource = { app: string; view: string; logic: string };

// Validate named imports against the pinned browser React package, even
// in Worker/RSC builds where importing React resolves a different entry.
const reactExports = new Set(
  (
    "Activity Children Component Fragment Profiler PureComponent StrictMode Suspense act cache cacheSignal " +
    "captureOwnerStack cloneElement createContext createElement createRef forwardRef isValidElement lazy " +
    "memo startTransition unstable_useCacheRefresh use useActionState useCallback useContext useDebugValue " +
    "useDeferredValue useEffect useEffectEvent useId useImperativeHandle useInsertionEffect useLayoutEffect " +
    "useMemo useOptimistic useReducer useRef useState useSyncExternalStore useTransition version"
  ).split(" "),
);
const options = { production: true, disableESTransforms: true };
const JSXParser = Parser.extend(jsxPlugin());
const jsOptions = { ecmaVersion: 2022, sourceType: "module" } as const;

function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}

// Keep the module graph closed. Parsing and rewriting must never import a
// user-controlled path, evaluate a snippet, or create a function on the host.
function checkTree(root: Program) {
  const pending: Node[] = [root];
  while (pending.length) {
    const node = pending.pop()!;
    assert(
      !["ImportExpression", "MetaProperty"].includes(node.type),
      "不支持动态模块或 import.meta",
    );
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) pending.push(child);
      } else if (value?.type) pending.push(value);
    }
  }
}

// Browsers recover from some truncated CSS that would prevent a Vite build.
// Check balanced comments, strings and groups before committing the snapshot.
function checkStyle(path: string, css: string) {
  assert(
    !/@import\b|<\/style\b|sourceMappingURL\s*=/i.test(css),
    path + " · 请用 JS 导入项目内样式，不支持外部样式或源码映射",
  );
  const stack: string[] = [];
  let quote = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      assert(end !== -1, path + " · CSS 注释未闭合");
      i = end + 1;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "{" || ch === "[" || ch === "(")
      stack.push(ch === "{" ? "}" : ch === "[" ? "]" : ")");
    else if (ch === "}" || ch === "]" || ch === ")")
      assert(stack.pop() === ch, path + " · CSS 括号不匹配");
  }
  assert(!quote && !stack.length, path + " · CSS 字符串或括号未闭合");
}

export type BuildPlan = {
  script: string;
  gridProbe: boolean;
  css: string;
  dependencies: Record<string, string>;
  order: string[];
};

type Edge = { literal: string; target: string; names: string[] };
type Module = { exports: Set<string>; edges: Edge[]; wrapper: string };

function resolvePath(from: string, literal: string) {
  if (literal === "react" || Object.hasOwn(catalog, literal)) return literal;
  assert(
    /^\.{1,2}\//.test(literal),
    "不支持该依赖 " + literal.slice(0, 65) + "，请使用可用库或改写为本地函数",
  );
  const parts = from.split("/").slice(0, -1);
  for (const part of literal.split("/")) {
    if (part === ".") continue;
    if (part === "..") {
      assert(parts.length > 1, "导入不能越过 src 目录");
      parts.pop();
    } else {
      assert(part && !/[\\?#:]/.test(part), "导入路径无效");
      parts.push(part);
    }
  }
  return parts.join("/");
}

// A module is parsed as ESM before transformation so removing unused imports
// can never hide a missing file, wrong symbol or unknown npm package.
function parseModule(path: string, text: string): Module {
  try {
    const jsx = path.endsWith(".jsx");
    if (jsx) JSXParser.parse(text, jsOptions);
    const esm = jsx ? transform(text, { transforms: ["jsx"], ...options }).code : text;
    const program = parse(esm, jsOptions);
    checkTree(program);
    let hasReact = false;
    const edges: Edge[] = [];
    const names = new Set<string>();
    for (const node of program.body) {
      if (node.type === "ImportDeclaration") {
        const literal = String(node.source.value);
        const target = resolvePath(path, literal);
        const css = target.endsWith(".css");
        assert(
          css === (node.specifiers.length === 0),
          "CSS 请用副作用导入，其他模块请显式导入所需符号",
        );
        const imported: string[] = [];
        for (const spec of node.specifiers) {
          if (spec.type === "ImportSpecifier") {
            assert(spec.imported.type === "Identifier", "只允许使用标识符具名导入");
            imported.push(spec.imported.name);
          } else {
            assert(
              spec.type === "ImportDefaultSpecifier" || target === "react",
              "请改用默认或具名导入",
            );
            if (target === "react" && spec.local.name === "React") hasReact = true;
            imported.push("default");
          }
        }
        edges.push({ literal, target, names: imported });
      }
      if (node.type === "ExportDefaultDeclaration") names.add("default");
      assert(node.type !== "ExportAllDeclaration", "请直接从定义文件导入，不支持转导出");
      if (node.type === "ExportNamedDeclaration") {
        assert(!node.source, "不支持转导出");
        const declaration = node.declaration;
        if (declaration?.type === "FunctionDeclaration" || declaration?.type === "ClassDeclaration")
          names.add(declaration.id.name);
        if (declaration?.type === "VariableDeclaration") {
          for (const item of declaration.declarations) {
            assert(item.id.type === "Identifier", "请显式导出变量名");
            names.add(item.id.name);
          }
        }
        for (const spec of node.specifiers) {
          assert(spec.exported.type === "Identifier", "只允许使用标识符导出");
          names.add(spec.exported.name);
        }
      }
    }
    if (jsx) assert(hasReact, 'JSX 文件须显式 import React from "react"');
    const body = transform(esm, { transforms: ["imports"], ...options }).code;
    const wrapper = "(function(exports,require){\n" + body + "\nreturn exports;\n})";
    parse(wrapper, { ...jsOptions, sourceType: "script" });
    return { edges, exports: names, wrapper };
  } catch (error) {
    throw Error(path + " · " + (error instanceof Error ? error.message.slice(0, 150) : "语法错误"));
  }
}

const plans = new WeakMap<Record<string, string>, { fingerprint: string; plan: BuildPlan }>();

export function analyzeProject(files: Record<string, string>): BuildPlan {
  assertSourceFiles(files);
  const fingerprint = JSON.stringify(files);
  const found = plans.get(files);
  if (found?.fingerprint === fingerprint) return found.plan;
  const dependencies: Record<string, string> = {};
  const states = new Map<string, "visiting" | "done">();
  const modules = new Map<string, Module>();
  const order: string[] = [];
  const styles: string[] = [];
  const entry = "src/App.jsx";
  const visit = (path: string, from: string) => {
    if (states.get(path) === "done") return;
    assert(states.get(path) !== "visiting", from + " · 循环导入 " + path);
    assert(Object.hasOwn(files, path), from + " · 找不到 " + path + "，请核对路径、大小写和扩展名");
    states.set(path, "visiting");
    if (path.endsWith(".css")) {
      checkStyle(path, files[path]);
      styles.push(files[path]);
    } else {
      const mod = parseModule(path, files[path]);
      modules.set(path, mod);
      for (const edge of mod.edges) {
        const { target } = edge;
        let supported: Set<string>;
        if (target === "react") supported = new Set([...reactExports, "default"]);
        else if (Object.hasOwn(catalog, target)) {
          const lib = catalog[target];
          dependencies[target] = lib.version;
          supported = new Set(lib.exports);
        } else {
          visit(target, path);
          supported = modules.get(target)?.exports ?? new Set();
        }
        for (const name of edge.names)
          assert(supported.has(name), path + " · " + target + " 未导出 " + name);
      }
    }
    states.set(path, "done");
    order.push(path);
  };
  visit("src/styles.css", entry);
  visit(entry, "src/main.jsx");
  assert(modules.get(entry)?.exports.has("default"), entry + " · 必须默认导出组件");
  const orphaned = Object.keys(files).filter((path) => !states.has(path));
  assert(!orphaned.length, "未引用的文件，请导入或明确删除 " + orphaned.join("、").slice(0, 160));
  const lines = [
    'const modules = new Map([["react",LayerRuntime.React]]);',
    'const bind = pairs => {const aliases=new Map(pairs);return key=>{const id=aliases.get(key);if(!modules.has(id))throw Error("Missing module: "+key);return modules.get(id)}};',
  ];
  for (const name of Object.keys(dependencies)) {
    const key = JSON.stringify(name);
    lines.push("modules.set(" + key + ",LayerRuntime.packages[" + key + "]);");
  }
  for (const path of order) {
    const mod = modules.get(path);
    const mapping = mod?.edges.map((edge) => [edge.literal, edge.target]);
    const expr = mod ? mod.wrapper + "({},bind(" + JSON.stringify(mapping) + "))" : "{}";
    lines.push("modules.set(" + JSON.stringify(path) + "," + expr + ");");
  }
  lines.push('LayerRuntime.mount(modules.get("src/App.jsx").default);');
  const gridProbe = modules.get("src/logic/mergeGrid.js")?.exports.has("move") ?? false;
  const plan = { gridProbe, script: lines.join("\n"), css: styles.join("\n"), dependencies, order };
  plans.set(files, { fingerprint, plan });
  return plan;
}

declare const __LAYER_REACT_RUNTIME__: string;
declare const __LAYER_PACKAGE_BUNDLES__: Record<string, string>;

// Run the pure movement contract only inside a disposable acceptance iframe.
// No random placement here: a newly spawned tile may validly occupy any free cell.
const gridCheck = `
(() => {
  const { move } = modules.get("src/logic/mergeGrid.js");
  const original = [[2,0,2,0],[0,0,2,0],[2,0,2,8],[0,0,2,0]];
  for (const [dir, expected] of [
    ["up", [[4,0,4,8],[0,0,4,0],[0,0,0,0],[0,0,0,0]]],
    ["down", [[0,0,0,0],[0,0,0,0],[0,0,4,0],[4,0,4,8]]]
  ]) {
    const copy = original.map(row => row.slice());
    const result = move(copy, dir);
    if (JSON.stringify(result?.board) !== JSON.stringify(expected) ||
        result?.gained !== 12 || !result.changed || JSON.stringify(copy) !== JSON.stringify(original))
      throw Error(dir + " 移动验收失败：使用原列、每块只合并一次，move 只返回 board、gained、changed，随机出块放在外部");
  }
  const stopped = move([[4,0,2,0],[0,0,4,0],[0,0,0,0],[0,0,0,0]], "up");
  if (stopped.changed !== false || stopped.gained !== 0)
    throw Error("无效移动不应加分或触发出块");
})();
`;

export function previewScript(plan: BuildPlan, checking = false) {
  const runtime = typeof __LAYER_REACT_RUNTIME__ === "string" ? __LAYER_REACT_RUNTIME__ : "";
  const bundles = typeof __LAYER_PACKAGE_BUNDLES__ === "object" ? __LAYER_PACKAGE_BUNDLES__ : {};
  if (!runtime) return 'throw Error("React preview runtime missing")';
  const chunks = Object.keys(plan.dependencies).map((name) => {
    const chunk = bundles[name];
    if (!chunk) return 'throw Error("Preview dependency missing: ' + name + '")';
    return chunk;
  });
  // The compiler only produces text. No eval, blob URL, CDN, or host execution.
  return [
    "(()=>{",
    runtime,
    ...chunks,
    plan.script,
    checking && plan.gridProbe ? gridCheck : "",
    "})();",
  ]
    .join("\n")
    .replace(/<\/script/gi, "<\\/script");
}
