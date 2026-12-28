import { compatibleSnapshot } from "./snapshot-compat";
import { z } from "zod";
import { shareRoute } from "./sharing";
import { liveResponse, type Emit } from "./live-response";
import { recipeBody, auditRecipe, codeBody, ruleName } from "./acceptance";
import type { Recipe } from "./studio-bridge";
import type { Trace, Choice } from "./types";
import { generate, ProviderError } from "./provider";
import { legacySources } from "./file-policy";
import { plan, validateCode, type AppCode, type Check } from "./preview";
import type { Project, Run, Scenario, Finding } from "./types";

type Row = Omit<Run, "code" | "checks" | "timeline"> & {
  checks: string;
  timeline: string;
  candidate: string | null;
  revision: number;
};
type Draft = AppCode & { title: string; reference?: AppCode };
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
  "id, project, prompt, base, revision, scenario, mode, timeline, state, attempt, artifact, summary, checks, problem, tokens, created, updated";
function strip(row: Row, recipes: Recipe[]) {
  const { candidate, checks, ...rest } = row;
  const d: (Draft & { choices?: Choice[] }) | null =
    row.state === "checking" && candidate ? JSON.parse(candidate) : null;
  return {
    ...rest,
    checks: JSON.parse(checks),
    timeline: JSON.parse(row.timeline || "[]"),
    recipes: d ? recipes : undefined,
    choices: d?.choices,
    code: d ? codeBody.parse(d) : undefined,
  };
}
const generateBody = z.object({
  mode: z.enum(["model", "manual", "race", "merge"]).default("model"),
  code: codeBody.optional(),
  referenceId: z.string().uuid().optional(),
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
    .max(19),
});

