import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { build } from "esbuild";
import { snapshot as v3Snapshot } from "./fixtures/react-project.mjs";
import {
  fileCounter as counter,
  fileSnapshot as snapshot,
  appPath,
  cssPath,
  logicPath,
  viewPath,
} from "./fixtures/files-project.mjs";
import { plan } from "../lib/preview.ts";

const bundle = await build({
  entryPoints: [new URL("../lib/service.ts", import.meta.url).pathname],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { serve } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

// Adapt only the D1 surface used by serve. Run the real migrations and SQL,
// including the atomic version insert, pointer update and run completion.
function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL("../drizzle/", import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  }
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        first(column) {
          const row = stmt.get(...args);
          return (column ? row?.[column] : row) ?? null;
        },
        run() {
          return { meta: { changes: stmt.run(...args).changes } };
        },
        all() {
          return { results: stmt.all(...args) };
        },
        execute() {
          return /^\s*SELECT\b/i.test(sql) ? this.all() : this.run();
        },
      };
    },
    batch(statements) {
      db.exec("BEGIN");
      try {
        const result = statements.map((s) => s.execute());
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const origin = "https://layer.test";
function visitor(env) {
  let cookie = "";
  return async function request(path = "", data, status = 200, method = data ? "POST" : "GET") {
    const response = await serve(
      new Request(origin + "/api/projects" + path, {
        method,
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(data),
      }),
      env,
    );
    const value = await response.json();
    assert.equal(response.status, status, path + " " + (value.error ?? ""));
    if (!cookie && response.ok) {
      const session = response.headers.get("set-cookie");
      assert.match(session, /HttpOnly.*SameSite=Lax.*Secure/);
      cookie = session.split(";")[0];
    }
    return value;
  };
}

async function setup(t, limits = {}) {
  const DB = database(t);
  const env = { DB, DEEPSEEK_API_KEY: "synthetic", ...limits };
  const requests = [];
  async function respond(_, init) {
    requests.push(JSON.parse(JSON.parse(init.body).messages[1].content));
    const n = requests.length;
    const page = counter(n);
    return Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(page) } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  }
  const fetch = t.mock.method(globalThis, "fetch", respond);
  const request = visitor(env);
  const project = await request("", { title: "新项目" }, 201);
  const path = "/" + project.id;
  const api = (suffix = "", ...args) => request(path + suffix, ...args);
  const check = (run, checks = passes, status) =>
    api("/runs/" + run.id + "/checks", { artifactId: run.artifact, checks }, status);
  const publish = async (revision = 0, base = null) => {
    const run = await api("/runs", draft(revision, base));
    assert.equal((await check(run)).state, "ready");
    return run;
  };
  return { env, DB, api, path, request, check, publish, fetch, respond, requests };
}

const sources = (code) => ({ files: code.files });
const draft = (revision = 0, baseVersionId = null) => ({
  revision,
  baseVersionId,
  requestId: crypto.randomUUID(),
  prompt: "添加一个标题",
});
const passes = ["页面渲染", "运行异常"].map((rule) => ({
  rule,
  source: "browser",
  status: "pass",
  durationMs: 1,
}));
const failure = [
  { ...passes[0], status: "fail", expected: "可见内容", actual: "页面空白" },
  passes[1],
];

test("匿名访客只能列出、读取和修改自己的项目", async (t) => {
  const { env, DB, request, api, path, publish } = await setup(t);
  const run = await publish();
  const other = visitor(env);
  assert.deepEqual((await other()).projects, []);
  assert.equal((await request()).projects.length, 1);
  for (const suffix of ["", "/versions/" + run.artifact, "/runs/" + run.id]) {
    await other(path + suffix, undefined, 404);
  }
  await other(path + "/runs", draft(1, run.artifact), 404);
  await other(path, undefined, 404, "DELETE");
  assert.equal((await api()).project.current, run.artifact);
  await api("", undefined, 200, "DELETE");
  for (const table of ["projects", "versions", "runs"]) {
    assert.equal(DB.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"), 0);
  }
});

test("重复发送和重复提交检查只消耗一次调用，检查通过后才落版本", async (t) => {
  const { api, check, requests, DB } = await setup(t);
  const data = draft();
  const run = await api("/runs", data);
  assert.equal(run.state, "checking");
  assert.equal((await api()).versions.length, 0);
  assert.deepEqual(run.code, snapshot(counter(1)));
  assert.deepEqual((await api()).runs[0].code, run.code);
  assert.equal((await api("/runs", data)).id, run.id);
  await api("/runs", draft(), 409);
  await check(run, [passes[0], passes[0]], 400);
  const ready = await check(run);
  assert.equal(ready.state, "ready");
  assert.equal(ready.code, undefined);
  assert.equal((await check(run)).state, "ready");
  assert.equal((await api("/runs", data)).id, run.id);
  const detail = await api();
  assert.equal(detail.project.revision, 1);
  assert.equal(detail.project.current, run.artifact);
  assert.equal(detail.versions.length, 1);
  assert.deepEqual(detail.code, run.code);
  assert.deepEqual((await api("/versions/" + run.artifact)).code, run.code);
  assert.equal(DB.prepare("SELECT candidate FROM runs").first().candidate, null);
  assert.equal(requests.length, 1);
});

test("检查失败时只修复一次，旧报告不能覆盖修复后的候选", async (t) => {
  const { api, check, requests } = await setup(t);
  const first = await api("/runs", draft());
  const second = await check(first, failure);
  assert.equal(second.state, "checking");
  assert.equal(second.attempt, 2);
  assert.notEqual(second.artifact, first.artifact);
  assert.deepEqual(requests[1].base, sources(first.code));
  assert.match(requests[1].feedback, /页面空白/);
  await check(first, passes, 409);
  const ready = await check(second);
  assert.equal(ready.tokens, 30);
  assert.ok(ready.checks.some((c) => c.artifactId === first.artifact && c.status === "fail"));
  assert.deepEqual((await api()).code, second.code);

  const next = await api("/runs", draft(1, second.artifact));
  const failed = await check(await check(next, failure), failure);
  assert.equal(failed.state, "failed");
  assert.equal(requests.length, 4);
  assert.equal((await api()).project.current, second.artifact);
});

test("日志分析的检查必须齐全，错误的实测值不能通过客户端声明变成正确结果", async (t) => {
  const { api, check } = await setup(t);
  const fixtures = (scenario) =>
    plan(scenario).map(({ rule, expected }) => ({
      rule,
      expected,
      actual: expected,
      status: "pass",
      source: "fixture",
      durationMs: 1,
    }));
  const first = await api("/runs", { ...draft(), scenario: "requests-v1" });
  const v1 = fixtures(first.scenario);
  assert.equal(v1.length, 5);
  assert.equal((await check(first, passes.concat(v1))).state, "ready");
  const next = await api("/runs", { ...draft(1, first.artifact), prompt: "增加去重开关" });
  assert.equal(next.scenario, "requests-v2");
  const v2 = fixtures(next.scenario);
  assert.equal(v2.length, 11);
  await check(next, passes.concat(v2.slice(0, -1)), 400);
  const wrong = v2.map((c) =>
    c.rule === "B · 全部去重" ? { ...c, expected: "错误", actual: "错误" } : c,
  );
  const repair = await check(next, passes.concat(wrong));
  assert.equal(repair.attempt, 2);
  assert.ok(repair.checks.some((c) => c.rule === "B · 全部去重" && c.status === "fail"));
  assert.equal((await api()).project.current, first.artifact);
  assert.equal((await check(repair, passes.concat(v2))).state, "ready");
});

test("回退时仍在生成的响应迟到，不能覆盖当前版本或消耗第二次调用", async (t) => {
  const { api, publish, fetch, respond, requests } = await setup(t);
  const one = await publish();
  const two = await publish(1, one.artifact);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  fetch.mock.mockImplementationOnce(async (...args) => {
    started.resolve();
    await release.promise;
    return respond(...args);
  });
  const data = draft(2, two.artifact);
  const late = api("/runs", data);
  await started.promise;
  assert.equal((await api("/runs", data)).state, "generating");
  const restore = { versionId: one.artifact, revision: 2 };
  await api("/restore", restore);
  await api("/restore", restore, 409);
  release.resolve();
  const result = await late;
  assert.equal(result.state, "failed");
  assert.equal(result.tokens, 15);
  const detail = await api();
  assert.equal(detail.project.current, one.artifact);
  assert.equal(detail.project.revision, 3);
  assert.deepEqual(detail.code, one.code);
  assert.equal(detail.versions.length, 2);
  assert.equal(detail.versions[0].parent, one.artifact);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(requests[1].base, sources(one.code));
});

test("配额耗尽后拒绝生成，其他计数器和已发布版本保持不变", async (t) => {
  const { api, DB, publish, requests } = await setup(t, { LAYER_TOTAL_LIMIT: "1" });
  const one = await publish();
  const denied = await api("/runs", draft(1, one.artifact));
  assert.equal(denied.state, "failed");
  assert.match(denied.problem, /额度/);
  assert.deepEqual(
    DB.prepare("SELECT used FROM quota")
      .all()
      .results.map((r) => r.used),
    [1, 1, 1],
  );
  assert.equal(requests.length, 1);
  assert.deepEqual((await api()).code, one.code);
});

test("浏览器没有完成观测时保留旧版，不向模型发送修复请求", async (t) => {
  const { api, publish, check, requests } = await setup(t);
  const first = await publish();
  const next = await api("/runs", draft(1, first.artifact));
  const failed = await check(next, [
    { rule: "隔离预览", source: "browser", durationMs: 4001, status: "unknown" },
  ]);
  assert.equal(failed.state, "failed");
  assert.equal(failed.attempt, 1);
  assert.equal(requests.length, 2);
  assert.equal((await api()).project.current, first.artifact);
});

test("截断响应计入总用量，一次修复后正常保存", async (t) => {
  const { api, fetch, check } = await setup(t);
  fetch.mock.mockImplementationOnce(async () =>
    Response.json({
      choices: [{ finish_reason: "length" }],
      usage: { prompt_tokens: 100, completion_tokens: 4096 },
    }),
  );
  const repaired = await api("/runs", draft());
  assert.equal(repaired.attempt, 2);
  assert.equal(repaired.tokens, 4211);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal((await check(repaired)).state, "ready");
});

test("模型限流只调用一次，重放原请求不会重新扣费", async (t) => {
  const { api, fetch } = await setup(t);
  fetch.mock.mockImplementationOnce(async () => new Response("internal error", { status: 429 }));
  const body = draft();
  const failed = await api("/runs", body);
  assert.equal(failed.state, "failed");
  assert.equal((await api("/runs", body)).id, failed.id);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(failed.attempt, 1);
  assert.doesNotMatch(JSON.stringify(failed), /internal error/);
});

function recipeFor(expected = "¥25") {
  const target = { selector: '[data-testid="plus"]', label: "加杯" };
  return {
    id: crypto.randomUUID(),
    name: "减一杯后取消优惠",
    steps: [{ kind: "click", target }],
    assertion: { target: { selector: '[data-testid="total"]', label: "应付" }, expected },
  };
}
const replayed = (recipe, value) => ({
  rule: "录制 · " + recipe.id,
  actual: value,
  expected: value,
  durationMs: 20,
  source: "browser",
  status: "pass",
});

test("用例跨刷新保存，手动版本缺失或伪报预期时保留旧版本且绝不调用修复", async (t) => {
  const { api, publish, check, fetch, env, path } = await setup(t);
  const v1 = await publish();
  const recipe = recipeFor();
  await visitor(env)(path + "/recipes", { revision: 1, recipes: [recipe] }, 404);
  await api("/recipes", { revision: 1, recipes: [recipe, recipe] }, 400);
  await api("/recipes", { revision: 1, recipes: [recipe] });
  await api("/recipes", { revision: 1, recipes: [] }, 409);
  const d = await api();
  assert.deepEqual(d.recipes, [recipe]);
  const edited = { ...v1.code, files: { ...v1.code.files, [cssPath]: "main{color:red}" } };
  const edit = () =>
    api("/runs", {
      ...draft(2, v1.artifact),
      mode: "manual",
      code: edited,
    });
  const first = await edit();
  assert.deepEqual(first.recipes, d.recipes);
  await api("/recipes", { revision: 2, recipes: [] }, 409);
  await check(first, passes, 400);
  const refused = await check(first, [...passes, replayed(recipe, "¥15")]);
  assert.equal(refused.state, "failed");
  assert.equal(refused.checks.at(-1).expected, "¥25");
  assert.equal(refused.checks.at(-1).status, "fail");
  assert.equal((await api()).project.current, v1.artifact);
  const second = await edit();
  const saved = await check(second, [...passes, replayed(recipe, "¥25")]);
  assert.equal(saved.state, "ready");
  assert.equal(saved.tokens, 0);
  assert.deepEqual((await api()).code, edited);
  assert.equal(saved.timeline.at(-1).label, "版本已保存");
  assert.equal(fetch.mock.callCount(), 1);
});
test("关联用例失败可触发一次模型修复，不向模型发送录制输入及预期文本", async (t) => {
  const { api, publish, check, requests } = await setup(t);
  const v1 = await publish();
  const rec = recipeFor("private-expected");
  rec.steps = [{ kind: "input", target: rec.assertion.target, value: "private-field" }];
  await api("/recipes", { revision: 1, recipes: [rec] });
  const run = await api("/runs", draft(2, v1.artifact));
  const retry = await check(run, [...passes, replayed(rec, "private-observed")]);
  assert.equal(retry.attempt, 2);
  assert.doesNotMatch(JSON.stringify(requests), /private-/);
  const ok = await check(retry, [...passes, replayed(rec, "private-expected")]);
  assert.equal(ok.state, "ready");
  assert.equal(ok.checks.filter((c) => c.rule === "录制 · " + rec.id).length, 2);
});
test("双方案复用同一请求，原子占用两次，只有选中的 B 写入历史", async (t) => {
  const { api, fetch, requests, DB } = await setup(t);
  const params = { ...draft(), mode: "race" };
  const run = await api("/runs", params);
  const [a, b] = run.choices;
  assert.deepEqual(a.code, snapshot(counter(1)));
  assert.deepEqual(b.code, snapshot(counter(2)));
  assert.equal((await api("/runs", params)).id, run.id);
  assert.equal(fetch.mock.callCount(), 2);
  assert.notEqual(requests[0].prompt, requests[1].prompt);
  assert.equal(run.tokens, 30);
  assert.equal((await api()).versions.length, 0);
  assert.deepEqual(
    DB.prepare("SELECT used FROM quota")
      .all()
      .results.map((x) => x.used),
    [2, 2, 2],
  );
  const path = "/runs/" + run.id + "/checks";
  await api(path, { artifactId: crypto.randomUUID(), checks: passes }, 409);
  const chosen = await api(path, { artifactId: b.id, checks: passes });
  assert.equal(chosen.state, "ready");
  assert.equal(chosen.artifact, b.id);
  assert.equal(chosen.choices, undefined);
  await api(path, { artifactId: a.id, checks: passes });
  const d = await api();
  assert.equal(d.versions.length, 1);
  assert.deepEqual(d.code, b.code);
});
test("双方案在剩一次预算时不会发起任何调用，单次仍然可用", async (t) => {
  const { api, fetch, publish } = await setup(t, { LAYER_TOTAL_LIMIT: "1" });
  const r = await api("/runs", { ...draft(), mode: "race" });
  assert.equal(r.state, "failed");
  assert.equal(fetch.mock.callCount(), 0);
  await publish();
  assert.equal(fetch.mock.callCount(), 1);
});
test("双方案允许一个失败，用户可放弃，不覆盖原版本或隐式消费第三次", async (t) => {
  const { api, publish, fetch } = await setup(t);
  const v = await publish();
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 429 }));
  const race = await api("/runs", { ...draft(1, v.artifact), mode: "race" });
  assert.ok(race.choices[0].error);
  assert.ok(race.choices[1].code);
  const dropped = await api("/runs/" + race.id + "/checks", { cancel: true });
  assert.equal(dropped.state, "failed");
  assert.equal((await api()).project.current, v.artifact);
  assert.equal(fetch.mock.callCount(), 3);
});
test("两类修复都保留合并参考，并且不会把参考版写入最终产物", async (t) => {
  for (const type of ["browser", "truncated"]) {
    const { api, publish, check, requests, fetch } = await setup(t);
    const one = await publish(),
      two = await publish(1, one.artifact);
    if (type === "truncated")
      fetch.mock.mockImplementationOnce(async () =>
        Response.json({ choices: [{ finish_reason: "length" }] }),
      );
    let r = await api("/runs", {
      ...draft(2, two.artifact),
      mode: "merge",
      referenceId: one.artifact,
    });
    if (type === "browser") r = await check(r, failure);
    assert.equal(r.attempt, 2);
    assert.deepEqual(requests.at(-1).reference, sources(one.code));
    assert.equal((await check(r)).state, "ready");
    assert.deepEqual((await api()).code, r.code);
    fetch.mock.restore();
  }
});
test("参考版只能来自同项目，合并保留当前版本为父节点", async (t) => {
  const { api, publish, check, requests } = await setup(t);
  const one = await publish(),
    two = await publish(1, one.artifact);
  const merge = { ...draft(2, two.artifact), mode: "merge", referenceId: one.artifact };
  await api("/runs", { ...merge, referenceId: crypto.randomUUID() }, 404);
  const r = await api("/runs", merge);
  assert.deepEqual(requests[2].base, sources(two.code));
  assert.deepEqual(requests[2].reference, sources(one.code));
  await check(r);
  assert.equal((await api()).versions[0].parent, two.artifact);
});
test("流式模型输出只展示字符数和阶段，完整解析后才传送候选，事件可回读", async (t) => {
  const { env, fetch } = await setup(t);
  const cookie = "layer_sid=" + "a".repeat(64);
  const headers = {
    cookie,
    origin,
    accept: "application/x-ndjson",
    "content-type": "application/json",
  };
  const post = async (path, body) =>
    serve(
      new Request(origin + "/api/projects" + path, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
      env,
    );
  const project = await (await post("", { title: "流式" })).json();
  const content = JSON.stringify(counter());
  const chunks = [content.slice(0, 10), content.slice(10)].map((part) => ({
    choices: [{ delta: { content: part, reasoning_content: "never-forward" } }],
  }));
  chunks.push({
    choices: [{ delta: {}, finish_reason: "stop" }],
    usage: { prompt_tokens: 13, completion_tokens: 21 },
  });
  const source =
    chunks.map((c) => "data: " + JSON.stringify(c) + "\r\n\r\n").join("") + "data: [DONE]\n";
  const bytes = new TextEncoder().encode(source);
  fetch.mock.mockImplementationOnce(async (_url, init) => {
    assert.equal(JSON.parse(init.body).stream, true);
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes.length; i += 5) c.enqueue(bytes.slice(i, i + 5));
          c.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  const response = await post("/" + project.id + "/runs", draft());
  assert.match(response.headers.get("content-type"), /ndjson/);
  const stream = await response.text();
  assert.doesNotMatch(stream, /never-forward|synthetic/);
  const frames = stream
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.ok(frames.some((x) => x.event?.key === "model"));
  const last = frames.pop().result;
  assert.equal(last.tokens, 34);
  assert.deepEqual(last.code, snapshot());
  assert.ok(last.timeline.some((e) => e.label === "结构检查通过"));
  assert.doesNotMatch(JSON.stringify(frames), /<main>|increment|useState/);
});

test("旧快照的模型追改转换为 React，恢复原版本仍返回未经改写的旧源码", async (t) => {
  const { DB, api, requests, publish } = await setup(t);
  const prev = await publish();
  const old = { html: "<h1>历史</h1>", css: "h1{}", js: "void 0" };
  DB.prepare("UPDATE versions SET code=? WHERE id=?")
    .bind(JSON.stringify(old), prev.artifact)
    .run();
  assert.deepEqual((await api()).code, old);
  const upgraded = await publish(1, prev.artifact);
  assert.deepEqual(requests[1].base, old);
  assert.deepEqual(upgraded.code, snapshot(counter(2)));
  assert.deepEqual((await api()).code, upgraded.code);
  await api("/restore", { versionId: prev.artifact, revision: 2 });
  assert.deepEqual((await api()).code, old);
  assert.deepEqual((await api("/versions/" + upgraded.artifact)).code, upgraded.code);
});

test("React 手改拒绝丢件和降级，旧模型响应连续两次均不写入历史", async (t) => {
  const { api, publish, fetch } = await setup(t);
  const one = await publish();
  const old = { html: "<h1>旧输出</h1>", css: "h1{}", js: "void 0" };
  for (const code of [
    old,
    { ...one.code, js: "void 0" },
    v3Snapshot(),
    { ...one.code, react: v3Snapshot().react },
    { ...one.code, files: { ...one.code.files, [appPath]: "" } },
    { ...one.code, files: { ...one.code.files, [cssPath]: undefined } },
    { ...one.code, files: { ...one.code.files, "src/../test.js": "void 0" } },
  ])
    await api("/runs", { ...draft(1, one.artifact), mode: "manual", code }, 400);
  fetch.mock.mockImplementation(async () =>
    Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ ...old, title: "旧稿", summary: "旧稿" }) },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }),
  );
  const run = await api("/runs", draft(1, one.artifact));
  assert.equal(run.state, "failed");
  assert.equal(run.attempt, 2);
  assert.equal(run.tokens, 30);
  assert.equal(fetch.mock.callCount(), 3);
  const current = await api();
  assert.equal(current.versions.length, 1);
  assert.deepEqual(current.code, one.code);
});

