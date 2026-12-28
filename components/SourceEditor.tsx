"use client";

import { useEffect, useRef, useState } from "react";
import { CodeXml, LoaderCircle } from "lucide-react";
import { validateCode, type AppCode } from "@/lib/preview";
import { sourceFiles, withSourceFiles } from "@/lib/project-files";
import type { Run } from "@/lib/types";

export type SourceSave = {
  last?: Run;
  phase: string;
  error: string;
  onSave: (code: AppCode, note: string) => void;
};

// The editor is scoped to one immutable version. A failed run keeps the
// unsaved buffers here, separate from the snapshot used for preview and ZIP.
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
  const [problem, setProblem] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const changed = Object.keys(original).filter((name) => files[name] !== original[name]);
  const busy = !!phase;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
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
  function submit() {
    if (busy || !changed.length) return;
    const empty = changed.find((file) => !files[file].trim());
    const long = changed.find((file) => files[file].length > 36000);
    if (empty || long) {
      setPath(empty || long!);
      setProblem(empty ? "请保留文件内容。" : "单个源文件最多 36,000 个字符。");
      return;
    }
    const candidate = withSourceFiles(code, files);
    if (JSON.stringify(candidate).length > 48000) {
      setProblem("源码总量超过限制，请缩短后再保存。");
      return;
    }
    const issue = validateCode(candidate).find((check) => check.status !== "pass");
    if (issue) {
      const target = Object.keys(original).find((file) => issue.actual?.startsWith(file));
      if (target) setPath(target);
      setProblem(issue.actual || "编译失败，请检查修改的源码。");
      return;
    }
    setProblem("");
    setSubmitted(last?.id ?? "");
    onSave(candidate, "编辑源码 · " + changed.map((name) => name.split("/").at(-1)).join("、"));
  }
  return (
    <dialog
      ref={dialog}
      className="lx-editDialog"
      aria-label="编辑源码"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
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
        </div>
        <div className="lx-editTabs">
          {Object.keys(files).map((name) => (
            <button
              key={name}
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
        <textarea
          key={path}
          className="lx-editor"
          aria-label={"编辑 " + path}
          value={files[path]}
          readOnly={busy}
          onChange={(event) => {
            setProblem("");
            setSubmitted(null);
            setFiles({ ...files, [path]: event.target.value });
          }}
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
            {phase || (changed.length ? `已修改 ${changed.length} 个文件` : "未修改")}
          </small>
          <button className="soft" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy || !changed.length} onClick={submit}>
            {busy && <LoaderCircle className="spin" />} 保存并验收
          </button>
        </div>
      </div>
    </dialog>
  );
}
