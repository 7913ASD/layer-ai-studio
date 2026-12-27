"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  GitFork,
  Link2,
  Link2Off,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  X,
} from "lucide-react";
import { Mark } from "./art";
import { gallery } from "@/lib/gallery";
import { previewDocument, type AppCode } from "@/lib/preview";
import type { Project, Version } from "@/lib/types";
import "./sharing.css";

type Snapshot = { title: string; code: AppCode; tag?: string };
type Share = { id: string; version: string; seq: number };
type ShareState = { share: Share | null };
type Open = { onOpen: (projectId: string) => void; ensureSession?: () => Promise<void> };
type Sample = (typeof gallery)[number];

async function request<T>(path: string, body?: object, method = body ? "POST" : "GET") {
  const response = await fetch("/api/shares/" + path, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body && JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error((result as { error?: string } | null)?.error || "操作未完成，请稍后重试。");
  if (!result) throw new TypeError("Incomplete response");
  return { data: result as T, tag: response.headers.get("x-layer-snapshot") || undefined };
}

function message(err: unknown) {
  return err instanceof Error && !(err instanceof TypeError || err instanceof SyntaxError)
    ? err.message
    : "暂时无法连接工作台，请稍后重试。";
}

function Dialog({
  title,
  close,
  wide,
  children,
}: {
  title: string;
  close: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "sampleDialog" : "shareDialog"}
      aria-label={title}
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div className="modalContent">
        <div className="modalTop">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function ShareLink({ token }: { token: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [copy, setCopy] = useState<"ok" | "manual" | "">("");
  const url = location.origin + location.pathname + "#s/" + token;
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then(({ default: qr }) => {
        if (active && canvas.current)
          return qr.toCanvas(canvas.current, url, { width: 288, margin: 4 });
      })
      .catch(() => {
        if (active) setQrFailed(true);
      });
    return () => {
      active = false;
    };
  }, [url]);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("ok");
    } catch {
      input.current?.select();
      setCopy("manual");
    }
  }
  return (
    <div className="shareLink">
      {!qrFailed && (
        <figure>
          <canvas width="288" height="288" ref={canvas} role="img" aria-label="分享链接二维码" />
          <figcaption>扫码体验</figcaption>
        </figure>
      )}
      <div>
        <input
          aria-label="分享链接"
          readOnly
          value={url}
          ref={input}
          onFocus={(e) => e.target.select()}
        />
        <div className="shareButtons">
          <button className="borderBtn" onClick={copyLink}>
            {copy === "ok" ? <Check /> : <Copy />}
            {copy === "ok" ? "已复制" : "复制链接"}
          </button>
          <a className="shareVisit" href={url} target="_blank" rel="noopener noreferrer">
            打开作品 <ExternalLink />
          </a>
        </div>
        <small role="status">
          {copy === "manual"
            ? "请手动复制已选中的链接。"
            : qrFailed
              ? "二维码生成失败，请复制链接。"
              : ""}
        </small>
      </div>
    </div>
  );
}