test("模块导入与导出不符时修复刚生成的源码，检查通过前不产生版本", async (t) => {
  const { api, check, fetch, requests } = await setup(t);
  const broken = counter(9);
  broken.files[logicPath] = "export function other(n) { return n + 1 }";
  fetch.mock.mockImplementationOnce(async () =>
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(broken) } }],
    }),
  );
  const fixed = await api("/runs", draft());
  assert.equal(fixed.attempt, 2);
  assert.equal(fixed.state, "checking");
  assert.deepEqual(requests[0].base, sources(snapshot(broken)));
  assert.match(requests[0].feedback, /increment/);
  assert.equal((await api()).versions.length, 0);
  assert.equal((await check(fixed)).state, "ready");
  assert.deepEqual((await api()).code, snapshot(counter(1)));
});

function changeOnce(fetch, files, remove = [], offset = 0) {
  fetch.mock.mockImplementationOnce(
    async () =>
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({ title: "计数器", summary: "调整组件", files, remove }),
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
    fetch.mock.callCount() + offset,
  );
}
const modelInput = (fetch, i) =>
  JSON.parse(JSON.parse(fetch.mock.calls[i].arguments[1].body).messages[1].content);

test("增量移动组件仅替换改动文件，读回与恢复保留每版完整快照", async (t) => {
  const { api, publish, fetch, check } = await setup(t);
  const first = await publish();
  const path = "src/ui/new/Button.jsx";
  const delta = {
    [appPath]: first.code.files[appPath].replace(viewPath.slice(4), path.slice(4)),
    [path]: first.code.files[viewPath],
  };
  changeOnce(fetch, delta, [viewPath]);
  const changed = await api("/runs", draft(1, first.artifact));
  const files = { ...first.code.files, ...delta };
  delete files[viewPath];
  assert.deepEqual(changed.code.files, files);
  assert.match(
    changed.timeline.find((event) => event.label === "结构检查通过").note,
    /新增 1 · 修改 1 · 删除 1/,
  );
  assert.deepEqual((await api()).code, first.code);
  assert.equal((await check(changed)).state, "ready");
  assert.deepEqual((await api()).code, snapshot({ files }));
  assert.deepEqual((await api("/versions/" + first.artifact)).code, first.code);
  await api("/restore", { revision: 2, versionId: first.artifact });
  assert.deepEqual((await api()).code, first.code);
  assert.deepEqual((await api("/versions/" + changed.artifact)).code, changed.code);
});

