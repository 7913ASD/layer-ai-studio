import assert from "node:assert/strict";
import test from "node:test";
import { counter, snapshot } from "./fixtures/react-project.mjs";
import {
  fileCounter,
  fileSnapshot,
  appPath,
  viewPath,
  logicPath,
  cssPath,
} from "./fixtures/files-project.mjs";
import { catalogPrompt } from "../lib/catalog.mjs";
import { generate, ProviderError } from "../lib/provider.ts";

const input = { key: "mock-secret", prompt: "做一个计数器", scenario: "generic" };
const page = fileCounter();
const code = fileSnapshot(page);

function completion(content = JSON.stringify(page), reason = "stop") {
  return Response.json({
    choices: [{ finish_reason: reason, message: { content } }],
    usage: { prompt_tokens: 145, completion_tokens: 213 },
  });
}

function checkError(code) {
  return (error) => {
    assert.ok(error instanceof ProviderError);
    assert.equal(error.code, code);
    assert.match(error.message, /[\u4e00-\u9fff]/);
    assert.doesNotMatch(error.stack, /mock-secret|raw-response/);
    assert.equal(error.cause, undefined);
    return true;
  };
}

test("一次 POST 生成 React 工程源码，通用场景不携带示例，密钥只进入请求头", async (t) => {
  const signal = new AbortController().signal;
  const timeout = t.mock.method(AbortSignal, "timeout", () => signal);
  const fetch = t.mock.method(globalThis, "fetch", async () => completion());
  assert.deepEqual(await generate(input), {
    ...code,
    title: page.title,
    summary: page.summary,
    usage: { input: 145, output: 213 },
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(timeout.mock.calls[0].arguments, [50_000]);
  const [endpoint, options] = fetch.mock.calls[0].arguments;
  assert.equal(endpoint, "https://api.deepseek.com/chat/completions");
  assert.equal(options.method, "POST");
  assert.equal(options.redirect, "error");
  assert.equal(options.signal, signal);
  assert.equal(options.headers.Authorization, "Bearer mock-secret");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.doesNotMatch(options.body, /mock-secret|checkout|示例 A|data-testid="logs"/);
  const { messages, ...config } = JSON.parse(options.body);
  assert.deepEqual(config, {
    model: "deepseek-flash",
    thinking: { type: "disabled" },
    response_format: { type: "json_object" },
    max_tokens: 5500,
  });
  assert.deepEqual(
    messages.map(({ role }) => role),
    ["system", "user"],
  );
  assert.deepEqual(JSON.parse(messages[1].content), { prompt: input.prompt });
  for (const name of [appPath, cssPath, "base.files", "remove", catalogPrompt()])
    assert.ok(messages[0].content.includes(name));
});

test("请求分析仅提供 A 的原始日志，追改仅携带上一版代码与反馈", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => completion());
  await generate({ ...input, prompt: "日志分析", scenario: "requests-v1" });
  const feedback = "请修复筛选";
  const prompt = "加去重";
  await generate({
    ...input,
    prompt,
    scenario: "requests-v2",
    model: "model-override",
    base: { ...code, title: "private" },
    feedback,
  });
  const [v1, v2] = fetch.mock.calls.map((call) => JSON.parse(call.arguments[1].body));
  for (const body of [v1, v2]) {
    const system = body.messages[0].content;
    for (const id of ["logs", "apply", "service", "total", "rate", "rows"]) {
      assert.ok(system.includes(`data-testid="${id}"`));
    }
    assert.match(system, /data-request-id/);
    assert.match(system, /data-status/);
    assert.match(system, /"service":"checkout","requestId":"A","status":503/);
    assert.match(system, /"service":"catalog","requestId":"C","status":200/);
    assert.doesNotMatch(system, /示例 B|"requestId":"[DE]"|\d+\.\d%|failedIds/);
  }
  assert.doesNotMatch(v1.messages[0].content, /data-testid="dedup"/);
  assert.match(v2.messages[0].content, /data-testid="dedup"/);
  assert.equal(v2.model, "model-override");
  assert.deepEqual(JSON.parse(v2.messages[1].content), {
    prompt,
    base: { files: code.files },
    feedback,
  });
});

test("旧版仅作迁移输入，合并引用仅携带四份源码，不携带元数据", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => completion());
  const legacy = { html: "<main>旧版</main>", css: "body{}", js: "void 0" };
  const fixed = snapshot();
  const result = await generate({
    ...input,
    base: { ...legacy, title: "private" },
    reference: { ...fixed, react: { ...fixed.react, metadata: "private" }, prompt: "private" },
  });
  const messages = JSON.parse(fetch.mock.calls[0].arguments[1].body).messages;
  assert.deepEqual(JSON.parse(messages[1].content), {
    prompt: input.prompt,
    base: legacy,
    reference: {
      files: {
        [appPath]: fixed.react.app,
        "src/components/View.jsx": fixed.react.view,
        "src/logic.js": fixed.react.logic,
        [cssPath]: fixed.css,
      },
    },
  });
  assert.match(messages[0].content, /迁移/);
  assert.equal(result.html, "");
  assert.equal(result.js, "");
  assert.deepEqual(result.files, code.files);
});

test("缺少密钥时不调用服务，HTTP 失败时不重试或转发原文", async (t) => {
  let status;
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("raw-response", { status }),
  );
  await assert.rejects(generate({ ...input, key: "  " }), checkError("auth"));
  assert.equal(fetch.mock.callCount(), 0);
  for (const [httpStatus, code] of [
    [401, "auth"],
    [403, "auth"],
    [402, "balance"],
    [429, "rate_limit"],
    [408, "timeout"],
    [504, "timeout"],
    [503, "upstream"],
  ]) {
    status = httpStatus;
    const before = fetch.mock.callCount();
    await assert.rejects(generate(input), checkError(code));
    assert.equal(fetch.mock.callCount(), before + 1);
  }
});

