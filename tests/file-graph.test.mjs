import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "vite";
import { catalog } from "../lib/catalog.mjs";
import { validSourcePath, assertSourceFiles } from "../lib/file-policy.ts";
import { analyzeProject } from "../lib/react-project.ts";
import { validateCode, previewDocument } from "../lib/preview.ts";
import { projectFiles, projectZip, withSourceFiles } from "../lib/project-files.ts";
import { changes } from "../lib/comparison.ts";
import { previewRuntime, previewPackages } from "../scripts/preview-runtime.mjs";
import { catalogProject } from "./fixtures/catalog-project.mjs";
import { fileSnapshot } from "./fixtures/files-project.mjs";

const source = "src/App.jsx";
const pkg = "package.json";
const deps = (code) => JSON.parse(projectFiles(code)[pkg]).dependencies;
const minimal = () => ({
  html: "",
  css: "",
  js: "",
  files: {
    [source]: 'import React from "react"; export default function App(){return <main>1</main>}',
    "src/styles.css": "main{color:#000}",
  },
});

test("source paths cannot shadow the entry, write config, or collide during extraction", () => {
  const code = minimal();
  for (const path of [
    "src/main.jsx",
    "src/Main.jsx",
    "src/../package.json",
    "../src/file.js",
    "/src/file.js",
    "src/CON.js",
    "src\\\\abc.js",
    "src/.env",
    "src/node_modules/foo.js",
    "src/component.jsx?raw",
    "src/foo//X.js",
    "src/a/b/c/d/e/f/X.js",
    "vite.config.js",
  ]) {
    assert.equal(validSourcePath(path), false, path);
    assert.throws(() => assertSourceFiles({ ...code.files, [path]: "export default 1" }));
  }
  assert.throws(() => assertSourceFiles({ ...code.files, "src/APP.jsx": "a" }), /大小写/);
  assert.throws(
    () => projectZip({ ...code, files: { ...code.files, "src/main.jsx": "malicious" } }),
    /路径/,
  );
  assert.equal(validSourcePath("src/lib/components/item-row_2.jsx"), true);
});

test("a reachable graph is resolved per importer and executed in dependency order", () => {
  const code = minimal();
  code.files[source] =
    'import React from "react";import {x} from "./a/index.js";import {y} from "./b/index.js";export default function App(){return <b>{x+y}</b>}';
  for (const [dir, name] of [
    ["a", "x"],
    ["b", "y"],
  ]) {
    code.files["src/" + dir + "/index.js"] =
      'import local from "./count.js"; export const ' + name + "=local";
    code.files["src/" + dir + "/count.js"] = 'export default "' + name + '"';
  }
  const plan = analyzeProject(code.files);
  for (const dir of ["a", "b"])
    assert.ok(
      plan.order.indexOf("src/" + dir + "/count.js") < plan.order.indexOf("src/" + dir + "/index.js"),
    );
  assert.equal(plan.order.at(-1), source);
  assert.equal(new Set(plan.order).size, Object.keys(code.files).length);
  assert.deepEqual(plan.dependencies, {});
  code.files["src/a/count.js"] = 'import {x} from "./index.js";export default x';
  assert.throws(() => analyzeProject(code.files), /循环/);
});

test("the export and the preview reject the same broken module graphs", () => {
  const base = fileSnapshot();
  for (const [path, body, reason] of [
    ["src/orphan.js", "export default 1", /未引用/],
    ["src/styles.css", "body{color:red", /CSS/],
    [source, 'import React from "react";export default function App(){return <p>1</span>}', /App.jsx/],
    [source, 'import Wrong from "./missing.jsx";' + base.files[source], /找不到/],
    [source, 'import {bad} from "dayjs";' + base.files[source], /未导出/],
    [source, 'import {NotAnIcon} from "lucide-react";' + base.files[source], /未导出/],
    [source, 'import X from "https://example.invalid/module.js";' + base.files[source], /不支持/],
    [source, 'import X from "unknown";' + base.files[source], /不支持/],
    [source, 'import X from "../../utils.js";' + base.files[source], /src/],
    [source, 'import list from "./styles.css";' + base.files[source], /CSS/],
    [source, 'const e=()=>import("./x");' + base.files[source], /动态/],
  ]) {
    const code = withSourceFiles(base, { ...base.files, [path]: body });
    const check = validateCode(code)[0];
    assert.equal(check.status, "fail");
    assert.match(check.actual, reason);
    assert.match(previewDocument(code), /未通过结构检查/);
    assert.throws(() => projectZip(code), reason);
  }
});

test("a file addition and removal also adds and removes the last third-party import", () => {
  const base = minimal();
  const extra = "src/ui/Amount.jsx";
  const next = withSourceFiles(base, {
    ...base.files,
    [source]:
      'import React from "react";import Amount from "./ui/Amount.jsx";export default function App(){return <Amount/>}',
    [extra]:
      'import React from "react";import Decimal from "decimal.js";export default function Amount(){return <b>{new Decimal(2).toFixed(2)}</b>}',
  });
  const reduced = withSourceFiles(next, base.files);
  assert.deepEqual(deps(next), { ...deps(base), "decimal.js": catalog["decimal.js"].version });
  assert.deepEqual(deps(reduced), deps(base));
  assert.deepEqual(projectZip(reduced), projectZip(base));
  const diff = changes(next, reduced);
  assert.ok(diff.some((r) => r.file === extra && r.kind === "deleted"));
  assert.ok(diff.some((r) => r.file === pkg && r.removed > 0));
  assert.equal(Object.hasOwn(base.files, extra), false);
});

test("the trusted package catalog matches installed versions and only reached bundles enter the frame", async () => {
  const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
  const runtime = previewRuntime(),
    bundles = previewPackages();
  globalThis.__LAYER_REACT_RUNTIME__ = runtime;
  globalThis.__LAYER_PACKAGE_BUNDLES__ = bundles;
  try {
    const simple = previewDocument(minimal());
    const everything = previewDocument(catalogProject);
    const included = deps(catalogProject);
    for (const [name, spec] of Object.entries(catalog)) {
      assert.equal(spec.version, lock.packages["node_modules/" + name].version);
      assert.equal(included[name], spec.version);
      assert.ok(bundles[name].length > 0);
      const marker = "LayerRuntime.packages[" + JSON.stringify(name) + "] = LayerAddon";
      assert.ok(everything.includes(marker), name);
      assert.ok(!simple.includes(marker), name);
    }
    assert.match(everything, /connect-src 'none'/);
    assert.doesNotMatch(everything, /unsafe-eval|<script src=/);
  } finally {
    delete globalThis.__LAYER_PACKAGE_BUNDLES__;
    delete globalThis.__LAYER_REACT_RUNTIME__;
  }
});

test("a real Vite production build succeeds from the all-packages fixture ZIP", async () => {
  // The only input here is the reviewed fixture above. Never install or run
  // generated build scripts or arbitrary projects on the studio Worker.
  const root = await mkdtemp(resolve(".layer-test-"));
  try {
    const zip = unzipSync(projectZip(catalogProject));
    for (const [path, bytes] of Object.entries(zip)) {
      const file = resolve(root, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, strFromU8(bytes));
    }
    await build({ root, logLevel: "error", build: { write: true } });
    assert.match(await readFile(resolve(root, "dist/index.html"), "utf8"), /assets\/index-.*\.js/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