test("无效删除仅重试一次，沿用原基准，不向用户泄露错误响应", async (t) => {
  const { api, publish, fetch, check } = await setup(t);
  const first = await publish();
  changeOnce(fetch, {}, ["src/missing-secret.js"]);
  const css = "main{padding:2px}";
  changeOnce(fetch, { [cssPath]: css }, [], 1);
  const fixed = await api("/runs", draft(1, first.artifact));
  assert.equal(fixed.state, "checking");
  assert.equal(fixed.attempt, 2);
  assert.equal(fixed.tokens, 30);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(modelInput(fetch, 2).base.files, first.code.files);
  assert.deepEqual(fixed.code.files, { ...first.code.files, [cssPath]: css });
  assert.doesNotMatch(JSON.stringify(fixed), /missing-secret/);
  assert.equal((await check(fixed)).state, "ready");
});

test("删除被引用文件会触发模块校验，修复基于失败快照恢复文件", async (t) => {
  const { api, publish, fetch, check } = await setup(t);
  const first = await publish();
  changeOnce(fetch, {}, [logicPath]);
  const logic = "export function increment(n) { return n + 2 }";
  changeOnce(fetch, { [logicPath]: logic }, [], 1);
  const fixed = await api("/runs", draft(1, first.artifact));
  assert.equal(fixed.attempt, 2);
  const { base, feedback } = modelInput(fetch, 2);
  assert.equal(Object.hasOwn(base.files, logicPath), false);
  assert.ok(feedback);
  assert.deepEqual(fixed.code.files, { ...first.code.files, [logicPath]: logic });
  assert.deepEqual((await api()).code, first.code);
  assert.equal((await check(fixed)).state, "ready");
});