test("拦截不完整、超长与无效响应，区分被截断的结果", async (t) => {
  let response;
  t.mock.method(globalThis, "fetch", async () => response);
  response = completion("raw-response", "length");
  await assert.rejects(generate(input), checkError("truncated"));
  for (response of [
    new Response("raw-response"),
    Response.json({ choices: [] }),
    completion("raw-response"),
    completion(null),
    completion("null"),
    completion(
      JSON.stringify({
        title: "旧版",
        summary: "旧版",
        html: "<p>旧版</p>",
        js: "void 0",
        css: "p{}",
      }),
    ),
    completion(JSON.stringify({ ...page, html: "<p>混合内容</p>" })),
    completion(JSON.stringify(counter())),
    completion(JSON.stringify({ ...page, files: null })),
    completion(JSON.stringify({ ...page, files: [] })),
    completion(JSON.stringify({ ...page, files: { ...page.files, [appPath]: " " } })),
    completion(JSON.stringify({ ...page, files: { ...page.files, [logicPath]: false } })),
    completion(JSON.stringify({ ...page, files: { ...page.files, [cssPath]: undefined } })),
    completion(JSON.stringify({ ...page, files: { ...page.files, [viewPath]: "x".repeat(36_001) } })),
    completion(JSON.stringify({ ...page, summary: "x".repeat(500) })),
  ]) {
    await assert.rejects(generate(input), checkError("invalid_output"));
  }
});

test("网络与超时错误隐藏底层异常", async (t) => {
  let failure;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw failure;
  });
  failure = new TypeError("mock-secret");
  await assert.rejects(generate(input), checkError("upstream"));
  failure = new DOMException("raw-response", "TimeoutError");
  await assert.rejects(generate(input), checkError("timeout"));
  assert.equal(fetch.mock.callCount(), 2);
});

test("按路径新增、改写与显式删除，未改内容逐字保留，不修改基准或参考", async (t) => {
  const base = fileSnapshot();
  base.files[cssPath] += "\n";
  const original = structuredClone(base);
  const target = "src/panels/Amount.jsx";
  const changes = {
    [appPath]: base.files[appPath].replace(viewPath.slice(4), target.slice(4)),
    [target]: base.files[viewPath],
  };
  let delta = { ...page, files: changes, remove: [viewPath] };
  const fetch = t.mock.method(globalThis, "fetch", async () => completion(JSON.stringify(delta)));
  const result = await generate({ ...input, base, reference: fileSnapshot(fileCounter(5)) });
  const expected = { ...original.files, ...changes };
  delete expected[viewPath];
  assert.deepEqual(result.files, expected);
  assert.deepEqual(base, original);
  assert.equal(result.remove, undefined);
  assert.deepEqual(
    JSON.parse(JSON.parse(fetch.mock.calls[0].arguments[1].body).messages[1].content).reference,
    { files: fileCounter(5).files },
  );

  delta = { title: "修改样式", summary: "只改颜色", files: { [cssPath]: "body{color:red}\n" } };
  const revised = await generate({ ...input, base: result });
  assert.deepEqual(revised.files, { ...expected, ...delta.files });
  assert.deepEqual(result.files, expected);
});

test("旧 React 快照也可单文件增量修改，迁移后只保留文件映射", async (t) => {
  const fixed = snapshot();
  const files = { "src/logic.js": "export function increment(n) { return n + 2; }" };
  t.mock.method(globalThis, "fetch", async () => completion(JSON.stringify({ ...page, files })));
  const next = await generate({ ...input, base: fixed });
  assert.equal(next.react, undefined);
  assert.deepEqual(next.files, {
    [appPath]: fixed.react.app,
    "src/components/View.jsx": fixed.react.view,
    [cssPath]: fixed.css,
    ...files,
  });
});

test("增量边界按合并后的快照检查，拒绝冲突、错误删除、路径逃逸、重名和超限", async (t) => {
  let patch;
  const base = fileSnapshot();
  const original = structuredClone(base);
  const update = { [cssPath]: "main{}" };
  t.mock.method(globalThis, "fetch", async () => completion(JSON.stringify({ ...page, ...patch })));
  for (patch of [
    { files: {} },
    { files: update, remove: null },
    { files: update, remove: viewPath },
    { files: update, remove: [viewPath, viewPath] },
    { files: update, remove: ["src/missing.js"] },
    { files: update, remove: [cssPath] },
    { files: {}, remove: [appPath] },
    { files: {}, remove: [cssPath] },
    { files: { [cssPath]: "" } },
    { files: { [viewPath]: 10 } },
    { files: { [logicPath]: "code\0" } },
    { files: { "src/APP.jsx": "conflict" } },
    { files: { "../src/App.jsx": "bad" } },
    { files: { "src/main.jsx": "bad" } },
    { files: { "src/node_modules/helper.js": "bad" } },
    { files: { "package.json": "bad" } },
    { files: { ["__proto__"]: "bad" } },
    {
      files: Object.fromEntries(
        Array.from({ length: 21 }, (_, i) => ["src/x" + i + ".js", "export default 1"]),
      ),
    },
    { files: { "src/a.js": "x".repeat(24_000), "src/b.js": "x".repeat(23_500) } },
  ]) {
    await assert.rejects(generate({ ...input, base }), checkError("invalid_output"));
    assert.deepEqual(base, original);
  }
});
