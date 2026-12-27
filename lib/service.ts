import { z } from "zod";
import { generate, ProviderError } from "./provider";
import { plan, validateCode, type AppCode, type Check } from "./preview";
import type { Project, Run, Scenario, Finding } from "./types";

type Row = Omit<Run, "code" | "checks"> & {
  checks: string;
  candidate: string | null;
  revision: number;
};
type Draft = AppCode & { title: string };
type Env = Cloudflare.Env;
class Problem extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}
const uuid = () => crypto.randomUUID();
const conflict = () => new Problem(409, "项目已更新，请刷新后再操作。");
const unknown = () => new Problem(404, "没有找到这个项目或版本。");
const send = (p: unknown, status = 200) =>
  Response.json(p, {
    status,
    headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
const fields =
  "id, project, prompt, base, revision, scenario, state, attempt, artifact, summary, checks, problem, tokens, created, updated";
function strip(row: Row) {
  const { candidate, checks, ...rest } = row;
  const d: Draft | null = row.state === "checking" && candidate ? JSON.parse(candidate) : null;
  return {
    ...rest,
    checks: JSON.parse(checks),
    code: d ? { html: d.html, css: d.css, js: d.js } : undefined,
  };
}
const generateBody = z.object({
  requestId: z.string().uuid(),
  revision: z.number().int().min(0),
  baseVersionId: z.string().uuid().nullable(),
  scenario: z.enum(["generic", "requests-v1", "requests-v2"]).default("generic"),
  prompt: z.string().trim().min(1).max(1800),
});
const checkBody = z.object({
  artifactId: z.string().uuid(),
  checks: z
    .array(
      z.object({
        rule: z.string().min(1).max(120),
        status: z.enum(["pass", "fail", "unknown"]),
        source: z.enum(["browser", "fixture"]),
        actual: z.string().max(650).optional(),
        expected: z.string().max(650).optional(),
        durationMs: z.number().nonnegative().max(300000),
      }),
    )
    .min(1)
    .max(14),
});

async function digest(s: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
function limit(v: string | undefined, fallback: number) {
  return v && /^\d+$/.test(v) ? Math.min(500, Number(v)) : fallback;
}

// An atomic insert reserves all three counters or none, including simultaneous requests.
async function reserve(db: D1Database, env: Env, owner: string) {
  const now = Date.now();
  const scopes = [
    "lifetime",
    "day:" + Math.floor(now / 86400000),
    "visitor:" + owner + ":" + Math.floor(now / 600000),
  ];
  const r = await db
    .prepare(
      `WITH caps(k,n) AS (VALUES (?,?),(?,?),(?,?))
    INSERT INTO quota(scope,used)
    SELECT k,1 FROM caps WHERE NOT EXISTS(
      SELECT 1 FROM caps AS cap LEFT JOIN quota AS q ON cap.k=q.scope WHERE coalesce(q.used,0)>=cap.n
    ) ON CONFLICT(scope) DO UPDATE SET used=used+1`,
    )
    .bind(
      scopes[0],
      limit(env.LAYER_TOTAL_LIMIT, 100),
      scopes[1],
      limit(env.LAYER_DAILY_LIMIT, 40),
      scopes[2],
      5,
    )
    .run();
  return r.meta.changes === 3;
}

function attach(r: Row, arr: Check[]): Finding[] {
  return [
    ...JSON.parse(r.checks),
    ...arr.map((c) => ({
      ...c,
      schemaVersion: 1,
      artifactId: r.artifact,
      runId: r.id,
      attempt: r.attempt,
      evidenceRefs: [],
    })),
  ];
}
function inspector(prompt: string, base: Scenario | undefined, requested: Scenario): Scenario {
  const logs = requested !== "generic" || (base && base !== "generic");
  if (!logs) return "generic";
  if (/(?:取消|移除|删除|去掉)(?:请求)?去重/.test(prompt)) return "requests-v1";
  return base === "requests-v2" || requested === "requests-v2" || /去重|dedup/i.test(prompt)
    ? "requests-v2"
    : "requests-v1";
}
async function route(
  db: D1Database,
  env: Env,
  owner: string,
  path: string[],
  method: string,
  data: unknown,
) {
  const post = method === "POST",
    get = method === "GET",
    now = Date.now();
  const q = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
  if (path[0] !== "projects" || path.length > 4) throw unknown();
  const [, id, area, item] = path;
  const list = async () =>
    (
      await q(
        "SELECT id,title,current,revision,updated FROM projects WHERE owner=? ORDER BY updated DESC LIMIT 30",
        owner,
      ).all()
    ).results;
  if (!id && get) return send({ projects: await list() });
  if (!id && post) {
    const { title } = z.object({ title: z.string().trim().min(1).max(80) }).parse(data);
    const p = { id: uuid(), title, current: null, revision: 0, updated: now };
    const res = await q(
      `INSERT INTO projects(id,owner,title,updated) SELECT ?,?,?,?
      WHERE (SELECT count(*) FROM projects WHERE owner=?)<30`,
      p.id,
      owner,
      title,
      now,
      owner,
    ).run();
    if (!res.meta.changes) throw new Problem(429, "最多保留 30 个项目，请先删除不使用的项目。");
    return send(p, 201);
  }
  if (!id) throw unknown();
  const project = await q(
    "SELECT id,title,current,revision,updated FROM projects WHERE id=? AND owner=?",
    id,
    owner,
  ).first<Project>();
  if (!project) throw unknown();
  const version = async (vid: string) => {
    const v = await q("SELECT code,scenario FROM versions WHERE project=? AND id=?", id, vid).first<{
      code: string;
      scenario: Scenario;
    }>();
    if (!v) throw unknown();
    return { code: JSON.parse(v.code) as AppCode, scenario: v.scenario };
  };
  if (!area && method === "DELETE") {
    await q("DELETE FROM projects WHERE id=? AND owner=?", id, owner).run();
    return send({ deleted: true });
  }
  if (area === "versions" && item && get) return send(await version(item));
  if (area === "restore" && !item && post) {
    const { versionId, revision } = z
      .object({ versionId: z.string().uuid(), revision: z.number().int() })
      .parse(data);
    await version(versionId);
    const res = await q(
      `UPDATE projects SET current=?, revision=revision+1,updated=? WHERE id=? AND owner=? AND revision=?`,
      versionId,
      now,
      id,
      owner,
      revision,
    ).run();
    if (!res.meta.changes) throw conflict();
    return send({ current: versionId, revision: revision + 1 });
  }
  if (area && area !== "runs") throw unknown();
  await q(
    `UPDATE runs SET state='failed',problem='本轮已中断，可以重新发送。',candidate=NULL,updated=?
    WHERE project=? AND state IN ('generating','checking') AND (created<? OR revision <> (SELECT revision FROM projects WHERE id=?))`,
    now,
    id,
    now - 120000,
    id,
  ).run();
  if (!area && get) {
    const [meta, versions, runs, active] = await db.batch([
      q("SELECT id,title,current,revision,updated FROM projects WHERE id=? AND owner=?", id, owner),
      q(
        "SELECT id,seq,summary,created,parent,scenario,runId FROM versions WHERE project=? ORDER BY seq DESC",
        id,
      ),
      q(
        `SELECT ${fields},CASE WHEN state='checking' THEN candidate END AS candidate FROM runs WHERE project=? ORDER BY created DESC LIMIT 100`,
        id,
      ),
      q(
        "SELECT code FROM versions WHERE project=? AND id=(SELECT current FROM projects WHERE id=?)",
        id,
        id,
      ),
    ]);
    if (!meta.results[0]) throw unknown();
    return send({
      project: meta.results[0],
      versions: versions.results,
      runs: (runs.results as Row[]).reverse().map(strip),
      code: active.results[0] ? JSON.parse((active.results[0] as { code: string }).code) : null,
    });
  }
  if (area !== "runs") throw unknown();
  const read = async (rid: string) => {
    const record = await q("SELECT * FROM runs WHERE project=? AND id=?", id, rid).first<Row>();
    if (!record) throw unknown();
    return record;
  };
  const result = async (rid: string) => send(strip(await read(rid)));
  async function fail(r: Row, why: string, checks: Finding[] = JSON.parse(r.checks)) {
    await q(
      `UPDATE runs SET state='failed',problem=?,checks=?,updated=?,candidate=NULL WHERE project=? AND id=? AND attempt=? AND state=?`,
      why,
      JSON.stringify(checks),
      Date.now(),
      id,
      r.id,
      r.attempt,
      r.state,
    ).run();
    return result(r.id);
  }

  async function repair(r: Row, checks: Finding[], base?: AppCode): Promise<Response> {
    const feedback = checks
      .filter((x) => x.attempt === r.attempt && x.status !== "pass")
      .map((x) =>
        x.source === "fixture" && /^[BC] ·/.test(x.rule)
          ? x.rule + "：检查服务和请求 ID 的组合分组，按事件时间取最新，同时间保留靠后一条。"
          : [x.rule, x.expected, x.actual].filter(Boolean).join(" / "),
      )
      .join(" · ")
      .slice(0, 900);
    if (r.attempt >= 2 || Date.now() - r.created > 68000)
      return fail(r, "检查未通过，未替换可用版本。" + feedback.slice(0, 180), checks);
    const claim = await q(
      `UPDATE runs SET state='generating',attempt=2,checks=?,updated=?,artifact=NULL,candidate=NULL
      WHERE id=? AND project=? AND state=? AND attempt=1
      AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)`,
      JSON.stringify(checks),
      Date.now(),
      r.id,
      id,
      r.state,
      id,
      r.revision,
    ).run();
    if (!claim.meta.changes) return fail(r, "项目已变更，已停止修复。", checks);
    return produce(await read(r.id), base, feedback || "重新给出符合输出格式的精简完整实现。");
  }

  async function produce(r: Row, base?: AppCode, feedback?: string): Promise<Response> {
    if (!env.DEEPSEEK_API_KEY) return fail(r, "模型尚未配置。请在服务端设置密钥。");
    if (!(await reserve(db, env, owner)))
      return fail(r, "已达到当前体验额度，稍后可再试。已保存的版本仍可使用。");
    const start = Date.now();
    r.artifact = uuid();
    try {
      const { usage, summary, ...draft } = await generate({
        key: env.DEEPSEEK_API_KEY,
        model: env.DEEPSEEK_MODEL,
        prompt: r.prompt,
        base,
        feedback,
        scenario: r.scenario,
      });
      const checks = attach(r, validateCode(draft));
      await q("UPDATE runs SET tokens=tokens+? WHERE id=?", usage.input + usage.output, r.id).run();
      if (checks.some((c) => c.attempt === r.attempt && c.status !== "pass"))
        return repair(r, checks, base);
      const res = await q(
        `UPDATE runs SET state='checking', candidate=?,artifact=?,summary=?,checks=?,updated=?
        WHERE project=? AND id=? AND state='generating' AND attempt=? AND created>=?
        AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)`,
        JSON.stringify(draft),
        r.artifact,
        summary,
        JSON.stringify(checks),
        Date.now(),
        id,
        r.id,
        r.attempt,
        Date.now() - 120000,
        id,
        r.revision,
      ).run();
      if (!res.meta.changes) return fail(r, "项目已变更或生成超时，请重试。");
      return result(r.id);
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      if (err.billedTokens)
        await q("UPDATE runs SET tokens=tokens+? WHERE id=?", err.billedTokens, r.id).run();
      const checks = attach(r, [
        {
          rule: "获取完整代码",
          source: "server",
          status: "fail",
          actual: err.message,
          durationMs: Date.now() - start,
        },
      ]);
      if (["truncated", "invalid_output"].includes(err.code)) return repair(r, checks, base);
      return fail(r, err.message, checks);
    }
  }

  if (!item && post) {
    const req = generateBody.parse(data);
    const existing = await q(
      "SELECT id FROM runs WHERE project=? AND requestId=?",
      id,
      req.requestId,
    ).first<string>("id");
    if (existing) return result(existing);
    if (project.current !== req.baseVersionId || project.revision !== req.revision) throw conflict();
    const base = project.current ? await version(project.current) : undefined;
    const scenario = inspector(req.prompt, base?.scenario, req.scenario);
    const rid = uuid();
    const inserted = await q(
      `INSERT OR IGNORE INTO runs(id,project,requestId,prompt,base,revision,scenario,state,attempt,created,updated)
      SELECT ?,?,?,?,?,?,?,'generating',1,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)
      AND NOT EXISTS (SELECT 1 FROM runs WHERE project=? AND state IN ('generating','checking'))`,
      rid,
      id,
      req.requestId,
      req.prompt,
      project.current,
      req.revision,
      scenario,
      now,
      now,
      id,
      req.revision,
      id,
    ).run();
    if (!inserted.meta.changes) {
      const prior = await q(
        "SELECT id FROM runs WHERE project=? AND requestId=?",
        id,
        req.requestId,
      ).first<string>("id");
      if (prior) return result(prior);
      throw new Problem(409, "此项目正在生成或已有更新，请稍后刷新。");
    }
    return produce(await read(rid), base?.code);
  }
  if (!item) throw unknown();
  const r = await read(item);
  if (get) return send(strip(r));
  if (!post) throw unknown();
  const body = checkBody.parse(data);
  if (r.state !== "checking") return result(item);
  if (r.artifact !== body.artifactId || !r.candidate || project.revision !== r.revision)
    throw conflict();
  const required = plan(r.scenario);
  const observed = body.checks.map((c): Check => {
    const expected = required.find((v) => v.rule === c.rule)?.expected;
    if (c.source !== "fixture" || expected === undefined) return c;
    if (c.status === "unknown") return { ...c, expected };
    return { ...c, expected, status: c.actual === expected && c.status === "pass" ? "pass" : "fail" };
  });
  const sufficient =
    ["页面渲染", "运行异常"].every((name) =>
      observed.some((c) => c.source === "browser" && c.rule === name),
    ) && required.every((v) => observed.some((c) => c.source === "fixture" && c.rule === v.rule));
  if (!sufficient && !observed.some((c) => c.status !== "pass"))
    throw new Problem(400, "检查项不完整，请刷新后重试。");
  const checks = attach(r, observed);
  const draft: Draft = JSON.parse(r.candidate);
  const code = { html: draft.html, css: draft.css, js: draft.js };
  if (observed.some((c) => c.status === "unknown"))
    return fail(r, "浏览器未能完成检查，请保持页面在前台。未额外调用模型。", checks);
  if (!sufficient || observed.some((c) => c.status !== "pass")) return repair(r, checks, code);

  // The version insert gates the entire transaction. Every subsequent update tests
  // the same candidate so a stale tab can neither publish nor advance the pointer.
  const [inserted] = await db.batch([
    q(
      `INSERT OR IGNORE INTO versions(id,project,runId,parent,seq,code,scenario,summary,created)
      SELECT ?,?,?,?,(SELECT coalesce(max(seq),0)+1 FROM versions WHERE project=?),?,?,?,?
      WHERE EXISTS(SELECT 1 FROM runs r JOIN projects p ON p.id=r.project
        WHERE r.id=? AND r.artifact=? AND r.state='checking' AND p.revision=r.revision AND p.owner=? AND r.created>=?)`,
      r.artifact,
      id,
      r.id,
      r.base,
      id,
      JSON.stringify(code),
      r.scenario,
      r.summary,
      now,
      r.id,
      r.artifact,
      owner,
      now - 120000,
    ),
    q(
      `UPDATE projects SET current=?,revision=revision+1,updated=?,title=CASE WHEN current IS NULL THEN ? ELSE title END
      WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM versions WHERE id=? AND project=?)`,
      r.artifact,
      now,
      draft.title,
      id,
      r.revision,
      r.artifact,
      id,
    ),
    q(
      `UPDATE runs SET state='ready',candidate=NULL,checks=?,updated=? WHERE id=? AND artifact=? AND state='checking'
      AND EXISTS(SELECT 1 FROM projects WHERE id=? AND current=?)`,
      JSON.stringify(checks),
      now,
      r.id,
      r.artifact,
      id,
      r.artifact,
    ),
  ]);
  if (!inserted.meta.changes && (await read(r.id)).state !== "ready") throw conflict();
  return result(r.id);
}

export async function serve(request: Request, env: Env): Promise<Response> {
  try {
    if (!env.DB) throw new Problem(503, "项目存储暂不可用。");
    const url = new URL(request.url),
      method = request.method;
    if (method !== "GET" && request.headers.get("origin") !== url.origin)
      throw new Problem(403, "仅接受本站操作。");
    const cookie = /(?:^|;\s*)layer_sid=([a-f0-9]{64})(?:;|$)/.exec(
      request.headers.get("cookie") || "",
    );
    const token = cookie?.[1] ?? (uuid() + uuid()).replaceAll("-", "");
    let data: unknown;
    if (method === "POST") {
      if (!request.headers.get("content-type")?.includes("application/json"))
        throw new Problem(415, "请提交 JSON。");
      if (Number(request.headers.get("content-length") || 0) > 50000)
        throw new Problem(413, "输入过长。");
      const raw = await request.text();
      if (raw.length > 32000) throw new Problem(413, "输入过长。");
      data = JSON.parse(raw);
    }
    const path = url.pathname.split("/").filter(Boolean).slice(1);
    if (path.length === 5 && path[2] === "runs" && path[4] === "checks" && method === "POST")
      path.pop();
    else if (path.length === 4 && path[2] === "runs" && method === "POST") throw unknown();
    const res = await route(env.DB, env, await digest(token), path, method, data);
    if (!cookie)
      res.headers.append(
        "Set-Cookie",
        "layer_sid=" +
          token +
          "; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax" +
          (url.protocol === "https:" ? "; Secure" : ""),
      );
    return res;
  } catch (e) {
    if (e instanceof Problem) return send({ error: e.message }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return send({ error: "请求格式有误，请刷新后重试。" }, 400);
    console.error("Layer service error", e instanceof Error ? e.name : "Unknown");
    return send({ error: "服务暂时不可用，请稍后重试。" }, 500);
  }
}