test("两个增量候选从同一基准独立合并，只持久化选中的文件集", async (t) => {
  const { api, publish, fetch } = await setup(t);
  const first = await publish();
  const style = { [cssPath]: "button{padding:1rem}" };
  const logic = { [logicPath]: "export function increment(n) { return n + 3 }" };
  changeOnce(fetch, style);
  changeOnce(fetch, logic, [], 1);
  const race = await api("/runs", { ...draft(1, first.artifact), mode: "race" });
  const [left, right] = race.choices;
  assert.deepEqual(left.code.files, { ...first.code.files, ...style });
  assert.deepEqual(right.code.files, { ...first.code.files, ...logic });
  assert.deepEqual(modelInput(fetch, 1).base, modelInput(fetch, 2).base);
  await api("/runs/" + race.id + "/checks", { artifactId: right.id, checks: passes });
  assert.deepEqual((await api()).code, right.code);
  assert.equal(fetch.mock.callCount(), 3);
});

test("v3 旧项目增量升级时原始 JSX 逐字保留，历史版仍是固定四份源码", async (t) => {
  const { DB, api, publish, fetch } = await setup(t);
  const initial = await publish();
  const old = v3Snapshot();
  DB.prepare("UPDATE versions SET code=? WHERE id=?")
    .bind(JSON.stringify(old), initial.artifact)
    .run();
  const css = "body{margin:0}";
  changeOnce(fetch, { [cssPath]: css });
  const next = await publish(1, initial.artifact);
  assert.deepEqual(next.code.files, {
    [appPath]: old.react.app,
    "src/components/View.jsx": old.react.view,
    "src/logic.js": old.react.logic,
    [cssPath]: css,
  });
  assert.deepEqual((await api("/versions/" + initial.artifact)).code, old);
});

