"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Detail, Project, Run, Scenario, Version } from "./types";
import { checkCandidate, type AppCode } from "./preview";

export const suggested = [
  {
    title: "API 日志分析",
    kind: "requests-v1",
    text: "做一个 API 日志分析页面，内置示例数据，支持粘贴 JSON 数组。按服务筛选，显示请求总数、5xx 失败率和明细。",
  },
  {
    title: "咖啡点单",
    kind: "generic",
    text: "做一个街角咖啡点单应用，用手绘风的 SVG 展示冰美式、拿铁和可颂。能增减数量、计算总价和清空购物车。",
  },
  {
    title: "聚会分账",
    kind: "generic",
    text: "做一个聚会分账器，能调整总金额、人数和小费比例。实时计算每人应付，支持重置，人数为零时显示提示。",
  },
] as const;
export const followUp =
  "增加请求去重开关。先筛选服务，再按 service 和 requestId 分组，取 at 时间最新的一条。保留原来的粘贴和筛选功能。";
type Phase =
  | "正在创建项目"
  | "正在编写代码"
  | "正在运行检查"
  | "正在验证版本"
  | "正在修复问题"
  | "正在保存版本"
  | "";
export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch("/api/projects" + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const obj = await res.json().catch(() => null);
  if (res.ok && obj === null) throw new TypeError("Incomplete response");
  if (!res.ok || obj == null)
    throw Error((obj as { error?: string } | null)?.error || "无法获取服务响应，请稍后重试。");
  return obj as T;
}
// Retry only a dropped transport. The server binds the original requestId
// to a single run. Never retry a model error or create a second requestId.
async function startRun(path: string, body: unknown) {
  try {
    return await api<Run>(path, body);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return api<Run>(path, body);
  }
}
const message = (e: unknown) =>
  e instanceof TypeError
    ? "网络连接中断，请检查连接后刷新。"
    : e instanceof Error
      ? e.message
      : "请求未完成，请稍后重试。";
