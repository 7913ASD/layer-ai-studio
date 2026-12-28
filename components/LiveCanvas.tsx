"use client";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpLeft,
  Check,
  CheckCircle2,
  ChevronUp,
  Circle,
  CircleAlert,
  Crosshair,
  LoaderCircle,
  MousePointer2,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { previewDocument, type AppCode, type Check as Observation } from "@/lib/preview";
import {
  applyDraft,
  connectCanvas,
  draftCSS,
  replayRecipe,
  themes,
  type Draft,
  type Edit,
  type Mode,
  type Notice,
  type Recipe,
  type Selection,
  type Step,
} from "@/lib/studio-bridge";
import { sourceFiles } from "@/lib/project-files";
import { attachStorage } from "@/lib/preview-support";
import "./live.css";

type Props = {
  projectId?: string;
  code: AppCode;
  mode: "preview" | "edit" | "record";
  onMode: (mode: Props["mode"]) => void;
  recipes: Recipe[];
  onRecipes: (recipes: Recipe[]) => Promise<void>;
  onSave: (code: AppCode, note: string) => void;
  onAsk: (prompt: string) => void;
  locked: boolean;
};
function Action({
  title,
  click,
  children,
  disabled,
  active,
  tone = "",
}: {
  title: string;
  click: () => void;
  children: ReactNode;
  disabled?: boolean;
  active?: boolean;
  tone?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={"lc-action " + tone}
      disabled={disabled}
      onClick={click}
    >
      {children}
    </button>
  );
}
const message = (err: unknown) => (err instanceof Error ? err.message : "操作失败，请重试。");
type Channel = ReturnType<typeof connectCanvas>;
function Frame({
  code,
  mode,
  draft,
  parentRequest = 0,
  onNotice,
}: {
  code: AppCode;
  mode: Mode;
  draft?: Draft;
  parentRequest?: number;
  onNotice: (msg: Notice) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const connection = useRef<Channel | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "lost">("loading");
  const [restart, setRestart] = useState(0);
  const editable = mode === "edit";
  const receive = useEffectEvent((msg: Notice) => {
    if (msg.kind === "ready") setStatus("ready");
    else onNotice(msg);
  });
  const initialMode = useEffectEvent(() => mode);
  const disconnect = useEffectEvent(() => {
    setStatus("lost");
    onNotice({ kind: "error", text: "与预览失去连接，请重新加载。" });
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const bridge = connectCanvas(
      el,
      code,
      initialMode(),
      (msg) => {
        if (msg.kind === "ready") window.clearTimeout(timer);
        receive(msg);
      },
      () => {
        window.clearTimeout(timer);
        disconnect();
      },
    );
    connection.current = bridge;
    const timer = window.setTimeout(() => {
      bridge.close();
      disconnect();
    }, 5500);
    return () => {
      window.clearTimeout(timer);
      connection.current = null;
      bridge.close();
    };
  }, [code, restart, editable]);
  useEffect(() => {
    if (status !== "ready") return;
    if (editable && draft) {
      connection.current?.send({
        kind: "edit",
        css: draftCSS(draft),
        changes: draft.edits
          .filter((e) => e.text !== undefined)
          .map(({ target, text }) => ({
            selector: target.selector,
            index: target.index,
            before: target.text,
            text,
          })),
      });
    } else connection.current?.send({ kind: "mode", mode });
  }, [mode, draft, editable, status]);
  useEffect(() => {
    if (parentRequest) connection.current?.send({ kind: "parent" });
  }, [parentRequest]);
  return (
    <div className="lc-glass">
      <iframe ref={ref} sandbox="allow-scripts" referrerPolicy="no-referrer" title="应用预览" />
      {status !== "ready" && (
        <div role="status" className="lc-cover">
          {status === "lost" ? (
            <>
              <CircleAlert /> 预览已中断{" "}
              <Action
                title="重新连接预览"
                click={() => {
                  setStatus("loading");
                  setRestart((n) => n + 1);
                }}
              >
                <RotateCcw />
                重新加载
              </Action>
            </>
          ) : (
            <>
              <LoaderCircle className="spin" />
              正在连接预览
            </>
          )}
        </div>
      )}
    </div>
  );
}
function hex(value: string) {
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  const rgb = value.match(/\d+/g);
  if (!rgb || rgb.length < 3 || rgb[3] === "0") return "#ffffff";
  return (
    "#" +
    rgb
      .slice(0, 3)
      .map((n) => Math.min(255, +n).toString(16).padStart(2, "0"))
      .join("")
  );
}
function Inspector({
  selection,
  edit,
  change,
  ask,
  parent,
  locked,
}: {
  selection: Selection;
  edit?: Edit;
  change: (partial: Partial<Edit>, key: string) => void;
  ask: () => void;
  parent: () => void;
  locked: boolean;
}) {
  const css = edit?.style ?? {};
  const value = (name: string, computed = name) => css[name] ?? selection.style[computed] ?? "";
  function set(name: string, v: string) {
    const style = { ...css };
    if (v) style[name] = v;
    else delete style[name];
    change({ style }, name);
  }
  const choices = (name: string, label: string, items: [string, string][]) => {
    const v = value(name);
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={items.some(([key]) => key === v) ? v : ""}
          onChange={(e) => set(name, e.target.value)}
        >
          <option value="">默认</option>
          {items.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
    );
  };
  return (
    <>
      <div className="lc-row">
        <strong title={selection.selector} className="lc-el">
          {selection.tag} · {selection.label}
        </strong>
        <Action title="选中父元素" disabled={selection.selector === "body"} click={parent}>
          <ChevronUp />
          上层
        </Action>
      </div>
      {selection.text !== undefined ? (
        <label className="lc-stack">
          文案
          <textarea
            aria-label="文案"
            rows={2}
            maxLength={500}
            value={edit?.text ?? selection.text}
            onChange={(e) =>
              change(
                { text: e.target.value === selection.text ? undefined : e.target.value },
                "text",
              )
            }
          />
        </label>
      ) : (
        <p>请选择静态文字编辑文案。动态内容可交给 AI 修改。</p>
      )}
      <div className="lc-grid">
        {[
          ["color", "文字颜色", "color"],
          ["background", "背景颜色", "background-color"],
        ].map(([key, label, computed]) => (
          <label key={key} className="lc-color">
            {label}
            <input
              type="color"
              title={label}
              aria-label={label}
              value={hex(value(key, computed))}
              onChange={(e) => set(key, e.target.value)}
            />
          </label>
        ))}
        {[
          ["font-size", "字号", "font-size"],
          ["border-radius", "圆角", "border-top-left-radius"],
          ["padding", "内边距", "padding-top"],
          ["margin", "外边距", "margin-top"],
          ["gap", "元素间距", "gap"],
        ].map(([key, label, computed]) => {
          const number = parseFloat(value(key, computed));
          return (
            <label key={key}>
              {label}
              <span className="lc-px">
                <input
                  type="number"
                  aria-label={label}
                  min={0}
                  max={300}
                  value={Number.isFinite(number) ? Math.round(number) : ""}
                  placeholder="自动"
                  onChange={(e) =>
                    set(
                      key,
                      e.target.value
                        ? Math.max(0, Math.min(300, Math.round(+e.target.value))) + "px"
                        : "",
                    )
                  }
                />
                px
              </span>
            </label>
          );
        })}
        {choices("font-weight", "字重", [
          ["400", "常规"],
          ["700", "粗体"],
        ])}
        {choices("text-align", "文字对齐", [
          ["left", "左对齐"],
          ["center", "居中"],
          ["right", "右对齐"],
        ])}
        {choices("display", "布局", [
          ["block", "块布局"],
          ["flex", "弹性布局"],
          ["grid", "网格布局"],
        ])}
        {value("display") === "flex" &&
          choices("flex-direction", "排列方向", [
            ["row", "横向"],
            ["column", "纵向"],
          ])}
      </div>
      <Action title="将选中元素带入 AI 对话" click={ask} disabled={locked} tone="lc-ask">
        <Sparkles />
        交给 AI 修改
      </Action>
    </>
  );
}
type History = { draft: Draft; key: string }[];
const initial: Draft = { edits: [] };
function Editor({
  props,
  history,
  setHistory,
}: {
  props: Props;
  history: History;
  setHistory: (h: History) => void;
}) {
  const { code, locked, onMode, onSave, onAsk } = props;
  const [selection, select] = useState<Selection>();
  const [tab, setTab] = useState<"element" | "theme">("element");
  const [error, report] = useState("");
  const [parentRequest, setParentRequest] = useState(0);
  const draft = history.at(-1)?.draft ?? initial;
  const changed = draft.theme !== undefined || draft.edits.length > 0;
  const edit = draft.edits.find((e) => e.target.selector === selection?.selector);
  function update(next: Draft, key: string) {
    report("");
    if (next.edits.length > 40) {
      report("一次最多编辑 40 个元素，请先保存。");
      return;
    }
    const prior = history.at(-1)?.key === key ? history.slice(0, -1) : history;
    setHistory([...prior.slice(-49), { draft: next, key }]);
  }
  function change(partial: Partial<Edit>, key: string) {
    if (!selection) return;
    const next = { target: selection, style: {}, ...edit, ...partial };
    const edits = draft.edits.filter((e) => e !== edit);
    if (next.text !== undefined || Object.keys(next.style).length) edits.push(next);
    update({ ...draft, edits }, selection.selector + "/" + key);
  }
  function save() {
    try {
      const detail = [
        draft.theme === undefined ? "" : themes[draft.theme].name + "主题",
        draft.edits.length ? "调整 " + draft.edits.length + " 个元素" : "",
      ].filter(Boolean);
      onSave(applyDraft(code, draft), detail.join(" · "));
    } catch (err) {
      report(message(err));
    }
  }
  function notice(msg: Notice) {
    if (msg.kind === "selected") {
      select(msg.item);
      setTab("element");
      report("");
    } else if (msg.kind === "error" || msg.kind === "warning") report(msg.text);
  }
  return (
    <div className="lc-layout">
      <Frame
        code={code}
        mode="edit"
        draft={draft}
        parentRequest={parentRequest}
        onNotice={notice}
      />
      <div className="lc-panel">
        <div className="lc-head">
          <Action title="点选元素" active={tab === "element"} click={() => setTab("element")}>
            <MousePointer2 />
            元素
          </Action>
          <Action title="全局主题" active={tab === "theme"} click={() => setTab("theme")}>
            <Palette />
            全局主题
          </Action>
          <Action title="返回预览并暂存本次编辑" click={() => onMode("preview")}>
            <X />
          </Action>
        </div>
        <div className="lc-scroll" key={tab + (selection?.selector ?? "")}>
          {tab === "theme" ? (
            <>
              <p>选择预设，预览全局配色与圆角。</p>
              <div className="lc-themes">
                {themes.map((t, i) => (
                  <Action
                    key={t.name}
                    title={t.name}
                    active={draft.theme === i}
                    click={() => update({ ...draft, theme: i }, "theme" + i)}
                  >
                    <span style={{ background: t.bg, color: t.ink }}>
                      <i style={{ background: t.accent, borderRadius: t.radius }} />
                      Aa
                    </span>
                    {t.name}
                    {draft.theme === i && <Check />}
                  </Action>
                ))}
              </div>
              <Action
                title="移除本次主题修改"
                disabled={draft.theme === undefined}
                click={() => update({ ...draft, theme: undefined }, "theme-reset")}
              >
                <RotateCcw />
                恢复原主题
              </Action>
            </>
          ) : selection ? (
            <Inspector
              selection={selection}
              edit={edit}
              change={change}
              parent={() => setParentRequest((n) => n + 1)}
              locked={locked}
              ask={() =>
                onAsk(
                  "请修改当前版本中选中的 " +
                    selection.tag +
                    " 元素「" +
                    selection.label +
                    "」（定位 " +
                    selection.selector +
                    "），保留其他功能。具体要求：",
                )
              }
            />
          ) : (
            <div className="lc-hint">
              <ArrowUpLeft />
              <strong>点击预览中的元素</strong>
              <p>可改文字、颜色和布局。选中父元素可调整整块区域。</p>
            </div>
          )}
        </div>
        {error && (
          <div role="alert" className="lc-alert">
            {error}
          </div>
        )}
        <div className="lc-foot">
          <Action
            title="撤销上次修改"
            disabled={!history.length}
            click={() => {
              setHistory(history.slice(0, -1));
              report("");
            }}
          >
            <Undo2 />
          </Action>
          <Action
            title="放弃全部修改"
            disabled={!history.length}
            click={() => {
              setHistory([]);
              report("");
            }}
          >
            放弃
          </Action>
          <Action title="保存为新版本" tone="lc-primary" disabled={locked || !changed} click={save}>
            保存为新版本
          </Action>
        </div>
      </div>
    </div>
  );
}

function stepName(step: Step) {
  const label = step.target.label;
  switch (step.kind) {
    case "click":
      return "点击「" + label + "」";
    case "check":
      return (step.checked ? "选中" : "取消选中") + "「" + label + "」";
    case "select":
      return "「" + label + "」选择 " + step.value;
    case "input":
      return "「" + label + "」输入 " + (step.value || "空值");
  }
}
function Recorder({ code, recipes, onRecipes, onMode, locked }: Props) {
  const [phase, setPhase] = useState<"record" | "pick" | "idle" | "replay">(
    recipes.length >= 5 ? "idle" : "record",
  );
  const [steps, setSteps] = useState<Step[]>([]);
  const [assertion, setAssertion] = useState<Recipe["assertion"]>();
  const [name, setName] = useState("");
  const [error, report] = useState("");
  const [invalid, flag] = useState(false);
  const [restart, setRestart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<Recipe>();
  const [result, setResult] = useState<Observation>();
  const [index, mark] = useState(-1);
  const [deleting, setDeleting] = useState("");
  const mount = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLOListElement>(null);
  const verdict = useRef<HTMLDivElement>(null);
  const recording = phase === "record" || phase === "pick";
  const overflow = steps.length > 15;
  const running = phase === "replay" && !result;
  const list = current?.steps ?? (overflow ? steps.slice(0, 15) : steps);
  const check = current?.assertion ?? assertion;
  useEffect(() => {
    if (!current || !mount.current) return;
    const controller = new AbortController();
    const signal = controller.signal;
    void replayRecipe(code, current, {
      mount: mount.current,
      onStep: mark,
      delay: 420,
      signal,
    }).then((r) => {
      if (!signal.aborted) setResult(r);
    });
    return () => controller.abort();
  }, [code, current]);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    if (current) el.children[index]?.scrollIntoView({ block: "nearest" });
    else el.scrollTop = el.scrollHeight;
  }, [list.length, index, current]);
  useEffect(() => {
    if (result) verdict.current?.scrollIntoView({ block: "nearest" });
  }, [result]);
  function reset(start = true) {
    setPhase(start ? "record" : "idle");
    setSteps([]);
    setAssertion(undefined);
    setName("");
    report("");
    flag(false);
    setCurrent(undefined);
    setResult(undefined);
    mark(-1);
    setDeleting("");
    setRestart((i) => i + 1);
  }
  function notice(m: Notice) {
    if (m.kind === "error" || m.kind === "warning") {
      report(m.text);
      if (phase === "record" || (phase === "pick" && m.kind === "error")) {
        flag(true);
        setPhase("idle");
        setAssertion(undefined);
        setSteps([]);
      }
    } else if (m.kind === "step" && phase === "record") {
      const step = m.step;
      setSteps((previous) => {
        if (previous.length > 15) return previous;
        const last = previous.at(-1);
        const merge =
          step.kind === "input" &&
          last?.kind === "input" &&
          last.target.selector === step.target.selector;
        return [...(merge ? previous.slice(0, -1) : previous), step];
      });
      report("");
    } else if (m.kind === "result" && phase === "pick") {
      setAssertion({ target: m.target, expected: m.text });
      report("");
      if (!name) setName("验证 " + m.target.label.slice(0, 28));
    }
  }
  async function persist(next: Recipe[]) {
    setBusy(true);
    report("");
    try {
      await onRecipes(next);
      reset(false);
    } catch (err) {
      report(message(err));
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!assertion || !name.trim() || !steps.length || invalid || overflow) return;
    const recipe = {
      id: crypto.randomUUID(),
      name: name.trim(),
      steps,
      assertion: { ...assertion, expected: assertion.expected.trim().replace(/\s+/g, " ") },
    };
    if (JSON.stringify(recipe).length > 6000) {
      report("用例超过 6000 字符，请缩短输入或步骤。");
      return;
    }
    void persist([...recipes, recipe]);
  }
  function play(recipe: Recipe) {
    reset(false);
    setCurrent({ ...recipe });
    setPhase("replay");
  }
  function state(i: number) {
    if (!current) return <span>{i + 1}</span>;
    if (index > i || (index === i && result?.status === "pass"))
      return <CheckCircle2 className="lc-ok" aria-label="通过" />;
    if (index === i)
      return result ? (
        <CircleAlert className="lc-fail" aria-label="未通过" />
      ) : (
        <LoaderCircle className="spin" aria-label="执行中" />
      );
    return <Circle aria-label="等待执行" />;
  }
  return (
    <div className="lc-layout">
      {phase === "replay" ? (
        <div className="lc-glass" ref={mount} />
      ) : (
        <Frame key={restart} code={code} mode={phase} onNotice={notice} />
      )}
      <div className="lc-panel">
        <div className="lc-head">
          <strong>
            {phase === "record" ? (
              <>
                <i className="lc-dot" />
                录制中 · {list.length}/15
              </>
            ) : phase === "pick" ? (
              "确认结果"
            ) : phase === "replay" ? (
              "本地回放"
            ) : (
              "录制验收"
            )}
          </strong>
          {recording && (
            <Action title="从头录制" disabled={busy} click={() => reset()}>
              <RotateCcw />
              重录
            </Action>
          )}
          <Action title="退出录制并返回预览" click={() => onMode("preview")}>
            <X />
          </Action>
        </div>
        <div className="lc-scroll">
          {phase === "record" &&
            (overflow ? (
              <div role="alert" className="lc-alert">
                最多录制 15 步，请重新录制。
              </div>
            ) : (
              <p>在预览里点击、输入或选择。仅用虚构数据，保存后输入值随项目保留。</p>
            ))}
          {phase === "pick" && !assertion && (
            <p className="lc-note">
              <Crosshair />
              点击预览中的结果文字，确认期望值。
            </p>
          )}
          {current && <strong className="lc-wrap">{current.name}</strong>}
          {list.length > 0 && (
            <ol className="lc-steps" ref={scroll}>
              {list.map((step, i) => (
                <li key={i}>
                  {state(i)}
                  <div>{stepName(step)}</div>
                </li>
              ))}
              {check && (
                <li>
                  {state(list.length)}
                  <div>验证「{check.target.label}」</div>
                </li>
              )}
            </ol>
          )}
          {assertion && phase === "pick" && (
            <>
              <label className="lc-stack">
                预期文字 · 完整匹配
                <input
                  aria-label="预期文字"
                  maxLength={240}
                  value={assertion.expected}
                  onChange={(e) => setAssertion({ ...assertion, expected: e.target.value })}
                />
              </label>
              <label className="lc-stack">
                用例名称
                <input
                  aria-label="用例名称"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如，满两杯减 10 元"
                />
              </label>
            </>
          )}
          {result && (
            <div
              ref={verdict}
              role="status"
              className={"lc-verdict " + (result.status === "pass" ? "lc-ok" : "lc-fail")}
            >
              <strong>
                {result.status === "pass"
                  ? "回放通过"
                  : result.status === "fail"
                    ? "回放失败"
                    : "未完成回放"}
              </strong>
              <p>预期 {result.expected}</p>
              <p>实际 {result.actual}</p>
            </div>
          )}
          {error && (
            <div role="alert" className="lc-alert">
              {error}
            </div>
          )}
          {recipes.length > 0 && (
            <div className="lc-cases">
              <strong>已保存用例 · {recipes.length}/5</strong>
              {recipes.map((recipe) => (
                <div className="lc-row" key={recipe.id}>
                  <div className="lc-el" title={recipe.name}>
                    {recipe.name}
                    <p>
                      {recipe.steps.length} 步 · {recipe.assertion.expected}
                    </p>
                  </div>
                  {deleting === recipe.id ? (
                    <>
                      <Action title="取消删除" click={() => setDeleting("")}>
                        取消
                      </Action>
                      <Action
                        title="确认删除此用例"
                        tone="lc-fail"
                        disabled={locked || busy}
                        click={() => void persist(recipes.filter((r) => r.id !== recipe.id))}
                      >
                        确认删除
                      </Action>
                    </>
                  ) : (
                    <>
                      <Action
                        title={"回放 " + recipe.name}
                        disabled={busy || running || (recording && steps.length > 0)}
                        click={() => play(recipe)}
                      >
                        <Play />
                        回放
                      </Action>
                      <Action
                        title={"删除 " + recipe.name}
                        disabled={locked || busy || running || (recording && steps.length > 0)}
                        click={() => setDeleting(recipe.id)}
                      >
                        <Trash2 />
                      </Action>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="lc-foot">
          {recording && (
            <Action title="取消本次录制" disabled={busy} click={() => reset(false)}>
              取消
            </Action>
          )}
          {phase === "record" && (
            <Action
              title="选取结果"
              tone="lc-primary"
              disabled={!steps.length || overflow || invalid}
              click={() => {
                setPhase("pick");
                report("");
              }}
            >
              <Crosshair />
              选取结果
            </Action>
          )}
          {phase === "pick" &&
            (!assertion ? (
              <Action
                title="继续录制"
                click={() => {
                  setPhase("record");
                  report("");
                }}
              >
                继续录制
              </Action>
            ) : (
              <Action
                title="保存用例"
                tone="lc-primary"
                disabled={!assertion.expected.trim() || !name.trim() || locked || busy || invalid}
                click={save}
              >
                {busy ? "保存中" : "保存用例"}
              </Action>
            ))}
          {running ? (
            <Action title="停止回放" click={() => reset(false)}>
              停止回放
            </Action>
          ) : (
            !recording && (
              <>
                {recipes.length >= 5 ? (
                  <p>已达 5 条上限，删除后可新录。</p>
                ) : (
                  <Action title="开始录制" tone="lc-primary" click={() => reset()}>
                    开始录制
                  </Action>
                )}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
function ProjectPreview({ code, projectId }: Pick<Props, "code" | "projectId">) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const persistent =
    projectId &&
    (code.files || code.react) &&
    Object.values(sourceFiles(code)).some((source) => /\blocalStorage\b/.test(source));
  useEffect(() => {
    const frame = ref.current;
    if (!frame || !projectId || !persistent) return;
    const store = attachStorage(frame, projectId, () => setUnavailable(true));
    frame.srcdoc = previewDocument(code, store.settings);
    return store.close;
  }, [code, projectId, persistent]);
  return (
    <>
      {unavailable && <p role="status">浏览器未能保存本地数据，刷新后本次操作可能丢失。</p>}
      <iframe
        ref={ref}
        title="应用预览"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts"
        srcDoc={persistent ? undefined : previewDocument(code)}
      />
    </>
  );
}

export function LiveCanvas(props: Props) {
  const [history, setHistory] = useState<History>([]);
  if (props.mode === "preview")
    return <ProjectPreview code={props.code} projectId={props.projectId} />;
  return (
    <div className="lc-root">
      {props.mode === "edit" ? (
        <Editor props={props} history={history} setHistory={setHistory} />
      ) : (
        <Recorder {...props} />
      )}
    </div>
  );
}