test("双候选中一个非法依赖被独立拒绝，另一个可用且不会触发修复", async (t) => {
  const { api, publish, fetch } = await setup(t);
  const first = await publish();
  changeOnce(fetch, {
    [logicPath]: 'import increment from "unknown-package"; export { increment };',
  });
  const style = { [cssPath]: "button{padding:1rem}" };
  changeOnce(fetch, style, [], 1);
  const race = await api("/runs", { ...draft(1, first.artifact), mode: "race" });
  const [bad, good] = race.choices;
  assert.equal(bad.code, undefined);
  assert.ok(bad.error);
  assert.deepEqual(good.code.files, { ...first.code.files, ...style });
  const path = "/runs/" + race.id + "/checks";
  await api(path, { artifactId: bad.id, checks: passes }, 409);
  assert.deepEqual((await api()).code, first.code);
  await api(path, { artifactId: good.id, checks: passes });
  assert.deepEqual((await api()).code, good.code);
  assert.equal(fetch.mock.callCount(), 3);
});

function quotaUsage(db) {
  return db
    .prepare("SELECT scope,used FROM quota ORDER BY scope")
    .all()
    .results.map((row) => row.used);
}

test("同一访客在固定窗口内可连续生成 16 次，跨窗口后恢复，其他访客独立计数", async (t) => {
  let now = Date.parse("2026-06-30T15:56:44.700Z");
  t.mock.method(Date, "now", () => now);
  const { api, DB, env, publish, requests } = await setup(t);
  let base = null;
  for (let i = 0; i < 16; i++) base = (await publish(i, base)).artifact;
  const blocked = await api("/runs", draft(16, base));
  assert.equal(blocked.state, "failed");
  assert.match(blocked.problem, /访客.*10 分钟.*北京时间 2026-07-01 00:00/);
  assert.doesNotMatch(JSON.stringify(blocked), /visitor:|layer_sid|[a-f0-9]{64}/);
  assert.equal(requests.length, 16);
  assert.deepEqual(quotaUsage(DB), [16, 16, 16]);
  const other = visitor(env);
  const second = await other("", { title: "另一位访客" }, 201);
  assert.equal((await other("/" + second.id + "/runs", draft())).state, "checking");
  assert.equal(requests.length, 17);
  now = Date.parse("2026-06-30T16:00:00.000Z");
  await publish(16, base);
  assert.equal(requests.length, 18);
  assert.deepEqual(
    quotaUsage(DB).sort((a, b) => a - b),
    [1, 1, 16, 18, 18],
  );
});

