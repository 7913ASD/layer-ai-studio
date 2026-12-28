import { parse, type Node, type Program } from "acorn";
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
const jsOptions = { ecmaVersion: 2022, sourceType: "module" } as const;
const viewPath = "./components/View.jsx";
const logicPath = "./logic.js";

function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}

// Keep the module graph closed. Parsing and rewriting must never import a
// user-controlled path, evaluate a snippet, or create a function on the host.
function checkTree(root: Program) {
  const pending: Node[] = [root];
  while (pending.length) {
    const node = pending.pop()!;
    assert(!["ImportExpression", "MetaProperty"].includes(node.type), "不支持动态模块或 import.meta");
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) pending.push(child);
      } else if (value?.type) pending.push(value);
    }
  }
}

function compileModule(source: string, name: string, role: keyof ReactSource, exports: Set<string>) {
  try {
    const esm = role === "logic" ? source : transform(source, { transforms: ["jsx"], ...options }).code;
    const program = parse(esm, jsOptions);
    checkTree(program);
    let react = false,
      view = false,
      logic = false,
      main = false;
    for (const node of program.body) {
      if (node.type === "ImportDeclaration") {
        const path = node.source.value;
        assert(role !== "logic", "业务函数文件不能依赖其他模块");
        assert(node.specifiers.length, "不能导入副作用模块");
        for (const spec of node.specifiers) {
          if (path === "react") {
            if (spec.type === "ImportSpecifier")
              assert(
                spec.imported.type === "Identifier" && reactExports.has(spec.imported.name),
                "React 没有该具名导出，请检查导入名称",
              );
            if (spec.local.name === "React" && spec.type !== "ImportSpecifier") react = true;
          } else if (path === viewPath && role === "app") {
            assert(spec.type === "ImportDefaultSpecifier", "请默认导入 View 组件");
            view = true;
          } else if (path === (role === "app" ? logicPath : "../logic.js")) {
            assert(
              spec.type === "ImportSpecifier" && spec.imported.type === "Identifier",
              "请具名导入业务函数",
            );
            assert(exports.has(spec.imported.name), "logic.js 未导出 " + spec.imported.name);
            logic = true;
          } else throw Error("不允许导入 " + String(path).slice(0, 60));
        }
      }
      if (node.type === "ExportDefaultDeclaration") {
        assert(role !== "logic", "请使用具名导出");
        main = true;
      }
      assert(node.type !== "ExportAllDeclaration", "不支持转导出");
      if (node.type === "ExportNamedDeclaration") {
        assert(!node.source, "不支持转导出");
        const decl = node.declaration;
        if (role !== "logic") continue;
        if (decl?.type === "FunctionDeclaration") exports.add(decl.id.name);
        if (decl?.type === "VariableDeclaration") {
          for (const v of decl.declarations) if (v.id.type === "Identifier") exports.add(v.id.name);
        }
        for (const spec of node.specifiers) {
          if (spec.exported.type === "Identifier") exports.add(spec.exported.name);
        }
      }
    }
    if (role === "logic") assert(exports.size, "缺少业务函数的具名导出");
    else {
      assert(react && main, "组件必须导入 React 并默认导出组件");
      if (role === "app") assert(view && logic, "App 必须导入 View.jsx 和 logic.js 中的业务函数");
    }
    const body = transform(esm, { transforms: ["imports"], ...options }).code;
    // Check the final syntax inside its actual closure (e.g. top-level await).
    const wrapper = "(function(exports,require){\n" + body + "\nreturn exports;\n})";
    parse(wrapper, { ...jsOptions, sourceType: "script" });
    return wrapper;
  } catch (e) {
    throw Error(name + " · " + (e instanceof Error ? e.message.slice(0, 115) : "语法错误"));
  }
}

export function compileReact(react: ReactSource): string {
  const exports = new Set<string>();
  const logic = compileModule(react.logic, "src/logic.js", "logic", exports);
  const view = compileModule(react.view, "src/components/View.jsx", "view", exports);
  const app = compileModule(react.app, "src/App.jsx", "app", exports);
  return [
    'const modules = new Map([["react",LayerRuntime.React]]);',
    'const load = key => { if (!modules.has(key)) throw Error("Unknown module"); return modules.get(key) };',
    'modules.set("./logic.js",' + logic + "({},load));",
    'modules.set("../logic.js",modules.get("./logic.js"));',
    'modules.set("./components/View.jsx",' + view + "({},load));",
    "LayerRuntime.mount(" + app + "({},load).default);",
  ].join("\n");
}

declare const __LAYER_REACT_RUNTIME__: string;

export function previewScript(compiled: string) {
  // Vite supplies a production React bundle at build time. No remote URLs,
  // blob execution, unsafe-eval, or access to the studio's own React tree.
  const runtime = typeof __LAYER_REACT_RUNTIME__ === "string" ? __LAYER_REACT_RUNTIME__ : "";
  if (!runtime) return 'throw Error("React preview runtime missing")';
  return ("(()=>{\n" + runtime + "\n" + compiled + "\n})();").replace(/<\/script/gi, "<\\/script");
}
