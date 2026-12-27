import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { gallery } from "../lib/gallery.ts";
import { validateCode } from "../lib/preview.ts";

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

function setup(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  const migrations = new URL("../drizzle/", import.meta.url);
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort())
    sql.exec(readFileSync(new URL(file, migrations), "utf8"));
  const DB = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind(...args) {
          const first = (column) => {
            const row = statement.get(...args);
            return (column ? row?.[column] : row) ?? null;
          };
          const run = () => ({ meta: { changes: statement.run(...args).changes } });
          const all = () => ({ results: statement.all(...args) });
          return { first, run, all, execute: /^\s*SELECT/i.test(query) ? all : run };
        },
      };
    },
    batch(commands) {
      sql.exec("BEGIN");
      try {
        const out = commands.map((s) => s.execute());
        sql.exec("COMMIT");
        return out;
      } catch (err) {
        sql.exec("ROLLBACK");
        throw err;
      }
    },
  };
  const tags = new Map();
  const origin = "https://layer.test";
  const fetch = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected network");
  });
  t.after(() => assert.equal(fetch.mock.callCount(), 0));
  function visitor() {
    let cookie = "";
    return async (path, data, status = 200, method = data ? "POST" : "GET", from = origin) => {
      const res = await serve(
        new Request(origin + "/api/" + path, {
          method,
          headers: { cookie, origin: from, "content-type": "application/json" },
          body: JSON.stringify(data),
        }),
        { DB },
      );
      const result = await res.json();
      if (res.headers.has("x-layer-snapshot")) tags.set(path, res.headers.get("x-layer-snapshot"));
      assert.equal(res.status, status, path + " " + (result.error ?? ""));
      assert.match(res.headers.get("cache-control"), /no-store/);
      if (!cookie && res.ok) cookie = res.headers.get("set-cookie").split(";")[0];
      return result;
    };
  }
  return { sql, tags, owner: visitor(), guest: visitor() };
}

const remix = "shares/remix";
test("内置观测台保留日志场景，复制后可直接使用反例搜索", async (t) => {
  const { owner } = setup(t);
  const p = await owner(remix, { sampleId: "inspector" }, 201);
  const detail = await owner("projects/" + p.id);
  assert.equal(detail.versions[0].scenario, "requests-v2");
  assert.equal(detail.runs[0].mode, "remix");
  assert.equal(detail.runs[0].checks.length, 0);
  assert.deepEqual(detail.code, gallery.find((s) => s.id === "inspector").code);
});
test("指定版本默认私有，只有所有者能分享、切换和撤销。公开响应只含标题和源码", async (t) => {
  const { sql, tags, owner, guest } = setup(t);
  const project = await owner(remix, { sampleId: "coffee" }, 201);
  const other = await guest(remix, { sampleId: "garden" }, 201);
  const manage = "shares/manage/" + project.id;
  const publish = { versionId: project.current };
  assert.deepEqual(await owner(manage), { share: null });
  await guest("shares/" + project.current, undefined, 404);
  await guest(manage, undefined, 404);
  await guest(manage, publish, 404);
  await owner(manage, { versionId: other.current }, 404);
  await owner(manage, publish, 403, "POST", "https://other.test");
  await owner(manage, { ...publish, title: "未授权字段" }, 400);

  const { share } = await owner(manage, publish);
  const publicPath = "shares/" + share.id;
  assert.equal(share.seq, 1);
  const first = gallery.find((s) => s.id === "coffee");
  const second = gallery.find((s) => s.id === "garden");
  // A later revision and private metadata must never become visible through the old link.
  const v2 = crypto.randomUUID();
  sql
    .prepare("UPDATE runs SET prompt='private', checks='[{}]',timeline='[{}]' WHERE project=?")
    .run(project.id);
  sql
    .prepare("UPDATE versions SET code=? WHERE id=?")
    .run(JSON.stringify({ ...first.code, prompt: "private" }), project.current);
  sql
    .prepare(
      "INSERT INTO versions(id,project,runId,seq,code,scenario,summary,created) VALUES(?,?,?,2,?,'generic','private',?)",
    )
    .run(v2, project.id, crypto.randomUUID(), JSON.stringify(second.code), Date.now());
  sql.prepare("UPDATE projects SET current=?,revision=2,recipes='[{}]' WHERE id=?").run(v2, project.id);
  assert.deepEqual(await guest(publicPath), { title: first.title, code: first.code });
  const snapshot = tags.get(publicPath);
  assert.match(snapshot, /^[a-f0-9]{64}$/);
  const clone = await guest(remix, { shareId: share.id, snapshot }, 201);
  assert.notEqual(clone.current, project.current);
  const clonePath = "projects/" + clone.id;
  await owner(clonePath, undefined, 404);
  await guest("projects/" + project.id, undefined, 404);
  const info = await guest(clonePath);
  assert.equal(info.project.revision, 1);
  assert.deepEqual(info.code, first.code);
  assert.deepEqual(info.recipes, []);
  assert.equal(info.versions.length, 1);
  assert.equal(info.runs.length, 1);
  assert.equal(info.runs[0].mode, "remix");
  assert.equal(info.runs[0].state, "ready");
  assert.deepEqual(info.runs[0].checks, []);
  assert.equal(info.runs[0].tokens, 0);
  assert.doesNotMatch(JSON.stringify(info), /private/);
  assert.deepEqual(await guest("shares/manage/" + clone.id), { share: null });

  const moved = await owner(manage, { versionId: v2 });
  await guest(remix, { shareId: share.id, snapshot }, 409);
  assert.deepEqual(moved.share, { id: share.id, version: v2, seq: 2 });
  assert.deepEqual(await guest(publicPath), { title: first.title, code: second.code });
  await guest(manage, undefined, 404, "DELETE");
  assert.deepEqual(await owner(manage, undefined, 200, "DELETE"), { share: null });
  await guest(publicPath, undefined, 404);
  await guest(remix, { shareId: share.id }, 404);
  const republished = await owner(manage, publish);
  assert.notEqual(republished.share.id, share.id);
  await guest(publicPath, undefined, 404);
  await owner("projects/" + project.id, undefined, 200, "DELETE");
  await guest("shares/" + republished.share.id, undefined, 404);
  assert.deepEqual((await guest(clonePath)).code, first.code);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM quota").get().n, 0);
});