test("访客仅余 1 次时双方案原子拒绝，普通生成可用，自动修复不会越过上限", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-05-02T04:09:59Z"));
  const { api, DB, publish, requests, check } = await setup(t);
  const initial = await publish();
  DB.prepare("UPDATE quota SET used=15").run();
  const race = await api("/runs", { ...draft(1, initial.artifact), mode: "race" });
  assert.equal(race.state, "failed");
  assert.match(race.problem, /双方案.*访客.*12:10.*改用单方案/);
  assert.deepEqual(quotaUsage(DB), [15, 15, 15]);
  assert.equal(requests.length, 1);
  const run = await api("/runs", draft(1, initial.artifact));
  assert.equal(run.state, "checking");
  const stopped = await check(run, failure);
  assert.equal(stopped.state, "failed");
  assert.equal(stopped.attempt, 2);
  assert.match(stopped.problem, /未执行自动修复.*访客.*12:10/);
  assert.doesNotMatch(stopped.problem, /改用单方案/);
  assert.equal(requests.length, 2);
  assert.deepEqual(quotaUsage(DB), [16, 16, 16]);
  assert.equal((await api()).project.current, initial.artifact);
});

test("全站每日 40 次与累计 100 次优先于访客窗口，跨日只重置每日额度", async (t) => {
  let now = Date.parse("2026-12-31T23:58:30Z");
  t.mock.method(Date, "now", () => now);
  const { api, DB, publish, requests } = await setup(t);
  const first = await publish();
  DB.prepare(
    "UPDATE quota SET used = CASE WHEN scope='lifetime' THEN 98 WHEN scope LIKE 'day:%' THEN 39 ELSE 15 END",
  ).run();
  const race = await api("/runs", { ...draft(1, first.artifact), mode: "race" });
  assert.equal(race.state, "failed");
  assert.match(race.problem, /双方案.*全站当日额度.*北京时间 2027-01-01 08:00.*改用单方案/);
  assert.deepEqual(quotaUsage(DB), [39, 98, 15]);
  const second = await publish(1, first.artifact);
  const daily = await api("/runs", draft(2, second.artifact));
  assert.equal(daily.state, "failed");
  assert.match(daily.problem, /全站当日额度.*08:00/);
  assert.doesNotMatch(daily.problem, /改用单方案|访客/);
  assert.deepEqual(quotaUsage(DB), [40, 99, 16]);
  now = Date.parse("2027-01-01T00:00:00Z");
  const third = await publish(2, second.artifact);
  assert.deepEqual(quotaUsage(DB), [40, 1, 100, 16, 1]);
  now += 86400000;
  const total = await api("/runs", draft(3, third.artifact));
  assert.equal(total.state, "failed");
  assert.match(total.problem, /全站累计额度.*调整额度/);
  assert.doesNotMatch(total.problem, /北京时间|访客|改用单方案/);
  assert.deepEqual(quotaUsage(DB), [40, 1, 100, 16, 1]);
  assert.equal(requests.length, 3);
});

