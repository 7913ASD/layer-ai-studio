import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Ajv from "ajv";
import { plan, validateCode } from "../lib/preview.ts";

const ajv = new Ajv();
const schema = (name) =>
  ajv.compile(
    JSON.parse(readFileSync(new URL("../contracts/" + name + ".schema.json", import.meta.url), "utf8")),
  );
const isArtifact = schema("artifact");
const isCheck = schema("check");

// Never execute the payload. This inspects a record, not the truth of browser input.
export function verify(record) {
  if (
    record?.schemaVersion !== 1 ||
    !Array.isArray(record.checks) ||
    ![1, 2].includes(record.attempt) ||
    !["generic", "requests-v1", "requests-v2"].includes(record.scenario) ||
    !["ready", "failed", "checking", "generating"].includes(record.state) ||
    typeof record.runId !== "string" ||
    !record.runId
  )
    throw Error("无效的检查记录");
  const { artifact, checks, runId, attempt, artifactId, scenario, state } = record;
  if (
    artifact !== null &&
    (!isArtifact(artifact) ||
      artifact.id !== artifactId ||
      artifact.runId !== runId ||
      state !== "ready")
  )
    throw Error("产物与记录不匹配");
  if (artifact?.payload?.files && validateCode(artifact.payload).some((c) => c.status !== "pass"))
    throw Error("产物文件清单或模块依赖无效");
  const ids = new Map();
  for (const c of checks) {
    if (
      !isCheck(c) ||
      c.runId !== runId ||
      c.attempt > attempt ||
      (c.attempt === attempt && artifactId && c.artifactId !== artifactId)
    )
      throw Error("检查格式或关联错误");
    if (ids.has(c.attempt) && ids.get(c.attempt) !== c.artifactId)
      throw Error("同一次尝试出现了多个候选");
    ids.set(c.attempt, c.artifactId);
  }
  if (new Set(ids.values()).size !== ids.size) throw Error("不同尝试重复使用候选");
  if (state !== "ready") return { state, passed: false };
  const last = checks.filter((c) => c.attempt === attempt);
  const recorded = record.recordedRules === undefined ? [] : record.recordedRules;
  const observed = last.filter((c) => c.source === "browser" && c.rule.startsWith("录制 · "));
  if (
    !Array.isArray(recorded) ||
    recorded.length > 5 ||
    recorded.length !== observed.length ||
    recorded.some(
      (r) =>
        typeof r?.rule !== "string" ||
        !r.rule.startsWith("录制 · ") ||
        typeof r.expected !== "string" ||
        !r.expected.trim() ||
        !observed.some(
          (c) => c.rule === r.rule && c.expected === r.expected && c.actual === r.expected,
        ),
    ) ||
    new Set(recorded.map((r) => r.rule)).size !== recorded.length
  )
    throw Error("录制用例缺失或结果不匹配");
  const required = [
    { source: "server", rule: "页面结构与资源" },
    { source: "browser", rule: "页面渲染" },
    { source: "browser", rule: "运行异常" },
    ...plan(scenario).map((step) => ({ source: "fixture", rule: step.rule, expected: step.expected })),
  ];
  const complete =
    artifactId &&
    last.every((c) => c.status === "pass") &&
    required.every((rule) =>
      last.some(
        (c) =>
          c.rule === rule.rule &&
          c.source === rule.source &&
          (rule.expected === undefined || c.actual === rule.expected),
      ),
    );
  if (!complete) throw Error("本次通过的检查不足，或有观测不符合当前规则");
  return { state, passed: true, checks: last.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (!process.argv[2]) throw Error("请传入导出的检查记录路径");
    const result = verify(JSON.parse(readFileSync(process.argv[2], "utf8")));
    console.log(JSON.stringify(result));
    if (!result.passed) process.exitCode = 1;
  } catch (err) {
    console.error(err instanceof SyntaxError ? "无效的 JSON" : err.message);
    process.exitCode = 1;
  }
}
