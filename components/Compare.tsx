"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  CheckCheck,
  ChevronDown,
  CodeXml,
  Columns2,
  Copy,
  FileDiff,
  FolderOpen,
  FileCode2,
  FileText,
  FileJson,
  Terminal,
  GitBranch,
  LoaderCircle,
  PencilLine,
  Play,
  RotateCcw,
  ScanEye,
  Search,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { type AppCode, type Check, previewDocument } from "@/lib/preview";
import { api } from "@/lib/use-studio";
import { projectFiles, sourceFiles } from "@/lib/project-files";
import { SourceEditor, DependencyGuide, type SourceSave } from "./SourceEditor";
import { replayRecipe, type Recipe } from "@/lib/studio-bridge";
import type { Detail, Version } from "@/lib/types";
import {
  changes,
  fileTree,
  type ProjectNode,
  commonCases,
  findCounterexample,
  probes,
  rateCase,
  teachingCode,
  versionTree,
  type Trial,
  type SearchResult,
} from "@/lib/comparison";
import "./compare.css";

function highlight(line: string) {
  // Tokenize to text nodes only. Untrusted markup never enters the host DOM.
  const tokens =
    /(\/\/.*|<!--.*|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|<\/?[a-zA-Z][\w-]*|\b(?:import|export|from|function|return|class|const|let|var|if|else|for|of|in|try|catch|throw|new|this|async|await|true|false|null|undefined|break|continue|while|switch|case|default)\b|#[a-fA-F0-9]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|ms|vh|vw|%)?|\b[a-zA-Z_][\w-]*(?=\s*[:=(]))/g;
  return line.split(tokens).map((t, i) => {
    if (!(i % 2)) return t;
    const type = /^(\/|<!--)/.test(t)
      ? "comment"
      : /^['"\x60]/.test(t)
        ? "string"
        : t.startsWith("<")
          ? "tag"
          : /^[\d#]/.test(t)
            ? "number"
            : "name";
    return (
      <span className={"lx-" + type} key={i}>
        {t}
      </span>
    );
  });
}
function ProjectTree({
  entries,
  selected,
  choose,
}: {
  entries: ProjectNode[];
  selected: string;
  choose: (path: string) => void;
}) {
  return entries.map(({ path, name, children }) => {
    if (children)
      return (
        <details key={path} open>
          <summary className="lx-folder" title={path}>
            <ChevronDown />
            <FolderOpen />
            <span>{name}</span>
          </summary>
          <div className="lx-children">
            <ProjectTree entries={children} selected={selected} choose={choose} />
          </div>
        </details>
      );
    const Icon = name.endsWith(".md") ? FileText : name.endsWith(".json") ? FileJson : FileCode2;
    return (
      <button
        key={path}
        aria-current={path === selected ? "true" : undefined}
        aria-label={path}
        title={path}
        onClick={() => choose(path)}
      >
        <Icon className={"lx-ext-" + name.split(".").at(-1)} />
        <span>{name}</span>
      </button>
    );
  });
}

export function SourceView({ code, save }: { code: AppCode; save?: SourceSave }) {
  const [editing, setEditing] = useState(false);
  const isReact = !!(code.react || code.files);
  const files = useMemo<Record<string, string>>(
    () => (isReact ? projectFiles(code) : { "index.html": previewDocument(code) }),
    [code, isReact],
  );
  const [selected, setSelected] = useState("src/App.jsx");
  const pre = useRef<HTMLPreElement>(null);
  const paths = Object.keys(files);
  const path = paths.includes(selected) ? selected : paths[0];
  const editable = isReact && save && Object.hasOwn(sourceFiles(code), path);
  return (
    <div className="code">
      <div className="lx-sourceBody">
        {isReact && (
          <nav className="lx-files" aria-label="项目文件">
            <div className="lx-filesTitle">
              项目文件 <small>{paths.length}</small>
            </div>
            <ProjectTree entries={fileTree(paths)} selected={path} choose={setSelected} />
          </nav>
        )}
        <div className="lx-sourceMain">
          <div className="file">
            <CodeXml />
            <span className={isReact ? "lx-path" : ""} title={path}>
              {path}
            </span>
            {isReact && (
              <div className="lx-pathPicker">
                <select
                  aria-label="选择源码文件"
                  value={path}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  {paths.map((file) => (
                    <option key={file}>{file}</option>
                  ))}
                </select>
                <ChevronDown />
              </div>
            )}
            {editable && (
              <button
                className="soft lx-editButton"
                aria-label="编辑源码"
                title="编辑源码"
                disabled={!!save?.phase}
                onClick={() => setEditing(true)}
              >
                <PencilLine /> <span>编辑源码</span>
              </button>
            )}
            <CopyFile key={path} content={files[path]} pre={pre} />
          </div>
          <pre key={path} ref={pre}>
            <SourceText content={files[path]} />
          </pre>
        </div>
      </div>
      {editing && save && (
        <SourceEditor code={code} start={path} save={save} close={() => setEditing(false)} />
      )}
      <div className="lx-sourceFoot">
        {isReact ? (
          <>
            <DependencyGuide manifest={files["package.json"]} />
            <span className="lx-runCommands">
              <Terminal /> 解压后运行 <code>npm install</code> 和 <code>npm run dev</code>
            </span>
          </>
        ) : (
          <>旧版 HTML 暂不支持导出 React 工程。将它设为当前版本，再通过对话升级即可。</>
        )}
      </div>
    </div>
  );
}
function CopyFile({ content, pre }: { content: string; pre: React.RefObject<HTMLPreElement | null> }) {
  const [notice, setNotice] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setNotice("已复制");
    } catch {
      if (!pre.current) return;
      const range = document.createRange();
      range.selectNodeContents(pre.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setNotice("请手动复制");
    }
    setTimeout(() => setNotice(""), 2200);
  }
  return (
    <button
      className="soft"
      onClick={copy}
      aria-label={notice || "复制"}
      title="复制"
      aria-live="polite"
    >
      {notice ? <CheckCheck /> : <Copy />}
      <span>{notice || "复制"}</span>
    </button>
  );
}
function SourceText({ content }: { content: string }) {
  const lines = useMemo(
    () =>
      content.split("\n").map((line, i, sourceLines) => (
        <span key={i} className="lx-sourceLine" data-line={i + 1}>
          {highlight(line)}
          {i < sourceLines.length - 1 ? "\n" : ""}
        </span>
      )),
    [content],
  );
  return lines;
}

const displayName = (file: string) => (/^(html|css|js)$/.test(file) ? file.toUpperCase() : file);
const fileStatus = (kind: string) => (kind === "added" ? "新增 " : kind === "deleted" ? "删除 " : "");

type Pair = { before: AppCode; after: AppCode };
export function DiffView({ before, after }: Pair) {
  const files = useMemo(() => changes(before, after), [before, after]);
  const [full, setFull] = useState(false);
  const [selected, setSelected] = useState("all");
  const changed = files.filter((f) => f.added || f.removed);
  if (!changed.length) return <div className="lx-note">两份源码逐行一致。</div>;
  const file = changed.some((f) => f.file === selected) ? selected : "all";
  return (
    <div className="lx-diff">
      <div className="lx-diffHead">
        <div className="lx-inline">
          <button aria-pressed={file === "all"} onClick={() => setSelected("all")}>
            全部
          </button>
          {changed.map((f) => (
            <button
              key={f.file}
              title={f.file}
              aria-pressed={f.file === file}
              onClick={() => setSelected(f.file)}
            >
              <span>
                {fileStatus(f.kind)}
                {displayName(f.file)}
              </span>{" "}
              <b>+{f.added}</b> <i>−{f.removed}</i>
            </button>
          ))}
        </div>
        <label>
          <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />{" "}
          显示未变行
        </label>
      </div>
      <div className="lx-diffBody">
        {changed
          .filter((f) => file === "all" || f.file === file)
          .map((f) => (
            <section key={f.file}>
              <div className="lx-fileLabel">
                {fileStatus(f.kind)}
                {displayName(f.file)} · 旧行号 / 新行号
              </div>
              {f.rows.map((row, i) => {
                const kind = !row.left ? "plus" : !row.right ? "minus" : "same";
                if (!full && kind === "same") return null;
                return (
                  <div key={i} className={"lx-diffRow " + kind}>
                    <span>{row.left}</span>
                    <span>{row.right}</span>
                    <span>{kind === "plus" ? "+" : kind === "minus" ? "−" : " "}</span>
                    <code>{highlight(row.text)}</code>
                  </div>
                );
              })}
            </section>
          ))}
      </div>
    </div>
  );
}

const statusText = { pass: "通过", fail: "不符", unknown: "未确认" };
function Observation({ check }: { check: Check }) {
  return (
    <div className={"lx-observation lx-" + check.status}>
      <strong>{statusText[check.status]}</strong> {check.expected && <>预期 {check.expected} · </>}
      实测 {check.actual || "未收到结果"}
    </div>
  );
}

type Loaded = { id: string; code?: AppCode; error?: string };
function useSnapshot(detail: Detail, version: Version) {
  const { id: project, current } = detail.project;
  const id = version.id;
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (id === current && detail.code) return;
    let valid = true;
    api<{ code: AppCode }>("/" + project + "/versions/" + id).then(
      ({ code }) => {
        if (valid) setLoaded({ id, code });
      },
      () => {
        if (valid) setLoaded({ id, error: "未能读取 v" + version.seq });
      },
    );
    return () => {
      valid = false;
    };
  }, [id, current, project, detail.code, attempt, version.seq]);
  const result =
    id === current && detail.code ? { id, code: detail.code } : loaded?.id === id ? loaded : undefined;
  return {
    code: result?.code,
    error: result?.error,
    retry: () => {
      setLoaded(undefined);
      retry((n) => n + 1);
    },
  };
}

