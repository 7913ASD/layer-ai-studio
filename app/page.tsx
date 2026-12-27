"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowUp,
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
  Copy,
  CheckCheck,
  Expand,
  Minimize2,
  Box,
} from "lucide-react";
import { Mark, Picture, Waves } from "@/components/art";
import { suggested, followUp, useStudio, type Studio } from "@/lib/use-studio";
import { previewDocument, type AppCode } from "@/lib/preview";
import type { Run, Scenario, Version } from "@/lib/types";
import { report } from "@/lib/report";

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
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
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
          告诉 Layer
          谁来用、能做什么、喜欢什么风格。点击示例可以先填入需求，再编辑或发送。当前支持自包含的
          HTML、CSS 和 JavaScript 小应用。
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
          回到任意版本
        </h3>
        <p>
          从历史记录选择旧版，确认恢复后即可从该版继续创作。当前浏览器凭匿名 Cookie 找回项目，清除
          Cookie 或换设备会失去入口。预览中输入的临时数据不会随版本保存。
        </p>
        <h3>
          <Box />
          数据和额度
        </h3>
        <p>
          需求、用于追改的代码和必要的修复反馈会发送给 DeepSeek。导出的 HTML
          脱离了预览沙箱，运行前请检查源码。请只使用虚构数据，勿粘贴密钥或内部日志。预览限制外部网络访问。每
          10 分钟最多 5 次模型调用，自动修复也会计入。全站另有总量限制。
        </p>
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
}: {
  studio: Studio;
  home?: boolean;
  initial?: string;
  choose?: Scenario;
  reset?: () => void;
  locked?: boolean;
}) {
  const [value, setValue] = useState(initial);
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
    const scenario = choose === "requests-v1" && /日志|请求/.test(value) ? "requests-v1" : "generic";
    void s.submit(value.trim(), scenario);
    setValue("");
    reset?.();
  };
  return (
    <div className={"composer " + (home ? "large" : "small")}>
      <textarea
        value={value}
        ref={ref}
        maxLength={1800}
        rows={3}
        aria-label={home ? "描述你的应用" : "继续修改应用"}
        disabled={!!s.phase || locked}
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
          DeepSeek V4.1 Flash
        </span>
        {value.length > 1500 && <small>{value.length}/1800</small>}
        <button
          aria-label={home ? "生成应用" : "发送修改"}
          title="Enter 发送，Shift + Enter 换行"
          className="primary send"
          disabled={!!s.phase || locked || (!home && !value.trim())}
          onClick={send}
        >
          {s.phase ? <LoaderCircle className="spin" /> : home ? <Sparkles /> : <ArrowUp />}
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
            <p>描述你的需求，让 AI 编写、运行并检查应用。</p>
          </div>
          <Composer
            key={s.failed || choice}
            studio={s}
            home
            initial={suggested[choice]?.text || s.failed}
            choose={suggested[choice]?.kind}
            reset={() => setChoice(-1)}
          />
          <p className="privacy">需求会发送至 DeepSeek，请勿输入敏感信息。</p>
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
function downloadFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime + ";charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function Checks({ run, active, code }: { run: Run; active?: Version; code: AppCode | null }) {
  const record = report(run, active?.id, code);
  const save = () =>
    downloadFile("layer-report.json", JSON.stringify(record, null, 2), "application/json");
  return (
    <div className="checkList">
      <div className="reportHead">
        <h2>检查结果 {record.artifact && "· v" + active?.seq}</h2>
        <button className="borderBtn" onClick={save}>
          <DownloadIcon />
          {record.artifact ? "导出源码与检查" : "导出检查"}
          <small>JSON</small>
        </button>
      </div>
      <p>{run.summary || run.problem}</p>
      <p className="runMeta">
        {record.elapsedMs / 1000} 秒 ·{" "}
        {record.tokens > 0 ? record.tokens.toLocaleString() + " tokens" : "用量未返回"} ·{" "}
        {run.scenario === "generic" ? "仅检查结构与启动" : "含合成数据交互测试"}
      </p>
      <p>结果来自本次浏览器观测，仅覆盖以下步骤。</p>
      {[...new Set(run.checks.map((c) => c.attempt))].reverse().map((a) => {
        const tests = run.checks.filter((c) => c.attempt === a);
        return (
          <section key={a}>
            <h3>
              {a === 2 ? "修复后" : "首次生成"}
              <span>
                {tests.filter((c) => c.status === "pass").length} / {tests.length} 通过
              </span>
            </h3>
            {tests.map((c, i) => (
              <div className="checkItem" key={i}>
                {c.status === "pass" ? <Check className="green" /> : <AlertCircle className="red" />}
                <div>
                  <strong>
                    {c.rule}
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
      {!run.checks.length && <p>尚未收到检查结果。</p>}
    </div>
  );
}
function Download({ code }: { code: AppCode }) {
  const save = () => {
    downloadFile("layer-app.html", previewDocument(code), "text/html");
  };
  return (
    <IconButton label="下载 HTML 源码" click={save}>
      <DownloadIcon />
    </IconButton>
  );
}
function Code({ code }: { code: AppCode }) {
  const [copied, setCopied] = useState(false);
  const content = previewDocument(code);
  const [manual, setManual] = useState(false);
  const pre = useRef<HTMLPreElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      if (pre.current) {
        const range = document.createRange();
        range.selectNodeContents(pre.current);
        const select = window.getSelection();
        select?.removeAllRanges();
        select?.addRange(range);
        setManual(true);
      }
    }
  }
  return (
    <div className="code">
      <div className="file">
        <CodeXml /> index.html
        <button className="soft" onClick={copy}>
          {copied ? <CheckCheck /> : <Copy />}
          {copied ? "已复制" : manual ? "已选中，请手动复制" : "复制"}
        </button>
      </div>
      <pre ref={pre}>{content}</pre>
    </div>
  );
}
function VersionModal({ studio: s, close }: { studio: Studio; close: () => void }) {
  return (
    <Modal title="版本历史" close={close}>
      <p className="guide">先查看版本，再决定是否恢复。历史记录会一直保留到项目被删除。</p>
      <div className="versionList">
        {s.detail!.versions.map((v) => {
          const parent = s.detail!.versions.find((x) => x.id === v.parent);
          return (
            <button
              key={v.id}
              className="versionRow"
              onClick={() => {
                void s.peek(v);
                close();
              }}
            >
              <span className="vtag">v{v.seq}</span>
              <span className="versionInfo">
                <strong>{v.summary}</strong>
                <small>
                  {dateLabel(v.created)} {parent && " · 基于 v" + parent.seq}
                </small>
              </span>
              {v.id === s.detail!.project.current ? <small className="green">当前</small> : <ScanEye />}
            </button>
          );
        })}
      </div>
    </Modal>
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
        Layer {run.attempt > 1 && <span className="vtag">修复 1 次</span>}
      </div>
      <div className="answer">{run.state === "failed" ? run.problem : run.summary || "正在生成…"}</div>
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
  const src = code ? previewDocument(code) : "";
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [s.phase, d.runs.length, s.pending, mobileChat]);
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
            <button className="vtag" disabled={busy} onClick={() => setHistory(true)}>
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
            onClick={() => setHistory(true)}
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
              key={custom || d.project.revision}
              studio={s}
              locked={!!s.selected}
              initial={custom}
              reset={() => {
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
              <button aria-pressed={panel === "code"} disabled={!code} onClick={() => setPanel("code")}>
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
            <div className="right">
              {panel === "preview" && code && (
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
              {code && <Download code={code} />}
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
              <iframe
                key={active?.id + "-" + reload}
                title="应用预览"
                referrerPolicy="no-referrer"
                sandbox="allow-scripts"
                srcDoc={src}
              />
            ) : (
              <div className="waiting">
                {busy ? (
                  <>
                    <div className="builder">
                      <Mark size={48} />
                    </div>
                    <h2>{s.phase}</h2>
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
          {panel === "code" && code && <Code code={code} />}
          {panel === "checks" && diagnostics && (
            <Checks run={diagnostics} active={active} code={code} />
          )}
        </section>
      </main>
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
        <VersionModal
          studio={s}
          close={() => {
            setHistory(false);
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
      {s.opening ? (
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