const getId = () => /^#p\/([a-f0-9-]{36})$/.exec(location.hash)?.[1] || "";
export function useStudio() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [phase, setPhase] = useState<Phase>("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{ version: Version; code: AppCode } | null>(null);
  const [pending, setPending] = useState("");
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState("");
  const [checking, setChecking] = useState<Run | null>(null);
  const busy = useRef(false);
  const epoch = useRef(0);
  const previewEpoch = useRef(0);
  const mounted = useRef(true);
  const firstVisit = useRef<Promise<void> | null>(null);
  const list = useCallback(async () => {
    const d = await api<{ projects: Project[] }>("");
    if (mounted.current) setProjects(d.projects);
  }, []);
  const current = useCallback(async (id: string, job: number) => {
    const dto = await api<Detail>("/" + id);
    if (job === epoch.current) setDetail(dto);
    return dto;
  }, []);
  const runChecks = useCallback(
    async (id: string, run: Run, job: number) => {
      let r = run;
      const path = "/" + id + "/runs/" + run.id;
      const until = Date.now() + 125000;
      while (job === epoch.current && Date.now() < until) {
        if (r.state === "generating") {
          setPhase(r.attempt === 2 ? "正在修复问题" : "正在编写代码");
          await new Promise((resolve) => setTimeout(resolve, 2200));
          if (job !== epoch.current) return;
          r = await api<Run>(path);
          continue;
        }
        if (r.state !== "checking" || !r.code) break;
        setChecking(r);
        setPhase("正在运行检查");
        let checks = await checkCandidate(r.code, r.scenario);
        if (checks.some((c) => c.status === "unknown") && job === epoch.current) {
          if (document.hidden)
            await new Promise<void>((resolve) => {
              const done = () => {
                if (!document.hidden) {
                  document.removeEventListener("visibilitychange", done);
                  resolve();
                }
              };
              document.addEventListener("visibilitychange", done);
              setTimeout(() => {
                document.removeEventListener("visibilitychange", done);
                resolve();
              }, 20000);
            });
          checks = await checkCandidate(r.code, r.scenario);
        }
        if (job !== epoch.current) return;
        const unknown = checks.some((c) => c.status === "unknown");
        setPhase(
          unknown
            ? "正在验证版本"
            : checks.some((c) => c.status !== "pass") && r.attempt === 1
              ? "正在修复问题"
              : "正在保存版本",
        );
        try {
          r = await api<Run>(path + "/checks", { artifactId: r.artifact, checks });
        } catch (e) {
          if (!(e instanceof TypeError)) throw e;
          r = await api<Run>(path);
        }
      }
      if (job !== epoch.current) return;
      if (r.state === "generating" || r.state === "checking")
        throw Error("暂时无法确认生成状态，刷新页面可继续查看。");
      await current(id, job);
      if (job === epoch.current && r.state === "failed") setFailed(r.prompt);
    },
    [current],
  );
  const complete = useCallback((job: number) => {
    if (job !== epoch.current) return;
    busy.current = false;
    setPhase("");
    setChecking(null);
    setPending("");
    setOpening(false);
  }, []);
  const navigate = useCallback(
    async (id: string, changeUrl = true) => {
      if (changeUrl && busy.current) return;
      const job = ++epoch.current;
      previewEpoch.current++;
      if (changeUrl) history.pushState(null, "", id ? "#p/" + id : location.pathname);
      setSelected(null);
      setFailed("");
      setError("");
      setDetail(null);
      setPhase("");
      setChecking(null);
      setPending("");
      setOpening(!!id);
      busy.current = !!id;
      try {
        if (!id) {
          firstVisit.current = list().finally(() => {
            firstVisit.current = null;
          });
          await firstVisit.current;
          return;
        }
        const d = await current(id, job);
        if (job !== epoch.current) return;
        setOpening(false);
        const last = d.runs.at(-1);
        if (last && (last.state === "checking" || last.state === "generating")) {
          await runChecks(id, last, job);
        } else if (last?.state === "failed") setFailed(last.prompt);
      } catch (e) {
        if (job === epoch.current) setError(message(e));
      } finally {
        complete(job);
      }
    },
    [complete, current, list, runChecks],
  );
  useEffect(() => {
    mounted.current = true;
    const generation = epoch;
    const load = () => {
      void navigate(getId(), false);
    };
    // Start once after the dev Strict Mode setup/teardown pair.
    const timer = setTimeout(load, 0);
    window.addEventListener("popstate", load);
    return () => {
      mounted.current = false;
      generation.current++;
      clearTimeout(timer);
      window.removeEventListener("popstate", load);
    };
  }, [navigate]);
  const submit = async (prompt: string, scenario: Scenario = "generic") => {
    if (!prompt.trim() || busy.current || selected) return;
    busy.current = true;
    const job = ++epoch.current;
    setPending(prompt);
    setFailed("");
    setError("");
    let p = detail?.project;
    try {
      if (!p) {
        setPhase("正在创建项目");
        // Let the first GET set its anonymous cookie before creating a project.
        await firstVisit.current?.catch(() => {});
        if (job !== epoch.current) return;
        p = await api<Project>("", { title: prompt.slice(0, 32) });
        if (job !== epoch.current) return;
        history.pushState(null, "", "#p/" + p.id);
        setDetail({ project: p, versions: [], runs: [], code: null });
      }
      setPhase("正在编写代码");
      const r = await startRun("/" + p.id + "/runs", {
        requestId: crypto.randomUUID(),
        baseVersionId: p.current,
        revision: p.revision,
        prompt,
        scenario,
      });
      if (job === epoch.current) await runChecks(p.id, r, job);
    } catch (e) {
      if (job !== epoch.current) return;
      setError(message(e));
      if (!p) {
        setFailed(prompt);
        return;
      }
      const d = await current(p.id, job).catch(() => null);
      if (job !== epoch.current) return;
      const last = d?.runs.at(-1);
      if (last && (last.state === "checking" || last.state === "generating")) {
        try {
          await runChecks(p.id, last, job);
          if (job === epoch.current) setError("");
        } catch {
          if (job === epoch.current) setError("连接已中断，刷新页面可查看本轮结果。");
        }
      } else if (last?.state === "failed") setFailed(last.prompt);
      else if (!d) setError("连接已中断。请先刷新查看结果，避免重复发送。");
    } finally {
      complete(job);
    }
  };
  const peek = async (version: Version) => {
    if (!detail || busy.current) return;
    const ticket = ++previewEpoch.current;
    setError("");
    if (version.id === detail.project.current) {
      setSelected(null);
      return;
    }
    try {
      const v = await api<{ code: AppCode }>("/" + detail.project.id + "/versions/" + version.id);
      if (previewEpoch.current === ticket) setSelected({ code: v.code, version });
    } catch (e) {
      if (previewEpoch.current === ticket) setError(message(e));
    }
  };
  const restore = async () => {
    if (!detail || !selected || busy.current) return;
    busy.current = true;
    const job = ++epoch.current;
    setPhase("正在保存版本");
    setError("");
    try {
      await api("/" + detail.project.id + "/restore", {
        versionId: selected.version.id,
        revision: detail.project.revision,
      });
      await current(detail.project.id, job);
      if (job === epoch.current) {
        setFailed("");
        setSelected(null);
      }
    } catch (e) {
      if (job === epoch.current) setError(message(e));
    } finally {
      complete(job);
    }
  };
  const discard = async (id: string) => {
    if (!confirm("删除项目会清除它的所有版本和对话，确定删除吗？")) return;
    try {
      await api("/" + id, undefined, "DELETE");
      await list();
    } catch (e) {
      setError(message(e));
    }
  };
  return {
    projects,
    detail,
    phase,
    error,
    selected,
    pending,
    opening,
    failed,
    checking,
    navigate,
    submit,
    peek,
    restore,
    discard,
    unselect: () => {
      previewEpoch.current++;
      setSelected(null);
    },
    clearError: () => setError(""),
  };
}
export type Studio = ReturnType<typeof useStudio>;
