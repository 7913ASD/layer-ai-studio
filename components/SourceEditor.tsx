"use client";

import { useEffect, useRef, useState } from "react";
import { CodeXml, FilePlus2, LoaderCircle, Package, Trash2, Undo2, X } from "lucide-react";
import { validateCode, type AppCode } from "@/lib/preview";
import { sourceFiles, withSourceFiles } from "@/lib/project-files";
import { validSourcePath } from "@/lib/file-policy";
import { catalog } from "@/lib/catalog.mjs";
import type { Run } from "@/lib/types";

export type SourceSave = {
  last?: Run;
  phase: string;
  error: string;
  onSave: (code: AppCode, note: string) => void;
};

const defaultNames: Record<string, string> = { "decimal.js": "Decimal", papaparse: "Papa" };

export function DependencyGuide({
  manifest,
  onExample,
}: {
  manifest?: string;
  onExample?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const deps: Record<string, string> = manifest ? JSON.parse(manifest).dependencies : {};
  const used = Object.entries(deps)
    .filter(([name]) => name !== "react" && name !== "react-dom")
    .map(([name, version]) => name + "@" + version);
  const packages = Object.entries(catalog).sort(
    ([a], [b]) => Number(Object.hasOwn(deps, b)) - Number(Object.hasOwn(deps, a)),
  );
  const title = manifest ? "项目依赖" : "可用依赖";
  return (
    <>
      <button
        className="lx-depsOpen"
        type="button"
        aria-label={title}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <Package /> {title} · {manifest ? used.length : packages.length}
      </button>
      {used.length > 0 && (
        <span className="lx-depsUsed" title={used.join(" · ")}>
          {used.join(" · ")}
        </span>
      )}
      <dialog
        ref={dialog}
        aria-label={title}
        className="lx-depsDialog"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
        onCancel={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="lx-heading">
          <h2>
            <Package /> {title}
          </h2>
          <button
            className="icon"
            type="button"
            aria-label="关闭依赖说明"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <div className="lx-depsBody">
          <p>
            {manifest && (used.length ? "已用的库排在前面。" : "当前版本只用到 React 和 React DOM。")}
            AI 会按需求从以下库中选择。也可以在源码中直接导入列出的模块，导出时自动写入 package.json。
          </p>
          {packages.map(([name, meta]) => {
            const active = Object.hasOwn(deps, name);
            const binding = meta.exports.includes("default")
              ? (defaultNames[name] ?? name)
              : "{ " + meta.exports[0] + " }";
            return (
              <details key={name}>
                <summary>
                  <span>
                    <strong>{name}</strong> <code>{active ? deps[name] : meta.version}</code>
                    {active && <b>已使用</b>}
                    <small>{meta.hint}</small>
                  </span>
                </summary>
                <code>{`import ${binding} from "${name}";`}</code>
                <p>支持的导出项　{meta.exports.join(", ")}</p>
              </details>
            );
          })}
        </div>
        {onExample && (
          <div className="lx-depsExample">
            <span>体验多文件项目与依赖管理</span>
            <button
              className="primary"
              onClick={() => {
                dialog.current?.close();
                onExample();
              }}
            >
              填入 CSV 收支分析示例
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}

// The editor is scoped to one immutable version. The current snapshot still
// powers preview and ZIP while a failed run keeps all unsaved buffers here.
export function SourceEditor({
  code,
  start,
  close,
  save,
}: {
  code: AppCode;
  start: string;
  close: () => void;
  save: SourceSave;
}) {
  const { last, phase, error, onSave } = save;
  const original = sourceFiles(code);
  const [files, setFiles] = useState(original);
  const [path, setPath] = useState(start);
  const [adding, setAdding] = useState(false);
  const [removed, setRemoved] = useState<{ path: string; content: string }[]>([]);
  const [problem, setProblem] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const paths = Object.keys(files);
  const changed = [...new Set([...paths, ...Object.keys(original)])].filter(
    (name) => files[name] !== original[name],
  );
  const busy = !!phase;
  const required = path === "src/App.jsx" || path === "src/styles.css";
  const dialog = useRef<HTMLDialogElement>(null);
  const activeTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [path]);
  const failed =
    submitted !== null &&
    !busy &&
    last &&
    last.id !== submitted &&
    last.mode === "manual" &&
    last.state === "failed"
      ? last
      : null;
  const first = failed?.checks.find((c) => c.status !== "pass");
  const message =
    problem ||
    (submitted !== null && !busy && error) ||
    (failed && [failed.problem, first?.actual].filter(Boolean).join(" "));

  function update(next: Record<string, string>, selected: string) {
    setProblem("");
    setSubmitted(null);
    setFiles(next);
    setPath(selected);
  }
  function addFile(raw: string) {
    const name = raw.trim();
    const next = name.startsWith("src/") ? name : "src/" + name;
    if (!validSourcePath(next)) {
      setProblem(
        "请在 src/ 下新建 .jsx、.js 或 .css 文件。文件名和目录名限英文字母、数字、下划线与短横线，最多 5 层目录、120 个字符。src/main.jsx 已保留。",
      );
      return;
    }
    if (paths.some((other) => other.toLowerCase() === next.toLowerCase())) {
      setProblem("文件名重复，请换一个路径。");
      return;
    }
    if (paths.length >= 24) {
      setProblem("项目最多容纳 24 个源文件。");
      return;
    }
    const match = removed.find((r) => r.path.toLowerCase() === next.toLowerCase());
    if (match) setRemoved(removed.filter((r) => r !== match));
    update({ ...files, [next]: match?.content ?? "" }, next);
    setAdding(false);
  }
  function removeFile() {
    if (required || busy) return;
    const next = { ...files };
    delete next[path];
    setRemoved([...removed, { path, content: files[path] }]);
    update(next, paths[paths.indexOf(path) + 1] ?? "src/App.jsx");
  }
  function undoRemove() {
    const previous = removed.at(-1);
    if (!previous || busy || paths.length >= 24) return;
    setRemoved(removed.slice(0, -1));
    update({ ...files, [previous.path]: previous.content }, previous.path);
  }
  function submit() {
    if (busy || adding || !changed.length) return;
    try {
      const candidate = withSourceFiles(code, files);
      const issue = validateCode(candidate).find((check) => check.status !== "pass");
      if (issue) throw Error(issue.actual || "编译失败，请检查修改的源码。");
      setProblem("");
      setSubmitted(last?.id ?? "");
      const summary = changed.map((name) => {
        const verb = !Object.hasOwn(original, name)
          ? "新增 "
          : !Object.hasOwn(files, name)
            ? "删除 "
            : "";
        return verb + name.slice(4);
      });
      onSave(candidate, ("编辑源码 · " + summary.join("、")).slice(0, 250));
    } catch (err) {
      const text = err instanceof Error ? err.message : "请检查源码。";
      const target = paths.find((file) => text.startsWith(file + " "));
      if (target) setPath(target);
      setProblem(text);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="lx-editDialog"
      aria-label="编辑源码"
      onCancel={(event) => {
        event.preventDefault();
        if (adding) {
          setProblem("");
          setAdding(false);
        } else if (!busy) close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
        if ((event.metaKey || event.ctrlKey) && event.key === "s") {
          event.preventDefault();
          submit();
        }
      }}
    >
      <div className="lx-shell">
        <div className="lx-heading">
          <h2>
            <CodeXml />
            编辑源码
          </h2>
          <small>验收通过后保存为新版本，不调用模型</small>
          <DependencyGuide />
        </div>
        <div className="lx-editTabs">
          {paths.map((name) => (
            <button
              key={name}
              ref={name === path ? activeTab : undefined}
              aria-pressed={path === name}
              aria-label={name}
              title={name}
              onClick={() => setPath(name)}
            >
              {name.split("/").at(-1)}
              {changed.includes(name) && <span aria-label="已修改" />}
            </button>
          ))}
        </div>
        {adding ? (
          <form
            className="lx-editTools"
            onSubmit={(event) => {
              event.preventDefault();
              addFile(String(new FormData(event.currentTarget).get("path") ?? ""));
            }}
          >
            <input
              aria-label="新文件路径"
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              name="path"
              placeholder="src/components/Chart.jsx"
            />
            <button type="submit">创建文件</button>
            <button
              type="button"
              aria-label="取消新建"
              onClick={() => {
                setProblem("");
                setAdding(false);
              }}
            >
              <X />
            </button>
          </form>
        ) : (
          <div className="lx-editTools">
            <select
              aria-label="选择编辑文件"
              value={path}
              title={path}
              onChange={(event) => setPath(event.target.value)}
            >
              {paths.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <button
              aria-label="新建文件"
              disabled={busy}
              onClick={() => {
                setProblem("");
                setAdding(true);
              }}
            >
              <FilePlus2 /> 新建文件
            </button>
            <button
              aria-label="删除文件"
              title={required ? "保留项目入口和样式表" : "删除 " + path}
              disabled={busy || required}
              onClick={removeFile}
            >
              <Trash2 />
              <span>删除文件</span>
            </button>
            {!!removed.length && (
              <button
                aria-label="撤销删除"
                title={"恢复 " + removed.at(-1)?.path}
                disabled={busy || paths.length >= 24}
                onClick={undoRemove}
              >
                <Undo2 />
                <span>撤销删除</span>
              </button>
            )}
          </div>
        )}
        <textarea
          key={path}
          className="lx-editor"
          aria-label={"编辑 " + path}
          value={files[path]}
          readOnly={busy || adding}
          placeholder={"请编写 " + path + " 的源码，并在引用它的文件中更新 import。"}
          onChange={(event) => update({ ...files, [path]: event.target.value }, path)}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
        />
        {message && (
          <div role="alert" className="lx-editError">
            {message}
          </div>
        )}
        <div className="lx-editActions">
          <small role="status">
            {phase ||
              (changed.length ? `已修改 ${changed.length} 个文件` : `${paths.length} / 24 个源文件`)}
          </small>
          <button className="soft" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy || adding || !changed.length} onClick={submit}>
            {busy && <LoaderCircle className="spin" />} 保存并验收
          </button>
        </div>
      </div>
    </dialog>
  );
}