test("禁用全站每日额度时不虚报重试时间，也不创建任何配额计数", async (t) => {
  const { api, DB, requests } = await setup(t, { LAYER_DAILY_LIMIT: "0" });
  const run = await api("/runs", draft());
  assert.equal(run.state, "failed");
  assert.match(run.problem, /全站每日额度不足.*调整额度/);
  assert.doesNotMatch(run.problem, /北京时间/);
  assert.deepEqual(quotaUsage(DB), []);
  assert.equal(requests.length, 0);
});

test("同一访客跨项目并发争用最后一次额度，三个计数器只增加一次", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-05-02T04:12:30Z"));
  const { api, request, DB, publish, requests } = await setup(t);
  const seed = await publish();
  const other = await request("", { title: "并发项目" }, 201);
  DB.prepare("UPDATE quota SET used=15").run();
  const runs = await Promise.all([
    api("/runs", draft(1, seed.artifact)),
    request("/" + other.id + "/runs", draft()),
  ]);
  assert.deepEqual(runs.map((r) => r.state).sort(), ["checking", "failed"]);
  assert.match(runs.find((r) => r.state === "failed").problem, /访客.*12:20/);
  assert.deepEqual(quotaUsage(DB), [16, 16, 16]);
  assert.equal(requests.length, 2);
});
