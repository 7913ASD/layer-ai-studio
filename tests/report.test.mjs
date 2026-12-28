import { test } from "node:test";
import assert from "node:assert/strict";
import { fileSnapshot, appPath, cssPath } from "./fixtures/files-project.mjs";
import { snapshot } from "./fixtures/react-project.mjs";
import { report } from "../lib/report.ts";
import { verify } from "../scripts/verify.mjs";

const run = {
  id: "run-a",
  state: "ready",
  scenario: "generic",
  attempt: 2,
  artifact: "demo",
  base: null,
  prompt: "private",
  project: "never-export",
  created: 0,
  updated: 700,
  tokens: 20,
  checks: ["获取完整代码", "页面结构与资源", "页面渲染", "运行异常"].map((rule, i) => ({
    schemaVersion: 1,
    runId: "run-a",
    artifactId: i ? "demo" : "first",
    rule,
    status: i ? "pass" : "fail",
    attempt: i ? 2 : 1,
    source: i < 2 ? "server" : "browser",
    durationMs: 10,
    evidenceRefs: [],
  })),
};
test("录制验收的预期和实际结果需要一致，报告缺失用例时拒绝通过", () => {
  const recorded = { ...run.checks.at(-1), rule: "录制 · abc", expected: "¥25", actual: "¥25" };
  const data = report({ ...run, checks: [...run.checks, recorded] });
  assert.equal(verify(data).passed, true);
  for (const patch of [
    { checks: run.checks },
    { recordedRules: undefined },
    { checks: [...run.checks, { ...recorded, actual: "¥40" }] },
    { checks: [...run.checks, { ...recorded, expected: "¥40" }] },
    { recordedRules: null },
  ])
    assert.throws(() => verify({ ...data, ...patch }), /录制/);
});
const code = {
  html: "<button>点我</button>",
  css: "button{}",
  js: 'throw Error("must not execute")',
};
test("仅导出对应版本及检查，修复后忽略上次失败", () => {
  const record = report(run, "demo", code);
  assert.deepEqual(record.artifact.payload, code);
  assert.equal(report(run, "other", code).artifact, null);
  assert.doesNotMatch(JSON.stringify(record), /private|never-export/);
  assert.deepEqual(verify(record), { state: "ready", passed: true, checks: 3 });
});
test("错误关联、缺失检查或未知观测都不能作为通过凭证", () => {
  const record = report(run, "demo", code);
  for (const patch of [
    { runId: "other" },
    { artifactId: "other" },
    { checks: run.checks.slice(0, -1) },
    { scenario: "requests-v2" },
    { checks: run.checks.map((c) => ({ ...c, status: "unknown" })) },
  ])
    assert.throws(() => verify({ ...record, ...patch }));
  assert.equal(verify(report({ ...run, state: "failed" })).passed, false);
});

test("多文件报告可信投影保留 React 模块，离线校验拒绝缺失文件和混合格式", () => {
  const code = snapshot();
  const record = report(run, "demo", {
    ...code,
    title: "private",
    react: { ...code.react, reference: "private" },
  });
  assert.deepEqual(record.artifact.payload, code);
  assert.doesNotMatch(JSON.stringify(record), /private|never-export/);
  assert.equal(verify(record).passed, true);
  for (const payload of [
    { ...code, html: "<main>旧稿</main>" },
    { ...code, js: "void 0" },
    { ...code, css: "" },
    { ...code, react: { ...code.react, view: undefined } },
    { ...code, react: { ...code.react, logic: "" } },
    { ...code, react: { ...code.react, extra: "unexpected" } },
  ])
    assert.throws(() => verify({ ...record, artifact: { ...record.artifact, payload } }), /产物/);
});

test("动态工程报告只含完整源码，离线检查拒绝路径冲突、超限和断开的模块", () => {
  const code = fileSnapshot();
  const record = report(run, "demo", { ...code, reference: "private" });
  assert.deepEqual(record.artifact.payload, code);
  assert.doesNotMatch(JSON.stringify(record), /private|never-export/);
  assert.equal(verify(record).passed, true);
  for (const payload of [
    { ...code, css: "main{}" },
    { ...code, react: snapshot().react },
    { ...code, files: { ...code.files, [appPath]: undefined } },
    { ...code, files: { ...code.files, [cssPath]: "" } },
    { ...code, files: { ...code.files, "src/APP.jsx": "invalid" } },
    { ...code, files: { ...code.files, "../app.js": "invalid" } },
    { ...code, files: { ...code.files, "src/orphan.js": "export default 1" } },
    { ...code, files: { ...code.files, "src/domain/count.js": undefined } },
    { ...code, files: { ...code.files, [cssPath]: "a".repeat(36_001) } },
  ])
    assert.throws(() => verify({ ...record, artifact: { ...record.artifact, payload } }), /产物/);
});
