import { compatibleSnapshot } from "./snapshot-compat";
import { z } from "zod";
import { codeBody } from "./acceptance";
import { gallery } from "./gallery";
import { validateCode, type AppCode } from "./preview";
import type { Scenario } from "./types";

const id = z.string().uuid();
const publishBody = z.object({ versionId: id }).strict();
const remixBody = z.union([
  z.object({ shareId: id, snapshot: z.string().length(64).optional() }).strict(),
  z.object({ sampleId: z.string() }).strict(),
]);

const send = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
const missing = () => send({ error: "找不到这个作品，链接可能已撤销。" }, 404);
const invalid = () => send({ error: "请检查作品或版本编号。" }, 400);

type Source = { title: string; code: AppCode; version: string | null; scenario: Scenario };

// Bind the Remix button to the bytes the visitor actually saw, without
// exposing an internal version ID or a mutable project revision.
async function snapshotTag(source: Source) {
  const bytes = new TextEncoder().encode(JSON.stringify([source.title, source.code]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readShared(db: D1Database, token: string): Promise<Source | null> {
  const row = await db
    .prepare(
      `SELECT p.title, v.code, v.scenario, v.id AS version FROM shares s
       JOIN projects p ON p.id=s.project JOIN versions v ON v.id=s.version AND v.project=s.project
       WHERE s.id=?`,
    )
    .bind(token)
    .first<Omit<Source, "code"> & { code: string }>();
  if (!row) return null;
  // Strip private metadata and reject mixed formats or invalid file paths
  // before a snapshot becomes public or is copied into another project.
  const code = codeBody.safeParse(JSON.parse(row.code));
  if (!code.success || validateCode(code.data).some((check) => check.status !== "pass")) return null;
  return { ...row, code: compatibleSnapshot(code.data) };
}

async function remix(db: D1Database, owner: string, data: unknown) {
  const body = remixBody.safeParse(data);
  if (!body.success) return invalid();
  const shareId = "shareId" in body.data ? body.data.shareId : null;
  const sampleId = "sampleId" in body.data ? body.data.sampleId : null;
  const sample = gallery.find((item) => item.id === sampleId);
  const source: Source | null = sample
    ? { ...sample, scenario: sample.id === "inspector" ? "requests-v2" : "generic", version: null }
    : shareId
      ? await readShared(db, shareId)
      : null;
  if (!source) return missing();

  if (
    "snapshot" in body.data &&
    body.data.snapshot &&
    body.data.snapshot !== (await snapshotTag(source))
  )
    return send({ error: "分享内容已更新，请刷新页面查看新版后再复制。" }, 409);

  const project = crypto.randomUUID();
  const current = crypto.randomUUID();
  const run = crypto.randomUUID();
  const now = Date.now();
  const title = source.title;
  const prompt = sample ? "从内置示例创建副本" : "从分享作品创建副本";
  const summary = "复制了版本源码，可以继续修改。未调用模型，未执行新检查。";
  const q = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);

  // D1 batches are atomic. Recheck the grant inside the same transaction as
  // the quota check. Never transfer an owner's messages, recipes or run IDs.
  const [inserted] = await db.batch([
    q(
      `INSERT INTO projects(id,owner,title,current,revision,updated)
       SELECT ?,?,?,?,1,? WHERE (SELECT count(*) FROM projects WHERE owner=?)<30
       AND (? IS NULL OR EXISTS(SELECT 1 FROM shares WHERE id=? AND version=?))`,
      project,
      owner,
      title,
      current,
      now,
      owner,
      shareId,
      shareId,
      source.version,
    ),
    q(
      `INSERT INTO runs(id,project,requestId,prompt,revision,scenario,state,mode,attempt,artifact,summary,created,updated)
       SELECT ?,id,?,?,0,?,'ready','remix',1,?,?,?,? FROM projects WHERE id=? AND owner=?`,
      run,
      crypto.randomUUID(),
      prompt,
      source.scenario,
      current,
      summary,
      now,
      now,
      project,
      owner,
    ),
    q(
      `INSERT INTO versions(id,project,runId,seq,code,scenario,summary,created)
       SELECT ?,id,?,1,?,?,?,? FROM projects WHERE id=? AND owner=?`,
      current,
      run,
      JSON.stringify(source.code),
      source.scenario,
      summary,
      now,
      project,
      owner,
    ),
  ]);
  if (!inserted.meta.changes) {
    if (
      shareId &&
      !(await q("SELECT 1 FROM shares WHERE id=? AND version=?", shareId, source.version).first())
    )
      return missing();
    return send({ error: "最多保留 30 个项目，请先删除不使用的项目。" }, 429);
  }
  return send({ id: project, title, current, revision: 1, updated: now }, 201);
}

export async function shareRoute(
  db: D1Database,
  owner: string,
  path: string[],
  method: string,
  data: unknown,
): Promise<Response> {
  const [, action, project] = path;
  if (path[0] !== "shares") return missing();
  if (path.length === 2 && method === "POST" && action === "remix") return remix(db, owner, data);
  if (path.length === 2 && method === "GET" && id.safeParse(action).success) {
    const source = await readShared(db, action);
    if (!source) return missing();
    const response = send({ title: source.title, code: source.code });
    response.headers.set("x-layer-snapshot", await snapshotTag(source));
    return response;
  }

  if (path.length !== 3 || action !== "manage" || !id.safeParse(project).success) return missing();
  const q = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
  if (!(await q("SELECT 1 FROM projects WHERE id=? AND owner=?", project, owner).first()))
    return missing();

  if (method === "DELETE") {
    await q(
      "DELETE FROM shares WHERE project=? AND EXISTS(SELECT 1 FROM projects WHERE id=? AND owner=?)",
      project,
      project,
      owner,
    ).run();
    return send({ share: null });
  }
  if (method === "POST") {
    const body = publishBody.safeParse(data);
    if (!body.success) return invalid();
    // Moving a live link is explicit. Re-publishing after DELETE always mints a new token.
    const result = await q(
      `INSERT INTO shares(id,project,version,created)
       SELECT ?,p.id,v.id,? FROM projects p JOIN versions v ON v.project=p.id
       WHERE p.id=? AND p.owner=? AND v.id=?
       ON CONFLICT(project) DO UPDATE SET version=excluded.version`,
      crypto.randomUUID(),
      Date.now(),
      project,
      owner,
      body.data.versionId,
    ).run();
    if (!result.meta.changes) return missing();
  } else if (method !== "GET") return missing();
  const share = await q(
    `SELECT s.id,s.version,v.seq FROM shares s JOIN projects p ON p.id=s.project
     JOIN versions v ON v.id=s.version AND v.project=s.project WHERE p.id=? AND p.owner=?`,
    project,
    owner,
  ).first();
  return send({ share });
}