export function ShareModal({
  project,
  version,
  close,
}: {
  project: Project;
  version: Version;
  close: () => void;
}) {
  const path = "manage/" + project.id;
  const [state, setState] = useState<ShareState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const [retry, setRetry] = useState(0);
  const share = state?.share;
  useEffect(() => {
    let active = true;
    request<ShareState>(path).then(
      (value) => {
        if (active) setState(value.data);
      },
      (err) => {
        if (active) setError(message(err));
      },
    );
    return () => {
      active = false;
    };
  }, [path, retry]);
  async function change(revoke: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await request<ShareState>(
        path,
        revoke ? undefined : { versionId: version.id },
        revoke ? "DELETE" : "POST",
      );
      setState(next.data);
      setRevoked(revoke);
    } catch (err) {
      setState(undefined);
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="分享作品" close={close}>
      <div className="shareSummary">
        <span>{project.title}</span>
        <strong>v{version.seq}</strong>
      </div>
      {error ? (
        <div className="shareButtons">
          <p role="alert" className="shareError">
            {error}
          </p>
          <button
            className="borderBtn"
            onClick={() => {
              setError("");
              setRetry(retry + 1);
            }}
          >
            刷新状态
          </button>
        </div>
      ) : !state ? (
        <p className="guide" role="status">
          正在读取分享状态…
        </p>
      ) : (
        <>
          <p className={"shareState" + (share ? " enabled" : "")} role="status">
            {share ? <Link2 /> : <LockKeyhole />}
            {share
              ? "链接已开启 · 正在分享 v" + share.seq
              : revoked
                ? "分享已撤销，原链接已失效"
                : "仅自己可见"}
          </p>
          <p className="guide">
            持有链接的人可以运行作品、查看源码并创建副本。只分享标题和指定版本的源码，请先移除其中的敏感信息。对话、检查记录和其他版本保持私密。
          </p>
          {share && <ShareLink key={share.id} token={share.id} />}
          <p className="guide">
            {share
              ? share.version === version.id
                ? "后续修改不会自动更新此链接。撤销分享不会删除他人已保存的副本。"
                : `更新后，原链接将从 v${share.seq} 切换到 v${version.seq}。已有副本不受影响。`
              : "后续修改不会自动公开。你可以随时更新版本或撤销链接。"}
          </p>
          <div className="shareButtons">
            {share && (
              <button className="soft shareRevoke" disabled={busy} onClick={() => change(true)}>
                <Link2Off />
                撤销分享
              </button>
            )}
            {share?.version !== version.id && (
              <button className="primary sharePublish" disabled={busy} onClick={() => change(false)}>
                {busy ? <LoaderCircle className="spin" /> : <Link2 />}
                {share ? "更新链接至" : "发布并分享"} v{version.seq}
              </button>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

function Remix({
  source,
  ensureSession,
  onOpen,
}: Open & { source: { shareId: string; snapshot?: string } | { sampleId: string } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  async function clone() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await ensureSession?.();
      if (!button.current) return;
      const project = await request<Project>("remix", source);
      if (button.current) onOpen(project.data.id);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <div className="remix">
      <button
        className="primary"
        disabled={busy}
        ref={button}
        onClick={clone}
        title="复制到我的项目，不调用模型"
      >
        {busy ? <LoaderCircle className="spin" /> : <GitFork />}
        {busy ? "正在复制…" : "Remix 到我的项目"}
      </button>
      {error && (
        <p className="shareError" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Frame({ title, code }: Snapshot) {
  return (
    <iframe
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={previewDocument(code)}
    />
  );
}

export function Gallery({ onOpen, ensureSession }: Open) {
  const [sample, setSample] = useState<Sample | null>(null);
  return (
    <section id="works" className="showcase" aria-label="精选作品">
      <div className="examplesTop">
        <h2>精选作品</h2>
        <span>内置示例 · 可直接体验</span>
      </div>
      <div className="showcaseItems">
        {gallery.map((item) => (
          <button
            className="showcaseCard"
            key={item.id}
            aria-label={"体验内置示例 " + item.title}
            onClick={() => setSample(item)}
          >
            <span
              className={"showcaseArt " + item.id}
              style={{
                backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(item.cover)}")`,
              }}
            />
            <span className="showcaseInfo">
              <strong>{item.title}</strong>
              <small>{item.description}</small>
            </span>
            <ArrowUpRight />
          </button>
        ))}
      </div>
      {sample && (
        <Dialog wide title={sample.title + " · 内置示例"} close={() => setSample(null)}>
          <Frame {...sample} />
          <div className="sampleFoot">
            <small>
              {sample.id === "inspector"
                ? "Remix 后打开「检查」寻找最小反例，无需调用模型。"
                : "复制到自己的空间继续修改，不消耗模型额度。"}
            </small>
            <Remix source={{ sampleId: sample.id }} onOpen={onOpen} ensureSession={ensureSession} />
          </div>
        </Dialog>
      )}
    </section>
  );
}

function SharedPage({ id, onOpen, home }: Open & { id: string; home: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request<Snapshot>(encodeURIComponent(id)).then(
      (value) => {
        if (active) setSnapshot({ ...value.data, tag: value.tag });
      },
      (err) => {
        if (active) setError(message(err));
      },
    );
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <div className="sharedPage">
      <header>
        <button className="brand" onClick={home} aria-label="Layer 首页">
          <Mark />
          Layer
        </button>
        {snapshot && (
          <>
            <h1>{snapshot.title}</h1>
            <Remix source={{ shareId: id, snapshot: snapshot.tag }} onOpen={onOpen} />
          </>
        )}
      </header>
      {snapshot ? (
        <>
          <p className="shareNotice">
            <ShieldCheck />
            用户分享的作品 · 隔离运行中，请勿输入敏感信息
          </p>
          <Frame {...snapshot} />
        </>
      ) : (
        <main className="shareEmpty">
          {error ? (
            <>
              <Link2Off />
              <h2>无法打开作品</h2>
              <p>{error}</p>
              <button className="primary" onClick={home}>
                返回首页
              </button>
            </>
          ) : (
            <p role="status">正在打开作品…</p>
          )}
        </main>
      )}
    </div>
  );
}

export function PublicApp(props: Open & { id: string; home: () => void }) {
  return <SharedPage key={props.id} {...props} />;
}
