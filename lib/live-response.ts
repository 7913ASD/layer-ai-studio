import type { Trace } from "./types";
export type Emit = (event: Trace) => void;

// Preserve the JSON API for non-interactive clients. A live request emits a bounded
// sequence of metadata-only trace records followed by exactly one final result.
export function liveResponse(
  run: (emit: Emit) => Promise<Response>,
  asError: (err: unknown) => Response,
): Response {
  const encoder = new TextEncoder();
  let closed = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      function write(value: unknown) {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
        } catch {
          closed = true;
        }
      }
      try {
        const res = await run((event) => write({ event })).catch(asError);
        write({ status: res.status, result: await res.json() });
      } catch (err) {
        const res = asError(err);
        write({ status: res.status, result: await res.json() });
      } finally {
        if (!closed) controller.close();
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson;charset=utf-8",
      "cache-control": "private, no-store, no-transform",
      "x-content-type-options": "nosniff",
    },
  });
}
export async function consumeStream<T>(res: Response, onTrace: Emit): Promise<T> {
  if (!res.headers.get("content-type")?.includes("application/x-ndjson")) {
    const obj = await res.json().catch(() => null);
    if (!res.ok) throw Error((obj as { error?: string } | null)?.error || "服务暂时无法处理本次请求。");
    if (!obj) throw new TypeError("Incomplete response");
    return obj as T;
  }
  if (!res.body) throw new TypeError("Missing response");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const parts = pending.split("\n");
      pending = parts.pop() ?? "";
      for (const line of parts) {
        if (!line) continue;
        const packet = JSON.parse(line);
        if (packet.event) onTrace(packet.event);
        else if (packet.status >= 400) throw Error(packet.result?.error || "本轮生成未完成");
        else if (packet.result) return packet.result;
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
  throw new TypeError("Incomplete response");
}