async function digest(s: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
function limit(v: string | undefined, fallback: number) {
  return v && /^\d+$/.test(v) ? Math.min(500, Number(v)) : fallback;
}

const dayMs = 86_400_000;
const visitorMs = 600_000;

function nextWindow(now: number, windowMs: number) {
  const reset = (Math.floor(now / windowMs) + 1) * windowMs;
  // Absolute times remain meaningful when a saved run is revisited later.
  return new Date(reset + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}

// One atomic insert reserves all three counters or none, including simultaneous requests.
async function reserve(db: D1Database, env: Env, owner: string, count: 1 | 2) {
  const now = Date.now();
  const scopes = [
    "lifetime",
    "day:" + Math.floor(now / dayMs),
    "visitor:" + owner + ":" + Math.floor(now / visitorMs),
  ];
  const caps = [limit(env.LAYER_TOTAL_LIMIT, 100), limit(env.LAYER_DAILY_LIMIT, 40), 16];
  const r = await db
    .prepare(
      `WITH caps(k,n) AS (VALUES (?,?),(?,?),(?,?))
    INSERT INTO quota(scope,used)
    SELECT k,? FROM caps WHERE NOT EXISTS(
      SELECT 1 FROM caps AS cap LEFT JOIN quota AS q ON cap.k=q.scope WHERE coalesce(q.used,0)+?>cap.n
    ) ON CONFLICT(scope) DO UPDATE SET used=used+excluded.used`,
    )
    .bind(scopes[0], caps[0], scopes[1], caps[1], scopes[2], caps[2], count, count)
    .run();
  if (r.meta.changes === 3) return null;

  // Explain a rejection only after the write has refused it. Never expose a
  // scope key or use this read to authorize another request.
  const { results } = await db
    .prepare("SELECT scope,used FROM quota WHERE scope IN (?,?,?)")
    .bind(...scopes)
    .all<{ scope: string; used: number }>();
  const used = new Map(results.map((row) => [row.scope, row.used]));
  const left = scopes.map((scope, i) => caps[i] - (used.get(scope) ?? 0));
  const single = count === 2 && left.every((n) => n >= 1) ? "当前可改用单方案。" : "";
  // Prefer the longest blocking limit when more than one is exhausted.
  if (left[0] < count) return "全站累计额度不足，需调整额度后再试。" + single;
  if (caps[1] < count) return "全站每日额度不足，需调整额度后再试。" + single;
  const daily = left[1] < count;
  const cause = daily ? "全站当日额度不足" : "当前访客的 10 分钟额度不足";
  return (
    cause + "，请在北京时间 " + nextWindow(now, daily ? dayMs : visitorMs) + " 后再试。" + single
  );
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
// Count the actual changes after merging. Model summaries are descriptive,
// not the source of truth for which files were preserved or removed.
function fileChanges(base: AppCode | undefined, files: Record<string, string>) {
  const paths = Object.keys(files);
  if (!base?.files && !base?.react) return "共 " + paths.length + " 个源码文件";
  const before: Record<string, string> = base.files ?? legacySources(base.react!, base.css);
  const added = paths.filter((path) => !Object.hasOwn(before, path)).length;
  const changed = paths.filter(
    (path) => Object.hasOwn(before, path) && before[path] !== files[path],
  ).length;
  const removed = Object.keys(before).filter((path) => !Object.hasOwn(files, path)).length;
  return (
    "共 " + paths.length + " 个文件 · 新增 " + added + " · 修改 " + changed + " · 删除 " + removed
  );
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
  emit?: Emit,
) {
  if (path[0] === "shares") return shareRoute(db, owner, path, method, data);
  const timeline: Trace[] = [];
  function event(label: string, note?: string, key?: string, failed?: boolean) {
    const entry = { at: Date.now(), label, note, key, failed };
    if (!key) timeline.push(entry);
    emit?.(entry);
  }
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
    "SELECT id,title,current,revision,updated,recipes FROM projects WHERE id=? AND owner=?",
    id,
    owner,
  ).first<Project & { recipes: string }>();
  if (!project) throw unknown();
  const recipes: Recipe[] = JSON.parse(project.recipes);
  if (area === "recipes" && !item && post) {
    const body = recipeBody.parse(data);
    const changed = await q(
      `UPDATE projects SET recipes=?,revision=revision+1,updated=? WHERE id=? AND owner=? AND revision=? AND current IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM runs WHERE project=? AND state IN ('generating','checking') AND created>=?)`,
      JSON.stringify(body.recipes),
      now,
      id,
      owner,
      body.revision,
      id,
      now - 600000,
    ).run();
    if (!changed.meta.changes) throw conflict();
    return send({ recipes: body.recipes, revision: body.revision + 1 });
  }
  const version = async (vid: string, includeOriginal = false) => {
    const v = await q(
      "SELECT code,scenario FROM versions WHERE project=? AND id=?",
      id,
      vid,
    ).first<{
      code: string;
      scenario: Scenario;
    }>();
    if (!v) throw unknown();
    return {
      code: compatibleSnapshot(JSON.parse(v.code) as AppCode, includeOriginal),
      scenario: v.scenario,
    };
  };
  if (!area && method === "DELETE") {
    await q("DELETE FROM projects WHERE id=? AND owner=?", id, owner).run();
    return send({ deleted: true });
  }
  if (area === "versions" && item && get) return send(await version(item, true));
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
    WHERE project=? AND state IN ('generating','checking') AND (created < ?-CASE WHEN mode='race' AND state='checking' THEN 600000 ELSE 120000 END OR revision <> (SELECT revision FROM projects WHERE id=?))`,
    now,
    id,
    now,
    id,
  ).run();
  if (!area && get) {
    const [meta, versions, runs, active] = await db.batch([
      q(
        "SELECT id,title,current,revision,updated,recipes FROM projects WHERE id=? AND owner=?",
        id,
        owner,
      ),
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
    const { recipes: stored, ...metaProject } = meta.results[0] as Project & { recipes: string };
    const currentRecipes = JSON.parse(stored);
    return send({
      project: metaProject,
      recipes: currentRecipes,
      versions: versions.results,
      runs: (runs.results as Row[]).reverse().map((row) => strip(row, currentRecipes)),
      code: active.results[0]
        ? compatibleSnapshot(JSON.parse((active.results[0] as { code: string }).code), true)
        : null,
    });
  }
  if (area !== "runs") throw unknown();
  const read = async (rid: string) => {
    const record = await q("SELECT * FROM runs WHERE project=? AND id=?", id, rid).first<Row>();
    if (!record) throw unknown();
    return record;
  };
  const result = async (rid: string) => {
    if (timeline.length) {
      const previous = await read(rid);
      const history: Trace[] = JSON.parse(previous.timeline || "[]");
      await q(
        "UPDATE runs SET timeline=? WHERE project=? AND id=?",
        JSON.stringify([...history, ...timeline].slice(-32)),
        id,
        rid,
      ).run();
    }
    return send(strip(await read(rid), recipes));
  };
  async function fail(r: Row, why: string, checks: Finding[] = JSON.parse(r.checks)) {
    event("已停止", why.slice(0, 130), undefined, true);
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

  async function repair(
    r: Row,
    checks: Finding[],
    base?: AppCode,
    reference?: AppCode,
  ): Promise<Response> {
    const feedback = checks
      .filter((x) => x.attempt === r.attempt && x.status !== "pass")
      .map((x) =>
        x.rule.startsWith("录制 · ")
          ? "用户录制的回归步骤未通过，核对原有控件、计算结果和事件绑定，保留稳定控件标识。"
          : x.source === "fixture" && /^[BC] ·/.test(x.rule)
            ? x.rule + "：检查服务和请求 ID 的组合分组，按事件时间取最新，同时间保留靠后一条。"
            : [x.rule, x.expected, x.actual].filter(Boolean).join(" / "),
      )
      .join(" · ")
      .slice(0, 900);
    if (
      r.mode === "manual" ||
      r.mode === "race" ||
      r.attempt >= 2 ||
      Date.now() - r.created > 68000
    )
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
    event("开始一次自动修复", "重新检查修改后的候选");
    return produce(
      await read(r.id),
      base,
      feedback || "重新给出符合输出格式的精简完整实现。",
      reference,
    );
  }

  async function produce(
    r: Row,
    base?: AppCode,
    feedback?: string,
    reference?: AppCode,
  ): Promise<Response> {
    if (!env.DEEPSEEK_API_KEY) return fail(r, "模型尚未配置。请在服务端设置密钥。");
    const blocked = await reserve(db, env, owner, r.mode === "race" ? 2 : 1);
    if (blocked) {
      const context =
        r.mode === "race" ? "双方案需要 2 次调用。" : r.attempt > 1 ? "未执行自动修复。" : "";
      return fail(r, context + blocked + "已保存的版本仍可使用。");
    }
    if (r.mode === "race") return produceRace(r, base);
    event("已预留 1 次调用", r.attempt > 1 ? "自动修复" : "DeepSeek · Flash");
    const start = Date.now();
    r.artifact = uuid();
    try {
      const { usage, summary, ...draft } = await generate({
        key: env.DEEPSEEK_API_KEY,
        model: env.DEEPSEEK_MODEL,
        prompt: r.prompt,
        base,
        feedback,
        reference,
        onProgress: emit
          ? (size) => event("正在生成代码", size.toLocaleString() + " 字符", "model")
          : undefined,
        scenario: r.scenario,
      });
      event(
        "收到完整代码 · React",
        Math.round((Date.now() - start) / 100) / 10 +
          " 秒 · " +
          (usage.input + usage.output) +
          " tokens",
      );
      const checks = attach(r, validateCode(draft, r.base ? "" : r.prompt));
      await q("UPDATE runs SET tokens=tokens+? WHERE id=?", usage.input + usage.output, r.id).run();
      if (checks.some((c) => c.attempt === r.attempt && c.status !== "pass"))
        return repair(r, checks, draft, reference);
      const res = await q(
        `UPDATE runs SET state='checking', candidate=?,artifact=?,summary=?,checks=?,updated=?
        WHERE project=? AND id=? AND state='generating' AND attempt=? AND created>=?
        AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)`,
        JSON.stringify({ ...draft, reference }),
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
      event("结构检查通过", fileChanges(base, draft.files));
      return result(r.id);
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      if (err.billedTokens)
        await q("UPDATE runs SET tokens=tokens+? WHERE id=?", err.billedTokens, r.id).run();
      event("模型调用未完成", err.message, undefined, true);
      const checks = attach(r, [
        {
          rule: "获取完整代码",
          source: "server",
          status: "fail",
          actual: err.message,
          durationMs: Date.now() - start,
        },
      ]);
      if (["truncated", "invalid_output"].includes(err.code))
        return repair(r, checks, base, reference);
      return fail(r, err.message, checks);
    }
  }

  async function produceRace(r: Row, base?: AppCode): Promise<Response> {
    event("已预留 2 次调用", "并行生成 · 不自动重试");
    const designs = [
      ["A · 轻盈简洁", "轻盈克制的浅色设计，清楚留白，步骤精简，尽量把核心操作放在第一屏。"],
      ["B · 强调对比", "深色高对比设计，采用完全不同的布局，用亮色突出关键结果，突出可视化。"],
    ];
    const options: Choice[] = await Promise.all(
      designs.map(async ([label, style], i) => {
        const started = Date.now();
        const slot = { id: uuid(), label, title: "", summary: "", ms: 0, tokens: 0 };
        try {
          const { title, summary, usage, ...code } = await generate({
            key: env.DEEPSEEK_API_KEY!,
            model: env.DEEPSEEK_MODEL,
            base,
            scenario: r.scenario,
            prompt: r.prompt + "\n本次设计方向（在不违背用户要求的前提下）" + style,
            onProgress: emit
              ? (size) => event(label, size.toLocaleString() + " 字符", "branch" + i)
              : undefined,
          });
          const issue = validateCode(code, r.base ? "" : r.prompt).find((c) => c.status !== "pass");
          const tokens = usage.input + usage.output;
          event(
            label,
            issue?.actual || fileChanges(base, code.files) + " · " + tokens + " tokens",
            undefined,
            !!issue,
          );
          return {
            ...slot,
            ms: Date.now() - started,
            title,
            summary,
            tokens,
            code: issue ? undefined : code,
            error: issue?.actual,
          };
        } catch (e) {
          const error = e instanceof ProviderError ? e.message : "方案生成中断";
          event(label, error, undefined, true);
          return {
            ...slot,
            ms: Date.now() - started,
            error,
            tokens: e instanceof ProviderError ? e.billedTokens : 0,
          };
        }
      }),
    );
    await q(
      "UPDATE runs SET tokens=? WHERE id=?",
      options.reduce((total, o) => total + o.tokens, 0),
      r.id,
    ).run();
    const first = options.find((o) => o.code);
    if (!first) return fail(r, "两个方案均未生成可用页面。" + (options[0].error || ""));
    const res = await q(
      `UPDATE runs SET state='checking',candidate=?,artifact=?,summary=?,updated=? WHERE project=? AND id=? AND state='generating' AND created>=?
       AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)`,
      JSON.stringify({ ...first.code, title: first.title, choices: options }),
      uuid(),
      "请对比后选择一个已通过检查的方案。",
      Date.now(),
      id,
      r.id,
      Date.now() - 120000,
      id,
      r.revision,
    ).run();
    if (!res.meta.changes) return fail(r, "项目已更新，未替换当前版本。");
    return result(r.id);
  }

  if (!item && post) {
    const req = generateBody.parse(data);
    const existing = await q(
      "SELECT id FROM runs WHERE project=? AND requestId=?",
      id,
      req.requestId,
    ).first<string>("id");
    if (existing) return result(existing);
    if (project.current !== req.baseVersionId || project.revision !== req.revision)
      throw conflict();
    const base = project.current ? await version(project.current) : undefined;
    if (req.mode === "manual" && (!base || !req.code))
      throw new Problem(400, "请从已有版本开始编辑。");
    if (
      req.mode === "manual" &&
      !req.code?.files &&
      (base?.code.files || (base?.code.react && !req.code?.react))
    )
      throw new Problem(400, "请保留 React 项目的源文件。");
    if (req.mode === "merge" && (!base || !req.referenceId || req.referenceId === project.current))
      throw new Problem(400, "请选择另一版本作为参考。");
    const reference = req.mode === "merge" ? await version(req.referenceId!) : undefined;
    const scenario =
      req.mode === "manual" ? base!.scenario : inspector(req.prompt, base?.scenario, req.scenario);
    event(
      base ? "已读取当前版本" : "已接收新需求",
      reference ? "已附加参考版本" : recipes.length ? recipes.length + " 条录制用例" : "",
    );
    const rid = uuid();
    const inserted = await q(
      `INSERT OR IGNORE INTO runs(id,project,requestId,prompt,base,revision,scenario,mode,state,attempt,created,updated)
      SELECT ?,?,?,?,?,?,?,?,'generating',1,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)
      AND NOT EXISTS (SELECT 1 FROM runs WHERE project=? AND state IN ('generating','checking'))`,
      rid,
      id,
      req.requestId,
      req.prompt,
      project.current,
      req.revision,
      scenario,
      req.mode,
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
    const row = await read(rid);
    if (req.mode === "manual" && req.code) {
      row.artifact = uuid();
      const checks = attach(row, validateCode(req.code));
      if (checks.some((c) => c.status !== "pass"))
        return fail(row, "编辑未通过结构检查，未替换当前版本。", checks);
      const res = await q(
        `UPDATE runs SET state='checking',candidate=?,artifact=?,summary=?,checks=?,updated=? WHERE id=? AND state='generating' AND EXISTS(SELECT 1 FROM projects WHERE id=? AND revision=?)`,
        JSON.stringify({ ...req.code, title: project.title }),
        row.artifact,
        req.prompt.slice(0, 250),
        JSON.stringify(checks),
        Date.now(),
        rid,
        id,
        row.revision,
      ).run();
      if (!res.meta.changes) return fail(row, "当前版本已更新，请重新编辑。");
      event("手动编辑已通过结构检查", "未调用模型");
      return result(rid);
    }
    return produce(row, base?.code, undefined, reference?.code);
  }
  if (!item) throw unknown();
  let r = await read(item);
  if (get) return send(strip(r, recipes));
  if (!post) throw unknown();
  if (r.state !== "checking") return result(item);
  const choices: Choice[] | undefined =
    r.mode === "race" && r.candidate ? JSON.parse(r.candidate).choices : undefined;
  if (choices && (data as { cancel?: boolean })?.cancel === true)
    return fail(r, "已放弃本轮方案，未改动项目。");
  const body = checkBody.parse(data);
  if (choices) {
    const pick = choices.find((o) => o.id === body.artifactId);
    if (!pick?.code || pick.error || r.revision !== project.revision) throw conflict();
    const staticTests = validateCode(pick.code);
    if (staticTests.some((c) => c.status !== "pass"))
      throw new Problem(400, "此方案未通过结构检查。");
    const pinned = await q(
      `UPDATE runs SET artifact=?,candidate=?,checks=?,summary=? WHERE project=? AND id=? AND state='checking' AND artifact=?`,
      pick.id,
      JSON.stringify({ ...pick.code, title: pick.title }),
      JSON.stringify(attach({ ...r, artifact: pick.id }, staticTests)),
      pick.label + " · " + pick.summary,
      id,
      item,
      r.artifact,
    ).run();
    if (!pinned.meta.changes) throw conflict();
    event("已选择 " + pick.label, pick.tokens + " tokens");
    r = await read(item);
  }
  if (r.artifact !== body.artifactId || !r.candidate || project.revision !== r.revision)
    throw conflict();
  const required = plan(r.scenario);
  const observed = body.checks.map((c): Check => {
    if (c.source === "browser") return auditRecipe(c, recipes);
    const expected = required.find((v) => v.rule === c.rule)?.expected;
    if (c.source !== "fixture" || expected === undefined) return c;
    if (c.status === "unknown") return { ...c, expected };
    return {
      ...c,
      expected,
      status: c.actual === expected && c.status === "pass" ? "pass" : "fail",
    };
  });
  const sufficient =
    ["页面渲染", "运行异常"].every((name) =>
      observed.some((c) => c.source === "browser" && c.rule === name),
    ) &&
    recipes.every((rec) =>
      observed.some((c) => c.source === "browser" && c.rule === ruleName(rec)),
    ) &&
    required.every((v) => observed.some((c) => c.source === "fixture" && c.rule === v.rule));
  if (!sufficient && !observed.some((c) => c.status !== "pass"))
    throw new Problem(400, "检查项不完整，请刷新后重试。");
  event(
    "浏览器验收",
    observed.filter((c) => c.status === "pass").length + " / " + observed.length + " 项通过",
    undefined,
    observed.some((c) => c.status !== "pass"),
  );
  const checks = attach(r, observed);
  const draft: Draft = JSON.parse(r.candidate);
  const code = codeBody.parse(draft);
  if (observed.some((c) => c.status === "unknown"))
    return fail(
      r,
      observed.some((c) => c.status === "unknown" && c.rule.startsWith("录制 · "))
        ? "未能重放录制用例，请检查控件或重新录制。已保留原版本。"
        : "浏览器未能完成检查，请保持页面在前台。未额外调用模型。",
      checks,
    );
  if (!sufficient || observed.some((c) => c.status !== "pass"))
    return repair(r, checks, code, draft.reference);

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
      now - (r.mode === "race" ? 600000 : 120000),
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
  if (inserted.meta.changes) event("版本已保存", "回归检查通过");
  return result(r.id);
}

function asError(e: unknown) {
  if (e instanceof Problem) return send({ error: e.message }, e.status);
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    return send({ error: "请求格式有误，请刷新后重试。" }, 400);
  console.error("Layer service error", e instanceof Error ? e.name : "Unknown");
  return send({ error: "服务暂时不可用，请稍后重试。" }, 500);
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
      if (Number(request.headers.get("content-length") || 0) > 180000)
        throw new Problem(413, "输入过长。");
      const raw = await request.text();
      if (raw.length > 54000) throw new Problem(413, "输入过长。");
      data = JSON.parse(raw);
    }
    const path = url.pathname.split("/").filter(Boolean).slice(1);
    if (path.length === 5 && path[2] === "runs" && path[4] === "checks" && method === "POST")
      path.pop();
    else if (path.length === 4 && path[2] === "runs" && method === "POST") throw unknown();
    const owner = await digest(token);
    if (
      cookie &&
      method === "POST" &&
      path[0] === "projects" &&
      path[2] === "runs" &&
      request.headers.get("accept") === "application/x-ndjson"
    )
      return liveResponse((emit) => route(env.DB!, env, owner, path, method, data, emit), asError);
    const res = await route(env.DB, env, owner, path, method, data);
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
    return asError(e);
  }
}
