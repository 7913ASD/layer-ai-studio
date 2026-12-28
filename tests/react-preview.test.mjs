import test from "node:test";
import assert from "node:assert/strict";
import { posix } from "node:path";
import { build } from "esbuild";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import { validateCode, previewDocument } from "../lib/preview.ts";
import { catalog } from "../lib/catalog.mjs";
import { projectFiles, sourceFiles } from "../lib/project-files.ts";
import { patchJSX } from "../lib/jsx-edit.ts";
import { gallery } from "../lib/gallery.ts";
import { snapshot } from "./fixtures/react-project.mjs";

test("React previews compile locally, without running candidate statements on the host", () => {
  const code = snapshot();
  code.react.logic += "\nthrow Error('must not execute in the host');";
  globalThis.__LAYER_REACT_RUNTIME__ = previewRuntime();
  try {
    assert.equal(validateCode(code)[0].status, "pass");
    const doc = previewDocument(code);
    assert.match(doc, /LayerRuntime\.mount/);
    assert.match(doc, /must not execute in the host/);
    assert.match(doc, /<div id="root"><\/div>/);
    assert.match(doc, /connect-src 'none'/);
    assert.doesNotMatch(doc, /unsafe-eval|<script src=/);
    assert.equal(doc.match(/<\/script>/gi).length, 1);
    // An edited in-memory draft must not inherit a previously compiled result.
    code.react.view = "export default <missing";
    assert.match(previewDocument(code), /未通过结构检查/);
  } finally {
    delete globalThis.__LAYER_REACT_RUNTIME__;
  }
});

test("module and dependency errors are rejected before mounting, with file diagnostics", () => {
  const { react } = snapshot();
  for (const [file, source, pattern] of [
    ["app", react.app.replace("useState", "useStat"), /App\.jsx/],
    ["app", react.app.replace("./components/View.jsx", "./other.jsx"), /App\.jsx/],
    ["app", react.app.replace("./logic.js", "../logic.js"), /App\.jsx/],
    ["app", react.app.replace("increment", "unknownName"), /logic\.js/],
    ["view", react.view.replace("export default", "export"), /View\.jsx/],
    ["view", 'import widget from "widget";\n' + react.view, /View\.jsx/],
    ["logic", 'import "node:fs";\n' + react.logic, /logic\.js/],
    ["logic", react.logic + '\nimport /*comment*/ ("somewhere")', /logic\.js/],
    ["logic", react.logic + '\nexport * from "./more.js"', /logic\.js/],
    ["logic", react.logic + "\nawait 0", /logic\.js/],
  ]) {
    const code = snapshot();
    code.react[file] = source;
    const [check] = validateCode(code);
    assert.equal(check.status, "fail", file + " " + source);
    assert.match(check.actual, pattern);
  }
  for (const bad of [
    { ...snapshot(), css: "@import 'theme.css'" },
    { ...snapshot(), js: "doNotRun()" },
    { ...snapshot(), react: { ...react, view: react.view + "\n/*</script>*/" } },
    { ...snapshot(), react: { ...react, logic: react.logic + "\nfetch('x')" } },
    { ...snapshot(), react: { ...react, view: react.view + "\nrequire('abc')" } },
    { ...snapshot(), react: { ...react, logic: "" } },
  ])
    assert.equal(validateCode(bad)[0].status, "fail");
});

test("all gallery projects have the same buildable ESM graph as their previews", async () => {
  for (const { code } of gallery) {
    assert.equal(validateCode(code)[0].status, "pass");
    const files = projectFiles(code);
    // Bundle only trusted, checked-in gallery fixtures. Model output is not executed.
    const result = await build({
      entryPoints: ["src/main.jsx"],
      outdir: "dist",
      write: false,
      bundle: true,
      metafile: true,
      plugins: [
        {
          name: "exported-sources",
          setup(builder) {
            builder.onResolve({ filter: /.*/ }, ({ path, importer }) => {
              if (path === "react" || path === "react-dom/client" || Object.hasOwn(catalog, path))
                return { path, external: true };
              return { path: posix.join(posix.dirname(importer), path), namespace: "zip" };
            });
            builder.onLoad({ filter: /.*/, namespace: "zip" }, ({ path }) => {
              assert.ok(Object.hasOwn(files, path), path);
              const loader = posix.extname(path).slice(1);
              return { contents: files[path], loader };
            });
          },
        },
      ],
    });
    assert.deepEqual(
      Object.keys(result.metafile.inputs).sort(),
      Object.keys(files)
        .filter((p) => p.startsWith("src/"))
        .map((p) => "zip:" + p)
        .sort(),
    );
    for (const [path, body] of Object.entries(sourceFiles(code))) assert.equal(files[path], body);
  }
});

test("visual text changes patch one literal JSX child, keeping code and other files intact", () => {
  const original = gallery.find((x) => x.id === "coffee").code;
  const change = (before, after) => ({ target: { tag: "h1", text: before }, text: after });
  const next = patchJSX(original.react, [change("燕麦拿铁", '<茶>{"¥"}')]);
  assert.equal(next.logic, original.react.logic);
  assert.notEqual(next.view, original.react.view);
  assert.equal(next.app, original.react.app);
  assert.ok(next.view.includes("\\u003c茶\\u003e"));
  assert.equal(validateCode({ ...original, react: next })[0].status, "pass");
  assert.ok(patchJSX(next, [change('<茶>{"¥"}', "抹茶拿铁")]).view.includes("抹茶拿铁"));
  assert.throws(() => patchJSX(next, [change("动态金额", "1")]), /唯一/);
  const twice = { ...next, view: next.view + "\nconst more = <h1>重名</h1>, another = <h1>重名</h1>;" };
  assert.throws(() => patchJSX(twice, [change("重名", "改名")]), /唯一/);
});
