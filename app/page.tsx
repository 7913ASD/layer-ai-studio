"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Send,
  MousePointer2,
  CircleDot,
  Split,
  Share2,
  GitCompare,
  GitMerge,
  Sparkles,
  PanelLeft,
  ArrowUpRight,
  Plus,
  CircleHelp,
  History,
  Trash2,
  X,
  Check,
  AlertCircle,
  LoaderCircle,
  Files,
  RotateCcw,
  ChevronDown,
  Download as DownloadIcon,
  PanelRightClose,
  Monitor,
  Smartphone,
  CodeXml,
  ListChecks,
  MessageCircle,
  ScanEye,
  Expand,
  Minimize2,
  Box,
} from "lucide-react";
import { Mark, Picture, Waves } from "@/components/art";
import { suggested, followUp, useStudio, type Studio } from "@/lib/use-studio";
import type { AppCode } from "@/lib/preview";
import { projectZip } from "@/lib/project-files";
import type { Run, Scenario, Version } from "@/lib/types";
import { report } from "@/lib/report";
import { Gallery, PublicApp, ShareModal } from "@/components/Sharing";
import { SourceView, Counterexample, VersionExplorer } from "@/components/Compare";
import { DependencyGuide } from "@/components/SourceEditor";
import { LiveCanvas } from "@/components/LiveCanvas";
import { Timeline, RacePicker } from "@/components/Workflow";
import type { Recipe } from "@/lib/studio-bridge";

