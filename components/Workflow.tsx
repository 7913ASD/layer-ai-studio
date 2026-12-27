"use client";
import { useRef, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  GitCompare,
  Monitor,
  ChevronRight,
  GitBranch,
} from "lucide-react";
import type { Trace } from "@/lib/types";
import { previewDocument } from "@/lib/preview";
import type { RaceDecision } from "@/lib/use-studio";
import { DiffView } from "./Compare";
import "./workflow.css";

export function Timeline({ events, live = false }: { events: Trace[]; live?: boolean }) {
  if (!events.length) return null;
  const start = events[0].at;
  const visible = events.filter(
    (e) =>
      !e.key ||
      !["model", "branch0", "branch1"].includes(e.key) ||
      !events.some(
        (o) =>
          o.at >= e.at &&
          !o.key &&
          /收到完整代码|结构检查通过|启动隔离检查/.test(o.label + (o.note || "")),
      ),
  );
  const inner = (
    <ol className="runTrace">
      {visible.map((e, i) => (
        <li
          key={e.key || String(i) + "-" + e.at}
          className={e.failed ? "traceError" : live && i === visible.length - 1 ? "traceLive" : ""}
        >
          {e.failed ? (
            <AlertCircle />
          ) : live && i === visible.length - 1 ? (
            <Activity />
          ) : (
            <CheckCircle2 />
          )}
          <div>
            <span>{e.label}</span>
            {e.note && <small>{e.note}</small>}
          </div>
          <time>+{Math.max(0, (e.at - start) / 1000).toFixed(1)}s</time>
        </li>
      ))}
    </ol>
  );
  return live ? (
    inner
  ) : (
    <details className="runDrawer">
      <summary>
        <ChevronRight />
        执行过程 · {events.length} 项
      </summary>
      {inner}
    </details>
  );
}
export function RacePicker({ decision }: { decision: RaceDecision }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [diff, setDiff] = useState(false);
  const [focused, setFocused] = useState("");
  const [a, b] = decision.options;
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="raceDialog"
      onCancel={(ev) => ev.preventDefault()}
      aria-label="对比双方案"
    >
      <div className="raceShell">
        <div className="raceHead">
          <div>
            <h2>
              <GitBranch />
              选择一个方案
            </h2>
            <p>同一需求，两个独立实现。只保留你选择的版本。</p>
          </div>
          <div className="raceButtons">
            {a?.code && b?.code && (
              <button
                className="borderBtn"
                onClick={() => {
                  setDiff(!diff);
                  setFocused("");
                }}
              >
                {diff ? <Monitor /> : <GitCompare />}
                {diff ? "返回预览" : "源码差异"}
              </button>
            )}
            <button className="soft" onClick={() => decision.choose(null)}>
              都不采用
            </button>
          </div>
        </div>
        {diff && a?.code && b?.code ? (
          <div className="raceDiff">
            <DiffView before={a.code} after={b.code} />
          </div>
        ) : (
          <div className="raceGrid">
            {decision.options.map((o) => {
              const good = o.observed.filter((c) => c.status === "pass").length;
              const ok = !o.error && !!o.code && good === o.observed.length && good > 0;
              return (
                <div key={o.id} className="racePane" hidden={!!focused && focused !== o.id}>
                  <div className="raceInfo">
                    <div>
                      <strong>{o.label}</strong>
                      <small>
                        {(o.ms / 1000).toFixed(1)} 秒 · {o.tokens.toLocaleString()} tokens
                      </small>
                    </div>
                    {o.code && (
                      <button className="soft" onClick={() => setFocused(focused ? "" : o.id)}>
                        {focused ? "并排查看" : "单独预览"}
                      </button>
                    )}
                  </div>
                  {o.code ? (
                    <iframe
                      title={o.label + " 交互预览"}
                      srcDoc={previewDocument(o.code)}
                      sandbox="allow-scripts"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="raceFailed">
                      <AlertCircle />
                      {o.error}
                    </div>
                  )}
                  <div className="raceBottom">
                    <span className={ok ? "green" : "red"}>
                      {o.code ? "浏览器检查 " + good + "/" + o.observed.length : "生成未完成"}
                    </span>
                    <button className="primary" disabled={!ok} onClick={() => decision.choose(o.id)}>
                      <Sparkles />
                      采用方案 {o.label[0]}
                    </button>
                  </div>
                  {!ok && o.code && (
                    <p className="red">
                      {o.observed.find((c) => c.status !== "pass")?.actual || "检查未通过"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </dialog>
  );
}
