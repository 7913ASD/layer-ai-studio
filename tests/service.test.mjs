import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { build } from "esbuild";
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
    const page = {
      title: "示例",
      summary: "调整 " + n,
      html: `<main>${n}</main>`,
      css: "main{color:blue}",
      js: "void 0",
    };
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
const failure = [{ ...passes[0], status: "fail", expected: "可见内容", actual: "页面空白" }, passes[1]];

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
  assert.deepEqual(requests[1].base, first.code);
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
  assert.deepEqual(requests[1].base, one.code);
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