type ExplorerProps = {
  detail: Detail;
  recipes: Recipe[];
  initialCompare?: boolean;
  close: () => void;
  onPreview: (v: Version) => void;
  onAsk: (prompt: string, referenceId?: string) => void;
};
type Mode = "view" | "split" | "diff";

export function VersionExplorer(props: ExplorerProps) {
  return props.detail.versions.length ? <Explorer {...props} /> : null;
}
function Explorer({ detail, recipes, initialCompare, close, onPreview, onAsk }: ExplorerProps) {
  const { versions, project } = detail;
  const current = versions.find((v) => v.id === project.current) ?? versions[0];
  const [right, setRight] = useState(current);
  const [left, setLeft] = useState(
    versions.find((v) => v.id === current.parent) ??
      versions.find((v) => v.id !== current.id) ??
      current,
  );
  const [mode, setMode] = useState<Mode>(initialCompare && versions.length > 1 ? "split" : "view");
  const dialog = useRef<HTMLDialogElement>(null);
  const [tree, setTree] = useState(false);
  const compare = mode !== "view";
  const a = useSnapshot(detail, compare ? left : current);
  const b = useSnapshot(detail, right);
  const nodes = versionTree(versions);
  const parents = new Set(versions.map((v) => v.parent));
  const date = new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format;
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    node?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    return () => node?.close();
  }, []);
  function choose(v: Version, side: "A" | "B") {
    if (side === "B") {
      if (v.id === left.id) setLeft(right);
      setRight(v);
    } else {
      if (v.id === right.id) setRight(left);
      setLeft(v);
    }
    setTree(false);
  }
  function selector(side: "A" | "B", selected: Version) {
    return (
      <label className="lx-select">
        <b>{side}</b>
        <select
          aria-label={"版本 " + side}
          value={selected.id}
          onChange={(e) => choose(versions.find((v) => v.id === e.target.value)!, side)}
        >
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              v{v.seq}
              {project.current === v.id ? " · 当前" : ""}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const reference = right.id !== current.id ? right : compare ? left : undefined;
  function suggest() {
    if (!reference) return;
    const prompt =
      "保留当前应用的主要功能，合并 v" +
      reference.seq +
      " 中的改动（" +
      reference.summary +
      "）。请保持现有交互可用并处理冲突。";
    close();
    onAsk(prompt, reference.id);
  }
  const old = compare ? a.error : null;
  return (
    <dialog
      ref={dialog}
      className="lx-dialog"
      aria-label="版本历史"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="lx-shell">
        <div className="lx-heading">
          <h2>
            <GitBranch />
            版本历史
          </h2>
          <small>{versions.length} 个版本</small>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <div className="lx-layout">
          <div className="lx-branches">
            <button className="lx-treeToggle" aria-expanded={tree} onClick={() => setTree(!tree)}>
              <GitBranch />
              版本树 · v{right.seq}
              <ChevronDown />
            </button>
            <div className={"lx-tree " + (tree ? "lx-open" : "")}>
              <div className="lx-treeTitle">版本树</div>
              {nodes.map(({ version: v, depth, last, rails, fork }) => {
                const selected = right.id === v.id;
                const parent = versions.find((p) => p.id === v.parent);
                const x = Math.min(depth, 4) * 14;
                return (
                  <button
                    className="lx-node"
                    key={v.id}
                    aria-current={selected}
                    onClick={() => choose(v, "B")}
                    style={{ paddingLeft: x + 29 }}
                  >
                    {rails
                      .filter((n) => n < 4)
                      .map((n) => (
                        <span key={n} className="lx-rail" style={{ left: 11 + n * 14 }} />
                      ))}
                    {parents.has(v.id) && <span className="lx-tail" style={{ left: x + 11 }} />}
                    {parent && (
                      <span
                        className={fork ? "lx-elbow" : "lx-stem"}
                        style={{ left: x + (fork ? -3 : 11) }}
                      />
                    )}
                    {fork && !last && <span className="lx-rail" style={{ left: x - 3 }} />}
                    <span className="lx-dot" style={{ left: x + 6 }} />
                    <span className="lx-nodeLabel">
                      <b>v{v.seq}</b>
                      {v.id === current.id && <span className="green">当前</span>}
                      {compare && (selected || v.id === left.id) && (
                        <span className="vtag">{selected ? "B" : "A"}</span>
                      )}
                    </span>
                    <span>{v.summary}</span>
                    <small>
                      {date(v.created)}
                      {parent ? " · 基于 v" + parent.seq : ""}
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="lx-main">
            <div className="lx-tools">
              <div className="tabs">
                <button aria-pressed={mode === "view"} onClick={() => setMode("view")}>
                  <ScanEye />
                  预览
                </button>
                <button
                  disabled={versions.length < 2}
                  aria-pressed={mode === "split"}
                  onClick={() => setMode("split")}
                >
                  <Columns2 />
                  左右对照
                </button>
                <button
                  disabled={versions.length < 2}
                  aria-pressed={mode === "diff"}
                  onClick={() => setMode("diff")}
                >
                  <FileDiff />
                  源码差异
                </button>
              </div>
              {compare && (
                <div className="lx-inline">
                  {selector("A", left)}
                  <button className="icon" onClick={() => choose(left, "B")} aria-label="交换版本">
                    <ArrowLeftRight />
                  </button>
                  {selector("B", right)}
                </div>
              )}
            </div>
            <div className="lx-summary">
              {compare && (
                <div>
                  <b>A · v{left.seq}</b> {left.summary}
                </div>
              )}
              <div>
                <b>
                  {compare ? "B · " : ""}v{right.seq}
                </b>{" "}
                {right.summary}
              </div>
            </div>
            {old || b.error ? (
              <div className="lx-note">
                {old || b.error}
                <button
                  className="soft"
                  onClick={() => {
                    if (old) a.retry();
                    if (b.error) b.retry();
                  }}
                >
                  <RotateCcw />
                  重试
                </button>
              </div>
            ) : !b.code || (compare && !a.code) ? (
              <div role="status" className="lx-note">
                <LoaderCircle className="spin" />
                正在读取版本…
              </div>
            ) : mode === "view" ? (
              <Preview key={right.id} code={b.code} title={"预览 v" + right.seq} />
            ) : mode === "diff" ? (
              <DiffView key={left.id + right.id} before={a.code!} after={b.code} />
            ) : (
              <Split
                key={left.id + right.id}
                before={a.code!}
                after={b.code}
                recipes={[...recipes, ...commonCases(left, right, [a.code!, b.code])]}
                labels={["A · v" + left.seq, "B · v" + right.seq]}
              />
            )}
            <div className="lx-footer">
              {reference ? (
                <button className="soft" onClick={suggest}>
                  <Sparkles />
                  合并 v{reference.seq} 到当前版本
                </button>
              ) : (
                <small>
                  {versions.length === 1 ? "创建第二版后可对照" : "查看历史版本后可选择恢复"}
                </small>
              )}
              <button
                className="primary"
                onClick={() => {
                  close();
                  onPreview(right);
                }}
              >
                {right.id === current.id ? "回到当前版本" : "查看 v" + right.seq + " 并选择恢复"}
                <ArrowUpRight />
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
function Preview({ code, title }: { code: AppCode; title: string }) {
  return (
    <div className="lx-preview">
      <iframe
        title={title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={previewDocument(code)}
      />
    </div>
  );
}

type Progress = { step: number; result?: Check };
function Split({ before, after, recipes, labels }: Pair & { recipes: Recipe[]; labels: string[] }) {
  const summary = useMemo(() => {
    const files = changes(before, after).filter((f) => f.added || f.removed);
    const added = files.reduce((n, f) => n + f.added, 0);
    const removed = files.reduce((n, f) => n + f.removed, 0);
    return files.length
      ? "A → B · " + files.length + " 个文件" + " · +" + added + " / −" + removed + " 行"
      : "A、B 源码一致";
  }, [before, after]);
  const [id, setId] = useState(recipes[0]?.id);
  const [previewKey, setPreviewKey] = useState(0);
  const recipe = recipes.find((r) => r.id === id);
  const first = useRef<HTMLDivElement>(null);
  const second = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [busy, setBusy] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  function reset() {
    job.current?.abort();
    first.current?.replaceChildren();
    second.current?.replaceChildren();
    setProgress([]);
    setPreviewKey((n) => n + 1);
    setBusy(false);
  }
  async function replay() {
    if (!recipe || !first.current || !second.current) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    const mounts = [first.current, second.current];
    setBusy(true);
    setProgress([{ step: 0 }, { step: 0 }]);
    await Promise.all(
      [before, after].map(async (code, i) => {
        const update = (item: Progress) => {
          if (!signal.aborted) setProgress((prev) => prev.map((v, j) => (j === i ? item : v)));
        };
        try {
          const result = await replayRecipe(code, recipe, {
            mount: mounts[i],
            signal,
            delay: 340,
            onStep: (step) => update({ step }),
          });
          // Keep the final application state usable once the measured run ends.
          const frame = mounts[i].querySelector("iframe");
          if (!signal.aborted && frame) {
            frame.style.pointerEvents = "auto";
            frame.tabIndex = 0;
            frame.title = labels[i] + " · 回放后预览";
          }
          update({ step: recipe.steps.length, result });
        } catch {
          update({
            step: 0,
            result: {
              source: "browser",
              status: "unknown",
              rule: recipe.name,
              durationMs: 0,
              actual: "回放中断",
            },
          });
        }
      }),
    );
    if (!signal.aborted) setBusy(false);
  }
  return (
    <>
      <div className="lx-replay">
        {!recipe ? (
          <small>可分别操作两边。录制用例后可同步回放。</small>
        ) : (
          <>
            <select
              aria-label="选择回放用例"
              disabled={busy}
              value={id}
              onChange={(e) => {
                reset();
                setId(e.target.value);
              }}
            >
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <button className="borderBtn" onClick={busy ? reset : replay}>
              {busy ? (
                <>
                  <Square />
                  停止
                </>
              ) : (
                <>
                  <Play />
                  同步回放
                </>
              )}
            </button>
            <button className="icon" title="重置双侧预览" aria-label="重置双侧预览" onClick={reset}>
              <RotateCcw />
            </button>
          </>
        )}
        <small className="lx-changeSummary">{summary}</small>
      </div>
      <div className="lx-split">
        {[before, after].map((code, i) => {
          const item = progress[i];
          return (
            <div key={i} className="lx-pane">
              <div className="lx-paneHead">
                <b>{labels[i]}</b>
                {item?.result ? (
                  <div className="lx-inline">
                    <span className="lx-replayLabel">回放</span>
                    <Observation check={item.result} />
                  </div>
                ) : (
                  item &&
                  recipe && (
                    <span role="status">
                      {item.step + 1}/{recipe.steps.length + 1} ·{" "}
                      {recipe.steps[item.step]?.target.label ?? "核对结果"}
                    </span>
                  )
                )}
              </div>
              <div ref={i === 0 ? first : second} className="lx-preview" hidden={!item} />
              {!item && <Preview key={previewKey} title={labels[i]} code={code} />}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function Counterexample({
  code,
  onAsk,
  isHistorical = false,
}: {
  code: AppCode;
  isHistorical?: boolean;
  onAsk: (prompt: string) => void;
}) {
  const [demo, setDemo] = useState(false);
  return (
    <section className="lx-finder">
      <div className="lx-finderHead">
        <h3>
          <Search />
          寻找最小反例
        </h3>
        <select
          aria-label="选择测试实现"
          value={demo ? "demo" : "actual"}
          onChange={(e) => setDemo(e.target.value === "demo")}
        >
          <option value="actual">此版本</option>
          <option value="demo">故障示范 · 仅教学</option>
        </select>
      </div>
      <p>
        {demo
          ? "仅测试内置示范，它故意用最后输入的记录覆盖同名请求。不会修改项目。"
          : "在隔离预览中开启去重，用合成日志核对全部服务的 5xx 失败率。发现偏差后，逐个尝试更少的行。"}
      </p>
      <SearchTrials
        key={demo ? "demo" : JSON.stringify(code)}
        code={demo ? teachingCode : code}
        demo={demo}
        onAsk={isHistorical || demo ? undefined : onAsk}
      />
    </section>
  );
}

function SearchTrials({
  code,
  demo,
  onAsk,
}: {
  code: AppCode;
  demo: boolean;
  onAsk?: (prompt: string) => void;
}) {
  const [trials, setTrials] = useState<Trial[]>([]);
  const [result, setResult] = useState<SearchResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  function stop() {
    job.current?.abort();
    setBusy(false);
    setError("已停止，搜索未完成。");
  }
  async function begin() {
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setTrials([]);
    setError("");
    setResult(undefined);
    setBusy(true);
    try {
      const output = await findCounterexample(
        (recipe) => replayRecipe(code, recipe, { signal, delay: 90 }),
        (trial) => setTrials((prev) => [...prev, trial]),
        signal,
      );
      if (!signal.aborted) setResult(output);
    } catch {
      if (!signal.aborted) setError("回放中断，结果未确认。");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const witness = result?.witness;
  const seed = trials.find((t) => t.check.status === "fail");
  const unknown = trials.filter((t) => t.check.status === "unknown").length;
  const total = seed ? trials.indexOf(seed) + (1 << seed.rows.length) : probes.length;
  return (
    <>
      <div className="lx-finderActions">
        <button className="borderBtn" onClick={busy ? stop : begin}>
          {busy ? (
            <>
              <Square />
              停止搜索
            </>
          ) : (
            <>
              <Play />
              {trials.length ? "重新搜索" : demo ? "运行故障示范" : "开始搜索"}
            </>
          )}
        </button>
        <small role="status">
          {busy ? (
            <>
              {seed ? "缩减样本" : "变换输入"} · 已回放 {trials.length} 组
            </>
          ) : (
            error ||
            (result
              ? "已回放 " + trials.length + " 组" + (unknown ? " · " + unknown + " 组未确认" : "")
              : probes.length + " 组输入 · 仅本地回放")
          )}
        </small>
      </div>
      {busy && <progress aria-label="搜索进度" value={trials.length} max={total} />}
      {result && !witness && (
        <p>
          {unknown
            ? unknown === trials.length
              ? "未能取得有效失败率，请在回放记录中查看原因。"
              : "部分结果未确认。已完成的观测中未发现偏差。"
            : "这 " + probes.length + " 组输入均符合预期，其他输入尚未验证。"}
        </p>
      )}
      {witness && seed && (
        <div className="lx-witness">
          <strong>
            {demo ? "教学示范 · " : ""}
            {witness.name} · {result.minimal ? "最小反例" : "已找到反例，最小性未确认"}
          </strong>
          <p>
            {seed.rows.length} 行 → {witness.rows.length} 行
            {result.minimal ? " · 已验证原输入中所有更短的有序子集" : ""}
          </p>
          <Observation check={witness.check} />
          {witness.rows.length ? (
            <div className="lx-table">
              <table>
                <thead>
                  <tr>
                    <th>时间 UTC</th>
                    <th>服务</th>
                    <th>请求</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {witness.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.at.slice(11, 19)}</td>
                      <td>{r.service}</td>
                      <td>{r.requestId}</td>
                      <td>{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <code>[]</code>
          )}
          {demo && <p>较新的成功记录排在前面，示范代码却保留了最后输入的旧记录。</p>}
          <ReplayWitness code={code} witness={witness} />
          {onAsk && (
            <button
              className="soft"
              onClick={() =>
                onAsk(
                  "请修复请求去重的失败率偏差。使用以下合成日志，选择全部服务并开启去重，预期 " +
                    witness.check.expected +
                    "，实测 " +
                    witness.check.actual +
                    "。请保留其他功能。\n" +
                    JSON.stringify(witness.rows),
                )
              }
            >
              <Sparkles />
              填入修复需求
            </button>
          )}
        </div>
      )}
      {trials.length > 0 && (
        <details className="lx-trace">
          <summary>回放记录与原始输入 · {trials.length}</summary>
          {trials.map((trial, i) => (
            <details key={i}>
              <summary>
                {i + 1}. {trial.phase} · {trial.name} · {trial.rows.length} 行 ·{" "}
                {statusText[trial.check.status]}
              </summary>
              <Observation check={trial.check} />
              <pre>{JSON.stringify(trial.rows, null, 2)}</pre>
            </details>
          ))}
        </details>
      )}
    </>
  );
}

function ReplayWitness({ code, witness }: { code: AppCode; witness: Trial }) {
  const mount = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<Progress>();
  const recipe = rateCase(witness.rows);
  useEffect(() => () => job.current?.abort(), []);
  async function run() {
    if (!mount.current) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    setProgress({ step: 0 });
    try {
      const result = await replayRecipe(code, recipe, {
        signal,
        mount: mount.current,
        delay: 380,
        onStep: (step) => {
          if (!signal.aborted) setProgress({ step });
        },
      });
      if (!signal.aborted) setProgress({ step: recipe.steps.length, result });
    } catch {
      if (!signal.aborted)
        setProgress({
          step: 0,
          result: {
            source: "browser",
            rule: recipe.name,
            status: "unknown",
            actual: "回放中断",
            durationMs: 0,
          },
        });
    }
  }
  function close() {
    job.current?.abort();
    mount.current?.replaceChildren();
    setProgress(undefined);
  }
  return (
    <div className="lx-reproduce">
      <div className="lx-inline">
        <button className="soft" onClick={progress && !progress.result ? close : run}>
          {progress && !progress.result ? (
            <>
              <Square />
              停止
            </>
          ) : (
            <>
              <Play />
              回放此反例
            </>
          )}
        </button>
        {progress?.result && (
          <button className="soft" onClick={close}>
            收起
          </button>
        )}
      </div>
      {progress && (
        <div role="status">
          {progress.result ? (
            <Observation check={progress.result} />
          ) : (
            recipe.steps[progress.step]?.target.label || "正在核对结果"
          )}
        </div>
      )}
      <div
        ref={mount}
        className="lx-reproduceFrame"
        hidden={!progress || progress.result?.status === "unknown"}
      />
    </div>
  );
}