function IconButton({
  label,
  click,
  disabled,
  active,
  children,
}: {
  label: string;
  click: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      className={"icon" + (active ? " active" : "")}
      aria-label={label}
      title={label}
      onClick={click}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Brand({ click, disabled }: { click: () => void; disabled?: boolean }) {
  return (
    <button className="brand" onClick={click} aria-label="Layer 首页" disabled={disabled}>
      <Mark />
      Layer
    </button>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = box.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={box}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === box.current) close();
      }}
    >
      <div className="modalContent">
        <div className="modalTop">
          <h2>{title}</h2>
          <IconButton label="关闭" click={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Help({ close }: { close: () => void }) {
  return (
    <Modal title="使用 Layer" close={close}>
      <div className="help">
        <h3>
          <Sparkles />
          从描述开始
        </h3>
        <p>
          告诉 Layer 谁来用、能做什么、喜欢什么风格。点击示例可以先填入需求，再编辑或发送。AI
          会按需求组织多文件 React 项目，自行选择支持的第三方库。试试让它把 CSV
          导入和统计图拆成独立文件，再在对话中要求移除一项功能。
        </p>
        <h3>
          <ListChecks />
          在预览里动手试
        </h3>
        <p>
          每次生成都会检查结构、渲染与启动异常。API
          日志示例还会用虚构数据核对筛选与统计。检查只覆盖列出的步骤，其他交互请在预览里试用。
        </p>
        <h3>
          <History />
          录制验收与版本对比
        </h3>
        <p>
          打开「录制验收」，用虚构数据操作，再点选一个结果作为预期。保存后，每次改版都会自动回放。点选编辑静态文案、切换主题、对比历史版本均不消耗模型额度。
        </p>
        <p>
          从历史记录选择旧版，确认恢复后即可从该版继续创作。当前浏览器凭匿名 Cookie 找回项目，清除
          Cookie
          或换设备会失去入口。支持本地保存的应用会在此浏览器按项目保留数据，刷新后可继续使用。分享、导出和验收回放均不携带这些数据。
        </p>
        <h3>
          <DownloadIcon />
          在本地运行
        </h3>
        <p>
          在「源码」中查看项目依赖。点击「编辑源码」可添加、修改或删除源文件，通过验收后保存为新版本。点击「导出
          React ZIP」，解压后检查源码，用 Node.js 22.12 或更新版本依次运行 <code>npm install</code>{" "}
          和 <code>npm run dev</code>。旧版 HTML 项目可先点击「升级
          React」，确认并发送需求后生成新版本。
        </p>
        <h3>
          <Box />
          数据和额度
        </h3>
        <p>
          需求、用于追改的代码和必要的修复反馈会发送给
          DeepSeek。导出的项目脱离了预览沙箱，运行前请检查源码。请只使用虚构数据，勿粘贴密钥或内部日志。预览限制外部网络访问。
        </p>
        <p>
          每位访客每 10 分钟最多调用模型 16 次，逢整十分钟重置。双方案占 2 次，只保存你选中的版本。
          自动修复另计 1 次。全站还有每日和累计额度，每日额度在北京时间 08:00 重置。
        </p>
        <p>分享会公开所选版本的页面和代码。撤销后原链接失效，已复制的副本仍可用。</p>
        <button className="primary" onClick={close}>
          知道了
        </button>
      </div>
    </Modal>
  );
}

function Composer({
  studio: s,
  home = false,
  initial = "",
  choose,
  reset,
  locked = false,
  reference,
  removeReference,
}: {
  studio: Studio;
  home?: boolean;
  initial?: string;
  choose?: Scenario;
  reset?: () => void;
  locked?: boolean;
  reference?: Version;
  removeReference?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [race, setRace] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (initial) {
      ref.current?.focus();
      ref.current?.setSelectionRange(initial.length, initial.length);
    }
  }, [initial]);
  const send = () => {
    if (!value.trim() || s.phase || locked) {
      ref.current?.focus();
      return;
    }
    const scenario =
      choose === "requests-v1" && /日志|请求/.test(value) ? "requests-v1" : "generic";
    void s.submit(
      value.trim(),
      scenario,
      reference ? { mode: "merge", referenceId: reference.id } : { mode: race ? "race" : "model" },
    );
    setRace(false);
    setValue("");
    reset?.();
  };
  return (
    <div className={"composer " + (home ? "large" : "small")}>
      {reference ? (
        <div className="composerFlag">
          <span className="mergeNotice">
            <GitMerge />
            将参考 v{reference.seq}，合并到当前版
          </span>
          <button aria-label="取消合并" onClick={removeReference}>
            <X />
          </button>
        </div>
      ) : race ? (
        <div className="composerFlag">并行生成两种设计 · 占用 2 次调用，只保留选中方案</div>
      ) : null}
      <textarea
        value={value}
        ref={ref}
        maxLength={1800}
        rows={3}
        aria-label={home ? "描述你的应用" : "继续修改应用"}
        disabled={!s.initialized || !!s.phase || locked}
        placeholder={
          home
            ? "描述你的想法，例如「做一个可以跟踪每周支出的记账工具」"
            : locked
              ? "恢复此版本后继续修改"
              : s.phase
                ? "正在处理本次需求…"
                : "描述想修改的地方…"
        }
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="composerFoot">
        <span className="model">
          <span className="modelDot" />
          <span>
            DeepSeek<span className="fullModel"> V4.1 Flash</span>
          </span>
        </span>
        {!reference && (
          <button
            className="raceToggle"
            aria-pressed={race}
            title="两个设计方向并行生成，使用 2 次模型调用"
            disabled={!s.initialized || locked || !!s.phase}
            onClick={() => setRace(!race)}
          >
            <Split />
            双方案
          </button>
        )}
        {value.length > 1500 && <small>{value.length}/1800</small>}
        <button
          aria-label={home ? "生成应用" : "发送修改"}
          title="Enter 发送，Shift + Enter 换行"
          className="primary send"
          disabled={!s.initialized || !!s.phase || locked || (!home && !value.trim())}
          onClick={send}
        >
          {s.phase ? <LoaderCircle className="spin" /> : home ? <Sparkles /> : <Send />}
          {home && (s.phase ? "创建中" : "生成应用")}
        </button>
      </div>
    </div>
  );
}
const dateLabel = (t: number) =>
  new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(t);
const packageExample =
  "做一个 CSV 收支分析应用，支持粘贴日期、类别和金额三列数据，内置示例，按类别筛选并展示收支条形图。把数据解析、计算和图表组件放在各自的目录里，使用 papaparse 解析 CSV，并用 decimal.js 精确计算金额。";
function Home({ studio: s, help }: { studio: Studio; help: () => void }) {
  const [choice, setChoice] = useState(-1);
  const [history, setHistory] = useState(false);
  const projectList = (
    <div className="projectList">
      {s.projects.length === 0 ? (
        <p className="emptyText">首次生成后，你的项目会出现在这里。</p>
      ) : (
        s.projects.map((p) => (
          <div className="projectEntry" key={p.id}>
            <button className="projectLink" onClick={() => s.navigate(p.id)}>
              <span className="badgeIcon">
                <Files />
              </span>
              <span>
                <strong>{p.title}</strong>
                <small>
                  {p.current ? "已保存" : "草稿"} · {dateLabel(p.updated)}
                </small>
              </span>
            </button>
            <IconButton label={"删除 " + p.title} click={() => s.discard(p.id)}>
              <Trash2 />
            </IconButton>
          </div>
        ))
      )}
    </div>
  );
  return (
    <div className="home">
      <header>
        <Brand click={() => s.navigate("")} />
        <div className="actions">
          <button
            className="soft jumpGallery"
            onClick={() =>
              document
                .getElementById("works")
                ?.scrollIntoView({ block: "center", behavior: "smooth" })
            }
          >
            <Box />
            精选作品
          </button>
          <button className="soft" onClick={() => setHistory(true)}>
            <History />
            我的项目{s.projects.length > 0 && <span className="num">{s.projects.length}</span>}
          </button>
          <span className="divider" />
          <IconButton label="使用指南" click={help}>
            <CircleHelp />
          </IconButton>
        </div>
      </header>
      <main>
        <Waves />
        <div className="shell">
          <div className="hero">
            <h1>
              把想法变成
              <span>
                应用
                <svg viewBox="0 0 124 16" preserveAspectRatio="none" aria-hidden>
                  <path
                    d="M3 12Q53 -3 120 6"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
              </span>
            </h1>
            <p>描述你的需求，让 AI 拆分 React 文件、选择依赖并检查应用。</p>
          </div>
          <Composer
            key={s.failed + "/" + choice}
            studio={s}
            home
            initial={choice === -2 ? packageExample : suggested[choice]?.text || s.failed}
            choose={suggested[choice]?.kind}
            reset={() => setChoice(-1)}
          />
          <div className="homeNotes">
            <p className="privacy">需求会发送至 DeepSeek，请勿输入敏感信息。</p>
            <DependencyGuide onExample={() => setChoice(-2)} />
          </div>
          <div className="examplesTop">
            <h2>从示例开始</h2>
            <span>点击填入需求</span>
          </div>
          <div className="examples">
            {suggested.map((item, i) => (
              <button
                key={item.title}
                className={"example" + (choice === i ? " chosen" : "")}
                onClick={() => setChoice(i)}
                aria-label={"填入示例 " + item.title}
              >
                <Picture kind={i} />
                <span className="exampleName">
                  {item.title}
                  <ArrowUpRight />
                </span>
              </button>
            ))}
          </div>
          <Gallery onOpen={(id) => void s.navigate(id)} ensureSession={s.ensureSession} />
          {s.projects.length > 0 && (
            <section className="recent">
              <div className="examplesTop">
                <h2>最近项目</h2>
                <button onClick={() => setHistory(true)}>查看全部</button>
              </div>
              {projectList}
            </section>
          )}
        </div>
      </main>
      {history && (
        <Modal title="我的项目" close={() => setHistory(false)}>
          {projectList}
        </Modal>
      )}
    </div>
  );
}
function downloadFile(name: string, content: BlobPart, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function Checks({
  run,
  active,
  code,
  recipes,
  onAsk,
  isHistorical,
}: {
  isHistorical: boolean;
  run: Run;
  active?: Version;
  code: AppCode | null;
  recipes: Recipe[];
  onAsk: (message: string) => void;
}) {
  const record = report(run, active?.id, code);
  const save = () =>
    downloadFile("layer-report.json", JSON.stringify(record, null, 2), "application/json");
  return (
    <div className="checkList">
      <div className="reportHead">
        <h2>检查结果 {record.artifact && "· v" + active?.seq}</h2>
        {run.mode !== "remix" && (
          <button className="borderBtn" onClick={save}>
            <DownloadIcon />
            {record.artifact ? "导出含源码的检查记录" : "导出检查"}
            <small>JSON</small>
          </button>
        )}
      </div>
      <p>{run.problem || run.summary}</p>
      {record.artifact && code?.checkedFiles && (
        <p>预览和工程导出已应用兼容修复。此处的检查结果及报告源码仍对应当时保存的原版。</p>
      )}
      {record.artifact && code && active?.scenario === "requests-v2" && (
        <Counterexample code={code} onAsk={onAsk} isHistorical={isHistorical} />
      )}
      <p className="runMeta">
        {record.elapsedMs / 1000} 秒 ·{" "}
        {record.tokens > 0
          ? record.tokens.toLocaleString() + " tokens"
          : run.mode === "manual" || run.mode === "remix"
            ? "未调用模型"
            : "用量未返回"}{" "}
        ·{" "}
        {run.mode === "remix"
          ? "副本"
          : run.scenario === "generic"
            ? "基础检查"
            : "含合成数据交互测试"}
        {run.checks.some((c) => c.rule.startsWith("录制 · ")) ? " · 已回放录制用例" : ""}
      </p>
      {!!run.checks.length && <p>结果仅覆盖以下步骤。</p>}
      {[...new Set(run.checks.map((c) => c.attempt))].reverse().map((a) => {
        const tests = run.checks.filter((c) => c.attempt === a);
        return (
          <section key={a}>
            <h3>
              {a === 2 ? "修复后" : run.mode === "manual" ? "编辑后" : "首次生成"}
              <span>
                {tests.filter((c) => c.status === "pass").length} / {tests.length} 通过
              </span>
            </h3>
            {tests.map((c, i) => (
              <div className="checkItem" key={i}>
                {c.status === "pass" ? (
                  <Check className="green" />
                ) : (
                  <AlertCircle className="red" />
                )}
                <div>
                  <strong>
                    {c.rule.startsWith("录制 · ")
                      ? "录制 · " +
                        (recipes.find((rec) => "录制 · " + rec.id === c.rule)?.name ?? "历史用例")
                      : c.rule}
                    {c.status === "unknown" ? " · 未确认" : ""}
                  </strong>
                  <p>{c.actual || "无观测结果"}</p>
                  {c.status !== "pass" && c.expected && <p>预期为 {c.expected}</p>}
                </div>
                <span>{c.durationMs} ms</span>
              </div>
            ))}
          </section>
        );
      })}
      {!run.checks.length && (
        <p>
          {run.mode === "remix"
            ? "副本仅复制源码，尚未重新验收。点选编辑或描述修改后，保存时会自动检查。"
            : "尚未收到检查结果。"}
        </p>
      )}
    </div>
  );
}
function Download({ code }: { code: AppCode }) {
  const save = () => {
    downloadFile("layer-react-app.zip", new Uint8Array(projectZip(code)), "application/zip");
  };
  return (
    <button
      className="exportProject"
      aria-label="导出 React 项目 ZIP"
      title="导出 React + Vite 工程，解压后运行 npm install 和 npm run dev"
      onClick={save}
    >
      <DownloadIcon />
      <span>
        导出 <span className="exportTech">React </span>ZIP
      </span>
    </button>
  );
}
function ChatTurn({
  run,
  version,
  show,
  preview,
  disabled,
}: {
  run: Run;
  version?: Version;
  show: () => void;
  preview: () => void;
  disabled: boolean;
}) {
  const tests = run.checks.filter((c) => c.attempt === run.attempt);
  return (
    <article className="turn">
      <div className="bubble">{run.prompt}</div>
      <div className="by">
        <Mark size={19} />
        Layer{" "}
        {run.mode && run.mode !== "model" && (
          <span className="vtag">
            {
              {
                manual: run.prompt.startsWith("编辑源码 · ") ? "源码编辑" : "点选编辑",
                race: "双方案",
                merge: "合并",
                remix: "副本",
              }[run.mode]
            }
          </span>
        )}
        {run.attempt > 1 && <span className="vtag">修复 1 次</span>}
      </div>
      <div className="answer">
        {run.state === "failed"
          ? (run.problem || "生成失败") +
            (run.mode === "merge" ? " 请在版本对比中重新选择参考版本。" : "")
          : run.mode === "manual" && run.state === "ready"
            ? "修改已通过检查，已保存为新版本。"
            : run.summary || "正在生成…"}
      </div>
      <Timeline events={run.timeline ?? []} />
      <div className="turnFoot">
        {version && (
          <button disabled={disabled} onClick={preview} className="vtag">
            <ScanEye />v{version.seq}
          </button>
        )}
        {run.checks.length > 0 && (
          <button className="checkSmall" onClick={show}>
            {run.state === "ready" ? <Check className="green" /> : <AlertCircle />}检查{" "}
            {tests.filter((c) => c.status === "pass").length}/{tests.length}
          </button>
        )}
        <small>{Math.max(0, (run.updated - run.created) / 1000).toFixed(1)} 秒</small>
      </div>
    </article>
  );
}
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span aria-hidden="true" className="elapsed">
      {seconds} 秒
    </span>
  );
}
function Workspace({ studio: s, help }: { studio: Studio; help: () => void }) {
  const d = s.detail!;
  const [mode, setMode] = useState<"edit" | "record" | "preview">("preview");
  const [sharing, setSharing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [reference, setReference] = useState<string>();
  const recipes = d.recipes ?? [];
  const [history, setHistory] = useState(false);
  const [panel, setPanel] = useState<"preview" | "code" | "checks">("preview");
  const [visibleChat, setVisibleChat] = useState(true);
  const [mobileChat, setMobileChat] = useState(false);
  const [device, setDevice] = useState(false);
  const [wide, setWide] = useState(false);
  const [pin, setPin] = useState<Run | null>(null);
  const [reload, setReload] = useState(0);
  const [custom, setCustom] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const active = s.selected?.version ?? d.versions.find((v) => v.id === d.project.current);
  const code = s.selected?.code ?? d.code;
  const last = d.runs.at(-1);
  const diagnostics =
    pin ??
    (last?.state === "failed" && !s.selected ? last : d.runs.find((r) => r.id === active?.runId)) ??
    last;
  const busy = !!s.phase;
  const ask = (message: string, vid?: string) => {
    s.unselect();
    setWide(false);
    setPanel("preview");
    setPin(null);
    setMode("preview");
    setHistory(false);
    setComparing(false);
    setReference(vid);
    setCustom(message.slice(0, 1800));
    setMobileChat(true);
    setVisibleChat(true);
  };
  function toggle(next: "edit" | "record") {
    setMode(next === mode && panel === "preview" ? "preview" : next);
    setDevice(false);
    setPanel("preview");
    setMobileChat(false);
  }
  function openHistory(compare = false) {
    setComparing(compare);
    setHistory(true);
  }
  function persist(draft: AppCode, note: string, source = false) {
    setMode("preview");
    setPanel(source ? "code" : "preview");
    setPin(null);
    setMobileChat(false);
    setReference(undefined);
    void s.submit(note || "更新页面样式", active?.scenario, { mode: "manual", code: draft });
  }
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [s.phase, d.runs.length, s.pending, mobileChat, s.events.length]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWide(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  function seeChecks(r: Run) {
    setPin(r);
    setPanel("checks");
    setMobileChat(false);
  }
  function seeVersion(v: Version) {
    setMode("preview");
    setHistory(false);
    setReference(undefined);
    setCustom("");
    void s.peek(v);
    setPin(null);
    setPanel("preview");
    setMobileChat(false);
  }
  const retry = () => {
    setPin(null);
    setPanel("preview");
    setMobileChat(false);
    void s.submit(s.failed, last?.scenario);
  };
  return (
    <div
      className={
        "studio" +
        (wide ? " wide" : "") +
        (!visibleChat ? " hiddenChat" : "") +
        (mobileChat ? " showChat" : "")
      }
    >
      <header>
        <div className="projectHeading">
          <Brand click={() => s.navigate("")} disabled={busy} />
          <span className="slash">/</span>
          <span className="title">{d.project.title}</span>
          {active && (
            <button className="vtag" disabled={busy} onClick={() => openHistory()}>
              v{active.seq}
              <ChevronDown />
            </button>
          )}
        </div>
        <div className="actions">
          <button
            aria-label="历史版本"
            className="soft"
            disabled={busy || !d.versions.length}
            onClick={() => openHistory()}
          >
            <History />
            <span>历史版本</span>
          </button>
          <button
            aria-label="新建项目"
            className="borderBtn"
            disabled={busy}
            onClick={() => s.navigate("")}
          >
            <Plus />
            <span>新建项目</span>
          </button>
          {active && (
            <button
              className="primary publishBtn"
              aria-label="发布分享"
              disabled={busy}
              onClick={() => setSharing(true)}
            >
              <Share2 />
              <span>发布</span>
            </button>
          )}
          <IconButton label="使用指南" click={help}>
            <CircleHelp />
          </IconButton>
        </div>
      </header>
      <main>
        <aside className="chat">
          <div className="railHead">
            <MessageCircle />
            项目对话
            <IconButton
              label="收起对话"
              click={() => {
                setVisibleChat(false);
                setMobileChat(false);
              }}
            >
              <PanelRightClose />
            </IconButton>
          </div>
          <div className="turns" ref={end}>
            {d.runs
              .filter((r) => ["failed", "ready"].includes(r.state))
              .map((r) => {
                const v = d.versions.find((v) => v.runId === r.id);
                return (
                  <ChatTurn
                    key={r.id}
                    run={r}
                    version={v}
                    disabled={busy}
                    show={() => seeChecks(r)}
                    preview={() => v && seeVersion(v)}
                  />
                );
              })}
            {busy && (
              <>
                {(s.pending || last?.state === "checking" || last?.state === "generating") && (
                  <div className="bubble">{s.pending || last?.prompt}</div>
                )}
                <div className="by">
                  <Mark size={19} />
                  Layer
                </div>
                <div className="progress" role="status">
                  <LoaderCircle className="spin" />
                  {s.phase}
                  {s.checking?.attempt === 2 ? " · 第 2 次" : ""}
                  <Elapsed />
                </div>
                <Timeline live events={s.events} />
                {s.checking?.summary && <div className="answer">{s.checking.summary}</div>}
              </>
            )}
            {!busy && s.failed && !s.selected && (
              <button className="borderBtn retry" onClick={retry}>
                <RotateCcw />
                重新生成
              </button>
            )}
          </div>
          <div className="composeRow">
            {!busy && !s.selected && active?.scenario === "requests-v1" && (
              <button className="suggest" onClick={() => setCustom(followUp)}>
                <Plus />
                添加请求去重开关
              </button>
            )}
            <Composer
              key={custom || d.project.current || d.project.id}
              studio={s}
              locked={!!s.selected}
              initial={custom}
              reference={d.versions.find((v) => v.id === reference)}
              removeReference={() => setReference(undefined)}
              reset={() => {
                setMode("preview");
                setReference(undefined);
                setCustom("");
                setPin(null);
                setPanel("preview");
                setMobileChat(false);
              }}
            />
          </div>
        </aside>
        <section className="work">
          <div className="bar">
            {!wide && (
              <button
                title="项目对话"
                aria-label="项目对话"
                className={"icon chatOpener " + (visibleChat ? "mobileOnly" : "")}
                onClick={() => {
                  setVisibleChat(true);
                  setMobileChat(true);
                }}
              >
                <PanelLeft />
              </button>
            )}
            <div className="tabs">
              <button aria-pressed={panel === "preview"} onClick={() => setPanel("preview")}>
                <Monitor />
                预览
              </button>
              <button
                aria-pressed={panel === "code"}
                disabled={!code}
                onClick={() => setPanel("code")}
              >
                <CodeXml />
                源码
              </button>
              <button
                aria-pressed={panel === "checks"}
                disabled={!diagnostics}
                onClick={() => {
                  setPin(null);
                  setPanel("checks");
                }}
              >
                <ListChecks />
                检查
              </button>
            </div>
            {code && (
              <div className="tools">
                {!s.selected && (
                  <>
                    <button
                      disabled={busy}
                      aria-pressed={mode === "edit" && panel === "preview"}
                      aria-label="点选编辑"
                      title="点选编辑与主题"
                      onClick={() => toggle("edit")}
                    >
                      <MousePointer2 />
                      <span className="toolLabel">点选编辑</span>
                    </button>
                    <button
                      disabled={busy}
                      aria-pressed={mode === "record" && panel === "preview"}
                      aria-label="录制验收"
                      title="录制验收与回放"
                      onClick={() => toggle("record")}
                    >
                      <CircleDot />
                      <span className="toolLabel">录制验收</span>
                      {!!recipes.length && <span className="recordCount">{recipes.length}</span>}
                    </button>
                  </>
                )}
                <button
                  aria-label="版本对比"
                  title="版本对比"
                  disabled={busy || d.versions.length < 2}
                  onClick={() => openHistory(true)}
                >
                  <GitCompare />
                  <span className="toolLabel">对比</span>
                </button>
              </div>
            )}
            <div className="right">
              {panel === "preview" && code && mode === "preview" && (
                <>
                  <IconButton
                    label={device ? "桌面预览" : "手机预览"}
                    active={device}
                    click={() => setDevice(!device)}
                  >
                    {device ? <Monitor /> : <Smartphone />}
                  </IconButton>
                  <IconButton label="重新加载预览" click={() => setReload((i) => i + 1)}>
                    <RotateCcw />
                  </IconButton>
                </>
              )}
              {code?.react || code?.files ? (
                <Download code={code} />
              ) : code && !s.selected ? (
                <button
                  className="exportProject"
                  disabled={busy}
                  title="预填升级需求，发送后生成可导出的 React 项目"
                  onClick={() =>
                    ask("请将当前 HTML 应用升级为多文件 React 项目，保留现有布局、交互与功能。")
                  }
                >
                  <Sparkles /> 升级 React
                </button>
              ) : null}
              <IconButton label={wide ? "退出展开" : "展开工作区"} click={() => setWide(!wide)}>
                {wide ? <Minimize2 /> : <Expand />}
              </IconButton>
            </div>
          </div>
          {s.selected && (
            <div className="restore">
              <span>正在查看 v{s.selected.version.seq}</span>
              <button
                disabled={busy}
                onClick={() => {
                  s.unselect();
                  setPin(null);
                }}
              >
                返回当前版本
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  setPin(null);
                  void s.restore();
                }}
              >
                恢复此版本
              </button>
            </div>
          )}
          {busy && code && (
            <div className="busyStrip">
              <LoaderCircle className="spin" />
              {s.phase}，当前版本仍可使用
            </div>
          )}
          <div className={"canvas " + (device ? "phone" : "")} hidden={panel !== "preview"}>
            {code ? (
              <LiveCanvas
                key={active?.id + "-" + reload}
                projectId={s.selected ? undefined : d.project.id}
                code={code}
                mode={s.selected ? "preview" : mode}
                onMode={setMode}
                recipes={recipes}
                onRecipes={s.saveRecipes}
                onSave={persist}
                onAsk={ask}
                locked={busy || !!s.selected}
              />
            ) : (
              <div className="waiting">
                {busy ? (
                  <>
                    <div className="builder">
                      <Mark size={48} />
                    </div>
                    <h2>{s.phase}</h2>
                    <div className="waitTrace">
                      <Timeline live events={s.events.slice(-4)} />
                    </div>
                    <p>
                      已等待 <Elapsed />
                      ，完成检查后自动打开。
                    </p>
                  </>
                ) : (
                  <>
                    <Box />
                    <h2>{s.failed ? "本轮未生成可用版本" : "还没有可用版本"}</h2>
                    <p>{last?.problem || "在对话中描述你的应用，即可开始生成。"}</p>
                    {s.failed && (
                      <button className="borderBtn" onClick={retry}>
                        <RotateCcw />
                        重新生成
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          {panel === "code" && code && (
            <SourceView
              key={active?.id}
              code={code}
              save={
                s.selected
                  ? undefined
                  : {
                      last,
                      phase: s.phase,
                      error: s.error,
                      onSave: (draft, note) => persist(draft, note, true),
                    }
              }
            />
          )}
          {panel === "checks" && diagnostics && (
            <Checks
              isHistorical={!!s.selected}
              run={diagnostics}
              active={active}
              code={code}
              recipes={recipes}
              onAsk={ask}
            />
          )}
        </section>
      </main>
      {sharing && active && (
        <ShareModal project={d.project} version={active} close={() => setSharing(false)} />
      )}
      {s.race && <RacePicker decision={s.race} />}
      {!wide && (
        <div className="phoneNav">
          <button aria-pressed={mobileChat} onClick={() => setMobileChat(true)}>
            <MessageCircle />
            对话
          </button>
          <button aria-pressed={!mobileChat} onClick={() => setMobileChat(false)}>
            <Monitor />
            工作区
          </button>
        </div>
      )}
      {history && (
        <VersionExplorer
          detail={d}
          recipes={recipes}
          initialCompare={comparing}
          onPreview={seeVersion}
          onAsk={ask}
          close={() => {
            setHistory(false);
            setComparing(false);
            setPanel("preview");
            setPin(null);
            setMobileChat(false);
          }}
        />
      )}
    </div>
  );
}

export default function Page() {
  const s = useStudio();
  const [help, setHelp] = useState(false);
  return (
    <>
      {s.shared ? (
        <PublicApp
          key={s.shared}
          id={s.shared}
          home={() => void s.navigate("")}
          onOpen={(id) => void s.navigate(id)}
        />
      ) : s.opening ? (
        <div className="loading">
          <LoaderCircle className="spin" />
          正在打开项目
        </div>
      ) : s.detail ? (
        <Workspace studio={s} help={() => setHelp(true)} />
      ) : (
        <Home studio={s} help={() => setHelp(true)} />
      )}
      {s.error && (
        <div className="toast" role="alert">
          <AlertCircle />
          {s.error}
          <IconButton label="关闭提示" click={s.clearError}>
            <X />
          </IconButton>
        </div>
      )}
      {help && <Help close={() => setHelp(false)} />}
    </>
  );
}
