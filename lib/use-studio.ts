"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Detail, Project, Run, Scenario, Version } from "./types";
import { checkCandidate, type AppCode, type Check } from "./preview";
import { replayRecipe, type Recipe } from "./studio-bridge";
import { forgetPreview } from "./preview-support";
import { consumeStream, type Emit } from "./live-response";
import type { Choice, Trace } from "./types";
export type RaceCandidate = Choice & { observed: Check[] };
export type RaceDecision = { options: RaceCandidate[]; choose: (id: string | null) => void };
type GenOptions = {
  mode?: "manual" | "model" | "race" | "merge";
  code?: AppCode;
  referenceId?: string;
};
export const MAX_REPLAYS = 5;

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
  | "正在准备双方案"
  | "等待选择方案"
  | "正在回放验收"
  | "正在应用编辑"
  | "正在保存用例"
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
async function liveRun(path: string, body: unknown, onTrace: Emit): Promise<Run> {
  const res = await fetch("/api/projects" + path, {
    method: "POST",
    headers: { Accept: "application/x-ndjson", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return consumeStream<Run>(res, onTrace);
}
async function startRun(path: string, body: unknown, onTrace: Emit) {
  try {
    return await liveRun(path, body, onTrace);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    return liveRun(path, body, onTrace);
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
  // Prevent server-rendered fields from accepting text that would be lost
  // when React hydrates, or a first submission racing initial navigation.
  const [initialized, setInitialized] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [phase, setPhase] = useState<Phase>("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{ version: Version; code: AppCode } | null>(null);
  const [pending, setPending] = useState("");
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState("");
  const [checking, setChecking] = useState<Run | null>(null);
  const [shared, setShared] = useState("");
  const [events, setEvents] = useState<Trace[]>([]);
  const [race, setRace] = useState<RaceDecision | null>(null);
  const chooseRef = useRef<((id: string | null) => void) | null>(null);
  const busy = useRef(false);
  const epoch = useRef(0);
  const previewEpoch = useRef(0);
  const mounted = useRef(true);
  const add = useCallback((job: number, item: Trace) => {
    if (job !== epoch.current) return;
    setEvents((old) => [...old.filter((e) => !item.key || item.key !== e.key), item].slice(-32));
  }, []);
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
      const until = Date.now() + (r.mode === "race" ? 605000 : 125000);
      const event = (e: Trace) => add(job, e);
      const mark = (label: string, note?: string, key?: string) =>
        event({ at: Date.now(), label, note, key });
      const assess = async (code: AppCode, prefix = "") => {
        mark(prefix + "启动隔离检查");
        let checks = await checkCandidate(code, r.scenario);
        if (checks.some((c) => c.status === "unknown") && job === epoch.current) {
          if (document.hidden)
            await new Promise<void>((resolve) => {
              const done = () => {
                document.removeEventListener("visibilitychange", done);
                clearTimeout(timer);
                resolve();
              };
              const timer = setTimeout(done, 18000);
              document.addEventListener("visibilitychange", done);
            });
          checks = await checkCandidate(code, r.scenario);
        }
        if (checks.every((c) => c.status === "pass")) {
          for (const recipe of r.recipes ?? []) {
            if (job !== epoch.current) break;
            setPhase("正在回放验收");
            const key = prefix + recipe.id;
            const check = await replayRecipe(code, recipe, {
              onStep: (i) =>
                mark(
                  prefix + recipe.name,
                  "步骤 " + Math.min(i + 1, recipe.steps.length) + " / " + recipe.steps.length,
                  key,
                ),
            });
            event({
              key,
              at: Date.now(),
              label: prefix + recipe.name,
              note:
                check.status === "pass" ? "通过" : check.status === "unknown" ? "未确认" : "不符合预期",
              failed: check.status !== "pass",
            });
            checks.push(check);
          }
        }
        mark(
          prefix + "预览检查完成",
          checks.filter((c) => c.status === "pass").length + " / " + checks.length + " 通过",
        );
        return checks;
      };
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
        let checks: Check[],
          artifactId = r.artifact;
        if (r.choices) {
          const options: RaceCandidate[] = [];
          for (const choice of r.choices) {
            if (job !== epoch.current) return;
            const observed = choice.code
              ? await assess(choice.code, choice.label.slice(0, 1) + " · ")
              : [];
            options.push({ ...choice, observed });
          }
          if (job !== epoch.current) return;
          setPhase("等待选择方案");
          const picked = await new Promise<string | null>((resolve) => {
            const choose = (value: string | null) => {
              clearTimeout(timer);
              resolve(value);
            };
            const timer = setTimeout(() => choose(null), 540000);
            chooseRef.current = choose;
            setRace({ options, choose });
          });
          chooseRef.current = null;
          if (job !== epoch.current) return;
          setRace(null);
          const choice = options.find((o) => o.id === picked);
          if (!choice) {
            r = await liveRun(path + "/checks", { cancel: true }, event);
            break;
          }
          artifactId = choice.id;
          checks = choice.observed;
        } else checks = await assess(r.code);
        if (job !== epoch.current) return;
        const unknown = checks.some((c) => c.status === "unknown");
        const mayRepair = r.attempt === 1 && r.mode !== "manual" && r.mode !== "race";
        setPhase(
          unknown
            ? "正在验证版本"
            : checks.some((c) => c.status !== "pass") && mayRepair
              ? "正在修复问题"
              : "正在保存版本",
        );
        try {
          r = await liveRun(path + "/checks", { artifactId, checks }, event);
        } catch (e) {
          if (!(e instanceof TypeError)) throw e;
          r = await api<Run>(path);
        }
      }
      if (job !== epoch.current) return;
      if (r.state === "generating" || r.state === "checking")
        throw Error("暂时无法确认生成状态，刷新页面可继续查看。");
      await current(id, job);
      if (
        job === epoch.current &&
        r.state === "failed" &&
        r.mode !== "manual" &&
        r.mode !== "race" &&
        r.mode !== "merge"
      )
        setFailed(r.prompt);
    },
    [add, current],
  );
  const complete = useCallback((job: number) => {
    if (job !== epoch.current) return;
    busy.current = false;
    setPhase("");
    setRace(null);
    setChecking(null);
    setPending("");
    setOpening(false);
  }, []);
  const navigate = useCallback(
    async (id: string, changeUrl = true) => {
      if (changeUrl && busy.current) return;
      const job = ++epoch.current;
      chooseRef.current?.(null);
      chooseRef.current = null;
      setRace(null);
      setEvents([]);
      setShared("");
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
        if (!changeUrl && /^#s\/[a-f0-9-]{36}$/.test(location.hash)) {
          setShared(location.hash.slice(3));
          return;
        }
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
          setEvents(last.timeline || []);
          await runChecks(id, last, job);
        } else if (
          last?.state === "failed" &&
          last.mode !== "manual" &&
          last.mode !== "race" &&
          last.mode !== "merge"
        )
          setFailed(last.prompt);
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
    const timer = setTimeout(() => {
      load();
      setInitialized(true);
    }, 0);
    window.addEventListener("popstate", load);
    return () => {
      mounted.current = false;
      generation.current++;
      chooseRef.current?.(null);
      clearTimeout(timer);
      window.removeEventListener("popstate", load);
    };
  }, [navigate]);
  const submit = async (prompt: string, scenario: Scenario = "generic", options: GenOptions = {}) => {
    if (!prompt.trim() || busy.current || selected) return;
    busy.current = true;
    const job = ++epoch.current;
    setPending(prompt);
    setEvents([]);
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
      setPhase(
        options.mode === "manual"
          ? "正在应用编辑"
          : options.mode === "race"
            ? "正在准备双方案"
            : "正在编写代码",
      );
      const r = await startRun(
        "/" + p.id + "/runs",
        {
          requestId: crypto.randomUUID(),
          baseVersionId: p.current,
          revision: p.revision,
          prompt,
          scenario,
          ...options,
        },
        (e) => add(job, e),
      );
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
      } else if (
        last?.state === "failed" &&
        last.mode !== "manual" &&
        last.mode !== "race" &&
        last.mode !== "merge"
      )
        setFailed(last.prompt);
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
  const saveRecipes = async (recipes: Recipe[]) => {
    if (!detail || selected || busy.current) throw Error("当前版本暂不可编辑。");
    busy.current = true;
    setPhase("正在保存用例");
    setEvents([]);
    const job = epoch.current;
    try {
      const result = await api<{ recipes: Recipe[]; revision: number }>(
        "/" + detail.project.id + "/recipes",
        { recipes, revision: detail.project.revision },
      );
      if (job === epoch.current)
        setDetail((old) =>
          old
            ? {
                ...old,
                project: { ...old.project, revision: result.revision },
                recipes: result.recipes,
              }
            : old,
        );
    } finally {
      if (job === epoch.current) {
        busy.current = false;
        setPhase("");
      }
    }
  };
  const discard = async (id: string) => {
    if (!confirm("删除项目会清除它的所有版本和对话，确定删除吗？")) return;
    try {
      await api("/" + id, undefined, "DELETE");
      forgetPreview(id);
      await list();
    } catch (e) {
      setError(message(e));
    }
  };
  return {
    initialized,
    projects,
    ensureSession: async () => {
      await firstVisit.current?.catch(() => {});
    },
    detail,
    saveRecipes,
    events,
    race,
    shared,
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