test("Remix 后可以手动保存新版本，不修改原作品也不消耗模型额度", async (t) => {
  const { owner, guest, sql } = setup(t);
  const original = await owner(remix, { sampleId: "coffee" }, 201);
  const { share } = await owner("shares/manage/" + original.id, { versionId: original.current });
  const clone = await guest(remix, { shareId: share.id }, 201);
  const path = "projects/" + clone.id;
  const { code } = await guest(path);
  const next = { ...code, html: code.html.replace("燕麦拿铁", "冰燕麦拿铁") };
  const run = await guest(path + "/runs", {
    mode: "manual",
    requestId: crypto.randomUUID(),
    prompt: "更改品名",
    code: next,
    revision: clone.revision,
    baseVersionId: clone.current,
  });
  assert.equal(run.state, "checking");
  const done = await guest(path + "/runs/" + run.id + "/checks", {
    artifactId: run.artifact,
    checks: ["页面渲染", "运行异常"].map((rule) => ({
      rule,
      source: "browser",
      status: "pass",
      durationMs: 1,
    })),
  });
  assert.equal(done.state, "ready");
  const result = await guest(path);
  assert.deepEqual(result.code, next);
  assert.equal(result.versions[0].parent, clone.current);
  assert.deepEqual((await guest("shares/" + share.id)).code, code);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM quota").get().n, 0);
});

test("Remix 只接受可信样例或有效链接，项目达到上限不会留下孤立记录", async (t) => {
  const { owner, sql } = setup(t);
  await owner(remix, { sampleId: "bad" }, 404);
  await owner(remix, { sampleId: "coffee", code: {} }, 400);
  await owner(remix, { sampleId: "coffee", shareId: crypto.randomUUID() }, 400);
  for (let i = 0; i < 30; i++) await owner(remix, { sampleId: "coffee" }, 201);
  await owner(remix, { sampleId: "garden" }, 429);
  for (const table of ["projects", "versions", "runs"])
    assert.equal(sql.prepare("SELECT count(*) AS n FROM " + table).get().n, 30);
});

// Exercise only our authored gallery fixture, never generated/shared application code.
test("精选示例通过资源检查，燕麦拿铁减回一杯后取消满减且再次加杯不会自动用券", () => {
  for (const item of gallery) assert.ok(validateCode(item.code).every((c) => c.status === "pass"));
  const { code } = gallery.find((s) => s.id === "coffee");
  const nodes = Object.fromEntries(
    Array.from(code.html.matchAll(/(?:data-testid|id)="([^"]+)"/g), ([, key]) => [
      key,
      {
        setAttribute(name, value) {
          this[name] = value;
        },
      },
    ]),
  );
  runInNewContext(
    code.js,
    {
      document: {
        getElementById: (key) => nodes[key],
        querySelector: (selector) => nodes[selector.split('"')[1]],
      },
    },
    { timeout: 1000 },
  );
  const read = () => [nodes.total.textContent, nodes.coupon.disabled, nodes.coupon["aria-pressed"]];
  assert.deepEqual(read(), ["¥25", true, "false"]);
  nodes.plus.onclick();
  assert.deepEqual(read(), ["¥50", false, "false"]);
  nodes.coupon.onclick();
  assert.deepEqual(read(), ["¥40", false, "true"]);
  nodes.minus.onclick();
  assert.deepEqual(read(), ["¥25", true, "false"]);
  nodes.plus.onclick();
  assert.deepEqual(read(), ["¥50", false, "false"]);
});
