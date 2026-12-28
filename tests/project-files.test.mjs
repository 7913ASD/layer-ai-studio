import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { changes, commonCases } from "../lib/comparison.ts";
import { projectFiles, projectZip, sourceFiles, withSourceFiles } from "../lib/project-files.ts";
import { validateCode } from "../lib/preview.ts";
import { counter, snapshot } from "./fixtures/react-project.mjs";

test("the file browser and the React ZIP expose the same nine UTF-8 files", () => {
  const code = snapshot(counter(7));
  code.react.view = code.react.view.replace("{count}</button>", "加一 🌱 {count}</button>");
  const files = projectFiles(code);
  const archive = projectZip(code);
  assert.deepEqual(projectZip(code), archive);
  const extracted = unzipSync(archive);
  assert.deepEqual(Object.keys(extracted).sort(), [
    "README.md",
    "index.html",
    "package.json",
    "src/App.jsx",
    "src/components/View.jsx",
    "src/logic.js",
    "src/main.jsx",
    "src/styles.css",
    "vite.config.js",
  ]);
  const decoded = Object.fromEntries(
    Object.entries(extracted).map(([path, bytes]) => [path, strFromU8(bytes)]),
  );
  assert.deepEqual(decoded, files);
  assert.equal(files["src/App.jsx"], code.react.app);
  assert.equal(files["src/components/View.jsx"], code.react.view);
  assert.equal(files["src/logic.js"], code.react.logic);
  assert.equal(files["src/styles.css"], code.css);
  assert.match(files["src/main.jsx"], /createRoot\(document.getElementById\("root"\)\)/);
  assert.match(files["src/main.jsx"], /import App from ".\/App.jsx"/);
  assert.match(files["src/main.jsx"], /import ".\/styles.css"/);
  assert.match(files["index.html"], /type="module" src="\/src\/main.jsx"/);
  assert.doesNotMatch(files["index.html"], /<iframe|加一|data-testid/);
  assert.match(files["README.md"], /npm run build/);
});

test("artifact keys cannot set archive paths, package scripts or bundler configuration", () => {
  const code = snapshot();
  const original = projectFiles(code);
  const extra = {
    "../escape": "bad",
    "vite.config.js": "bad",
    "package.json": '{"scripts":{"postinstall":"bad"}}',
  };
  assert.deepEqual(projectFiles({ ...code, ...extra, react: { ...code.react, ...extra } }), original);
  const manifest = JSON.parse(original["package.json"]);
  assert.deepEqual(manifest.scripts, { dev: "vite", build: "vite build", preview: "vite preview" });
  assert.equal(manifest.dependencies.react, manifest.dependencies["react-dom"]);
  assert.ok(
    Object.values({ ...manifest.dependencies, ...manifest.devDependencies }).every((v) =>
      /^\d+\.\d+\.\d+$/.test(v),
    ),
  );
});

test("React comparison reports changed source paths, including migration from HTML", () => {
  const first = snapshot(counter(3));
  const second = snapshot(counter(4));
  second.react.logic = "export function increment(value) { return value + 2; }";
  const changed = changes(first, second).filter((file) => file.added || file.removed);
  assert.deepEqual(
    changed.map((f) => f.file),
    ["src/App.jsx", "src/logic.js"],
  );
  const legacy = { html: "<main>旧版</main>", css: first.css, js: "let count=3" };
  assert.deepEqual(sourceFiles(legacy), legacy);
  assert.throws(() => projectZip(legacy), /升级/);
  const diff = changes(legacy, first);
  assert.ok(diff.some((f) => f.file === "html" && f.removed === 1 && f.added === 0));
  assert.ok(diff.some((f) => f.file === "src/App.jsx" && f.added > 0 && f.removed === 0));
  assert.ok(diff.some((f) => f.file === "src/styles.css" && !f.added && !f.removed));
});

test("comparison still recognizes the coffee replay after a JSX conversion", () => {
  const legacy = {
    html: ["plus", "coupon", "total", "subtotal", "discount"]
      .map((id) => 'data-testid="' + id + '"')
      .join(" "),
  };
  const code = snapshot();
  code.react.view = legacy.html.replaceAll('"', "'");
  const generic = { scenario: "generic" };
  assert.equal(commonCases(generic, generic, [code, legacy])[0].id, "sample-coffee");
});

test("source drafts stay separate from the saved ZIP, validate as a unit and exclude edits to the scaffold", () => {
  const base = snapshot(counter(1));
  const zip = projectZip(base);
  const draft = sourceFiles(base);
  draft["src/logic.js"] = "export function addTwo(value) { return value + 2; }";
  const unlinked = withSourceFiles(base, draft);
  const invalid = validateCode(unlinked)[0];
  assert.equal(invalid.status, "fail");
  assert.match(invalid.actual, /src\/App\.jsx.*increment/);
  draft["src/App.jsx"] = draft["src/App.jsx"].replaceAll("increment", "addTwo");
  draft["src/styles.css"] = "button { color: red; }";
  draft["vite.config.js"] = "bad";
  const candidate = withSourceFiles(base, draft);
  assert.equal(validateCode(candidate)[0].status, "pass");
  assert.equal(projectFiles(candidate)["vite.config.js"], projectFiles(base)["vite.config.js"]);
  assert.equal(candidate.css, draft["src/styles.css"]);
  assert.deepEqual(projectZip(base), zip);
  assert.notDeepEqual(projectZip(candidate), zip);
  assert.throws(() => withSourceFiles({ html: "legacy", js: "", css: "" }, draft), /升级/);
});
