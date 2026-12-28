import { analyzeProject, previewScript, type ReactSource } from "./react-project.ts";
import { sandboxSupport, type PreviewStorage } from "./preview-support.ts";
import { legacySources } from "./file-policy.ts";

export type AppCode = {
  html: string;
  css: string;
  js: string;
  react?: ReactSource;
  files?: Record<string, string>;
  /** Original source for an owner-only historical check report. */
  checkedFiles?: Record<string, string>;
};
function planFor(code: AppCode) {
  if (code.files) return analyzeProject(code.files);
  if (code.react) return analyzeProject(legacySources(code.react, code.css));
}
export type Check = {
  rule: string;
  status: "pass" | "fail" | "unknown";
  expected?: string;
  actual?: string;
  source: "server" | "browser" | "fixture";
  durationMs: number;
};
type Scenario = "generic" | "requests-v1" | "requests-v2";

const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 140);

// A fast diagnostic for common generation mistakes. The actual boundary is
// an opaque-origin sandbox plus a restrictive CSP, never this pattern check.
function structureIssue(code: AppCode): string {
  if (!code || [code.html, code.css, code.js].some((v) => typeof v !== "string"))
    return "html、css 和 js 必须都是字符串";
  let { css, html, js } = code;
  const project = code.files !== undefined || code.react !== undefined;
  if (project) {
    if (
      html ||
      js ||
      (code.files !== undefined && (!code.files || code.react !== undefined || css))
    )
      return "请只提交一份 React 源码，不能混入旧版字段";
    if (code.react !== undefined && (!code.react || !css.trim()))
      return "旧版 React 项目缺少有效源码";
    try {
      const plan = planFor(code);
      if (!plan) return "缺少 React 项目";
      const files: Record<string, string> = code.files ?? legacySources(code.react!, code.css);
      css = plan.css;
      js = plan.order
        .filter((p) => !p.endsWith(".css"))
        .map((p) => files[p])
        .join("\n");
      html = js;
    } catch (error) {
      return error instanceof Error ? error.message : "React 源码无法编译";
    }
    if (
      /\b(?:dangerouslySetInnerHTML|innerHTML|outerHTML|eval|Function|require|sessionStorage)\b/.test(
        js,
      )
    )
      return "请使用 React 渲染，不支持注入 HTML、动态执行或访问 sessionStorage";
    if (/url\(\s*["']?(?!data:image\/|#)[^"'\s)]/i.test(css)) return "样式只能使用内联图片";
  }
  if (!html.trim() && !js.trim()) return "缺少页面内容";
  if (/<\/?script\b/i.test(html) || /<\/script\b/i.test(js) || /<\/style\b/i.test(css))
    return "脚本和样式请放在独立字段中，不能包含提前闭合的标签";
  if (/<(?:base|meta|link|iframe|frame|object|embed|portal|fencedframe)\b/i.test(html))
    return "请移除页面元信息、外链和嵌套文档";
  for (const [tag] of html.matchAll(/<[a-z][^<>]*>/gi)) {
    if (/\s(?:srcset|srcdoc|ping)\s*=/i.test(tag)) return "请移除额外资源或嵌套文档";
    const targets =
      /\s(?:src|(?:xlink:)?href|action|formaction|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const [, double, single, bare] of tag.matchAll(targets)) {
      const url = (double ?? single ?? bare).trim();
      if (url && !/^(?:#|data:image\/)/i.test(url)) return "页面只能使用内联资源和页内锚点";
    }
  }
  if (
    /@import\b|url\(\s*(?:["']\s*)?(?:https?:|\/|\.\.?(?:\/|\\)|javascript:|data:text|blob:|file:)/i.test(
      css + "\n" + html,
    ) ||
    /\b(?:src|href|action|formaction|poster)\s*=\s*["']\s*(?:https?:|\/|javascript:|data:text|blob:|file:)/i.test(
      js,
    )
  )
    return "页面只能使用内联资源";
  if (
    (!project && /\bimport\s+(?:["'{*]|\w+\s+from\b)/.test(js)) ||
    /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval|import)\s*\(/.test(js) ||
    /\bwindow\s*\.\s*(?:open\s*\(|parent\b|top\b)|\b(?:parent|top|opener)\s*\.\s*(?:postMessage|location|document)\b|\blocation\s*(?:\.\s*(?:href\s*=|replace\s*\(|assign\s*\()|=(?!=))/.test(
      js,
    )
  )
    return "请移除网络请求、动态执行、跳转或跨窗口访问";
  return "";
}

const todoIds = ["todo-input", "todo-add", "todo-row", "todo-toggle", "todo-delete"];
function hasTaskControls(code: AppCode) {
  const files = Object.values(code.files ?? {});
  return todoIds.every((label) => files.some((source) => source.includes(label)));
}

// Do not silently pass a render-only check when a first generation promised
// the full control set. Follow-up edits and older snapshots can change UI.
function missingContract(code: AppCode, request: string) {
  if (!request || !code.files) return "";
  if (
    /待办|todo\b|to-do\b|任务清单/i.test(request) &&
    /新增|添加/.test(request) &&
    /删除/.test(request) &&
    /完成/.test(request)
  ) {
    if (!hasTaskControls(code)) return "待办验收缺少控件，请提供 data-testid " + todoIds.join("、");
    if (
      /刷新|重开|持久化/.test(request) &&
      !/不要保存|不保存|不要持久化/.test(request) &&
      !Object.values(code.files).some((s) => /localStorage\s*\.\s*setItem/.test(s))
    )
      return "请从 localStorage 读取任务和完成状态，并在变动后用 localStorage.setItem 保存。";
  }
  if (
    /2048/.test(request) &&
    /游戏|方向键|合并/.test(request) &&
    !analyzeProject(code.files).gridProbe
  )
    return "移动验收需要 src/logic/mergeGrid.js 具名导出纯函数 move(board, dir)，在界面里调用它。";
  return "";
}

export function validateCode(code: AppCode, firstRequest = ""): Check[] {
  const start = Date.now();
  const issue = structureIssue(code) || missingContract(code, firstRequest);
  return [
    {
      rule: "页面结构与资源",
      source: "server",
      status: issue ? "fail" : "pass",
      expected:
        code?.files || code?.react
          ? "React 组件与业务模块可独立编译"
          : "独立运行的 HTML、CSS 和 JS",
      actual: issue || "结构检查通过",
      durationMs: Date.now() - start,
    },
  ];
}

const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";

function documentFor(code: AppCode, probe = "", storage?: PreviewStorage): string {
  const project = planFor(code);
  const html = project ? '<div id="root"></div>' : code.html;
  const js = project
    ? sandboxSupport(/\blocalStorage\b/.test(project.script), storage) +
      previewScript(project, !!probe)
    : code.js;
  const css = project?.css ?? code.css;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1">
${probe}<style>${css}</style></head>
<body>${html}<script>
${js}
</script></body></html>`;
}

/** Use only as srcDoc of an iframe sandboxed with allow-scripts alone. */
export function previewDocument(code: AppCode, storage?: PreviewStorage): string {
  return documentFor(
    structureIssue(code) ? { html: "页面未通过结构检查", css: "", js: "" } : code,
    "",
    storage,
  );
}

// Synthetic inputs and independent expected observations from acceptance.json.
// Do not derive these expectations with the candidate's aggregation logic.
const fixtures = {
  a: [
    { at: "2026-01-12T10:00:01Z", service: "checkout", requestId: "A", status: 503, ms: 820 },
    { at: "2026-01-12T10:00:02Z", service: "checkout", requestId: "A", status: 200, ms: 115 },
    { at: "2026-01-12T10:00:03Z", service: "checkout", requestId: "B", status: 500, ms: 430 },
    { at: "2026-01-12T10:00:04Z", service: "catalog", requestId: "C", status: 200, ms: 64 },
  ],
  b: [
    { at: "2026-01-12T10:11:05Z", service: "catalog", requestId: "F", status: 200, ms: 37 },
    { at: "2026-01-12T10:11:04Z", service: "checkout", requestId: "E", status: 200, ms: 210 },
    { at: "2026-01-12T10:11:03Z", service: "checkout", requestId: "D", status: 201, ms: 125 },
    { at: "2026-01-12T10:11:02Z", service: "checkout", requestId: "E", status: 504, ms: 990 },
    { at: "2026-01-12T10:11:01Z", service: "checkout", requestId: "D", status: 503, ms: 757 },
  ],
  c: [
    { at: "2026-01-12T10:22:01Z", service: "checkout", requestId: "G", status: 200, ms: 85 },
    { at: "2026-01-12T10:22:02Z", service: "catalog", requestId: "G", status: 201, ms: 61 },
    { at: "2026-01-12T10:22:01Z", service: "checkout", requestId: "G", status: 503, ms: 640 },
  ],
  empty: [],
};

type Step = {
  paste?: keyof typeof fixtures;
  service: "*" | "checkout";
  dedup: boolean;
  initial?: boolean;
};

export function plan(scenario: Scenario) {
  const steps: { rule: string; action: Step; expected: string }[] = [];
  if (scenario === "generic") return steps;
  const add = (rule: string, action: Step, expected: string) => {
    if (!action.dedup || scenario === "requests-v2") steps.push({ rule, action, expected });
  };
  const all: Step = { service: "*", dedup: false };
  const checkout: Step = { service: "checkout", dedup: false };
  const rawA = "4 次 · 50.0% · A/200 A/503 B/500 C/200";
  add("A · 默认示例", { ...all, initial: true }, rawA);
  add("A · 粘贴全部", { ...all, paste: "a" }, rawA);
  add("A · 筛选 checkout", checkout, "3 次 · 66.7% · A/200 A/503 B/500");
  add("A · checkout 去重", { ...checkout, dedup: true }, "2 次 · 50.0% · A/200 B/500");
  add("A · 全部去重", { ...all, dedup: true }, "3 次 · 33.3% · A/200 B/500 C/200");
  if (scenario === "requests-v2") add("A · 关闭去重", all, rawA);
  add("B · 粘贴倒序日志", { ...all, paste: "b" }, "5 次 · 40.0% · D/201 D/503 E/200 E/504 F/200");
  add("B · 全部去重", { ...all, dedup: true }, "3 次 · 0.0% · D/201 E/200 F/200");
  add("B · checkout 去重", { ...checkout, dedup: true }, "2 次 · 0.0% · D/201 E/200");
  add("C · 跨服务同名请求", { ...all, paste: "c", dedup: true }, "2 次 · 50.0% · G/201 G/503");
  add("空数组", { ...all, paste: "empty" }, "0 次 · — · 无明细");
  return steps;
}

// This bootstrap runs before any candidate markup, entirely inside the sandbox.
// Use plain JS here so transpilation/minification cannot introduce free variables.
// Only observations cross the private port. No expected values or host data enter.
const probeScript = String.raw`
(() => {
  const script = document.currentScript
  const { id, actions, v2, input, todos } = JSON.parse(script.dataset.config)
  script.remove()
  const { port1, port2 } = new MessageChannel()
  const report = port1.postMessage.bind(port1)
  parent.postMessage(id, "*", [port2])
  const delay = window.setTimeout.bind(window)
  const wait = ms => new Promise(resolve => delay(resolve, ms))
  const now = performance.now.bind(performance)
  const begin = now()
  const brief = value => String(value).replace(/\s+/g, " ").slice(0, 140)
  let error = ""
  function record(message) {
    if (!error) error = brief(message || "").trim() || "页面运行异常"
  }
  window.addEventListener("error", e => record(e.message || "资源加载失败"), true)
  window.addEventListener("unhandledrejection", e => record(e.reason?.message || e.reason), true)
  document.addEventListener("securitypolicyviolation", e => record("浏览器阻止了 " + e.violatedDirective))
  function shown(el) {
    if (!el?.getClientRects().length) return false
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  function rendered() {
    if (!document.body) return false
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node; (node = walker.nextNode()); ) {
      if (node.textContent.trim() && shown(node.parentElement)) return true
    }
    return Array.from(document.body.querySelectorAll("img,svg,canvas,button,input,textarea,select,video")).some(shown)
  }
  function element(id, selector = "") {
    const el = document.querySelector(selector + '[data-testid="' + id + '"]')
    if (!el || el.disabled) throw Error("缺少可用控件 " + id)
    return el
  }
  function changed(el) {
    for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }))
  }
  function read(id) {
    const el = element(id)
    if (!shown(el)) throw Error("不可见 " + id)
    return brief(el.innerText.trim())
  }
  async function setFilters(step) {
    const service = element("service", "select")
    if (!step.initial && service.value !== step.service) {
      service.value = step.service
      changed(service)
      await wait(30)
    }
    if (v2) {
      const box = element("dedup", "input[type=checkbox]")
      if (!step.initial && box.checked !== step.dedup) {
        box.click()
        await wait(30)
      }
      if (element("dedup").checked !== step.dedup) throw Error("去重开关状态错误")
    }
    if (element("service").value !== step.service) throw Error("服务选择错误")
  }
  async function observe(step) {
    // Some pages disable their filters once the last row disappears.
    if (step.paste === "empty") await setFilters(step)
    if (step.paste) {
      const logs = element("logs", "textarea")
      const text = JSON.stringify(input[step.paste])
      logs.setSelectionRange(0, logs.value.length)
      let insert = true
      if (typeof DataTransfer === "function" && typeof ClipboardEvent === "function") {
        const clipboardData = new DataTransfer()
        clipboardData.setData("text/plain", text)
        insert = logs.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }))
      }
      if (insert) {
        // A controlled React input tracks instance writes. Mimic a browser edit.
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(logs), "value")?.set
        if (setter) setter.call(logs, text)
        else logs.value = text
      }
      changed(logs)
      await wait(16)
      element("apply", "button").click()
      await wait(30)
    }
    if (step.paste !== "empty") await setFilters(step)
    const rows = element("rows", "tbody")
    const details = Array.from(rows.rows).filter(row => shown(row) &&
      (row.hasAttribute("data-request-id") || row.hasAttribute("data-status") || row.cells.length > 1))
      .slice(0, 6).map(row => row.dataset.requestId + "/" + row.dataset.status).sort()
    return brief(read("total") + " 次 · " + read("rate") + " · " + (details.join(" ") || "无明细"))
  }
  async function checkTasks() {
    const field = element("todo-input", "input")
    const sample = "Layer-" + id.slice(0, 8)
    const rows = () => Array.from(document.querySelectorAll('[data-testid="todo-row"]'))
      .filter(row => shown(row) && row.innerText.includes(sample))
    const inputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set
    inputValue.call(field, sample)
    changed(field)
    await wait(40)
    element("todo-add").click()
    await wait(60)
    if (rows().length !== 1 || element("todo-input", "input").value.trim()) throw Error("待办提交后应立即显示一条新任务并清空输入")
    const box = () => rows()[0]?.querySelector('input[data-testid="todo-toggle"]')
    if (!box() || box().checked) throw Error("待办新任务应为未完成")
    box().click()
    await wait(60)
    if (!box()?.checked) throw Error("待办完成状态未更新")
    rows()[0].querySelector('[data-testid="todo-delete"]')?.click()
    await wait(60)
    if (rows().length) throw Error("待办删除操作未移除任务")
  }
  window.addEventListener("load", async () => {
    await wait(100)
    const visible = rendered()
    const renderMs = now() - begin
    const observations = []
    if (todos && !error) {
      try { await checkTasks() } catch (e) { record(e.message || "待办操作失败") }
    }
    for (const action of actions) {
      const started = now()
      let actual
      try { actual = await observe(action) }
      catch (e) { actual = brief(e.message || e) }
      observations.push({ actual, durationMs: now() - started })
    }
    await wait(80)
    report({ visible, renderMs, error, observations })
    port1.close()
  }, { once: true })
})()
`;

type Result = {
  visible: boolean;
  renderMs: number;
  error: string;
  observations: { actual: string; durationMs: number }[];
};

const elapsed = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

export async function checkCandidate(code: AppCode, scenario: Scenario): Promise<Check[]> {
  const start = Date.now();
  const incomplete = (actual: string, status: Check["status"] = "fail"): Check[] => [
    {
      rule: "隔离预览",
      status,
      source: "browser",
      actual,
      expected: "在 4 秒内完成页面检查",
      durationMs: Date.now() - start,
    },
  ];
  const issue = structureIssue(code);
  if (issue) return incomplete(issue);
  if (typeof window === "undefined" || typeof document === "undefined" || !document.body)
    return incomplete("当前环境没有浏览器", "unknown");

  const steps = plan(scenario);
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const config = JSON.stringify({
    id,
    actions: steps.map((s) => s.action),
    todos: hasTaskControls(code),
    v2: scenario === "requests-v2",
    input: Object.fromEntries(
      steps.flatMap(({ action: { paste } }) => (paste ? [[paste, fixtures[paste]]] : [])),
    ),
  }).replace(/'/g, "&#39;");
  const probe = `<script data-config='${config}'>${probeScript}</script>`;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.referrerPolicy = "no-referrer";
  frame.tabIndex = -1;
  // Blink heavily throttles timers in out-of-viewport opaque frames. Keep
  // the candidate behind the workspace, in view but inert and noninteractive.
  frame.style.cssText =
    "position:fixed;left:0;top:0;z-index:-1;opacity:0.01;width:1280px;height:800px;border:0;pointer-events:none";
  return new Promise((resolve) => {
    let port: MessagePort | undefined;
    const timer = window.setTimeout(() => finish(incomplete("预览超时或已中断", "unknown")), 4000);
    function finish(checks: Check[]) {
      window.clearTimeout(timer);
      window.removeEventListener("message", connect);
      port?.close();
      frame.remove();
      resolve(checks);
    }
    function connect(event: MessageEvent) {
      if (
        port ||
        event.source !== frame.contentWindow ||
        event.origin !== "null" ||
        event.data !== id ||
        !event.ports[0]
      )
        return;
      port = event.ports[0];
      window.removeEventListener("message", connect);
      port.onmessage = ({ data }: MessageEvent<Result>) => {
        if (
          typeof data?.visible !== "boolean" ||
          typeof data.error !== "string" ||
          !Array.isArray(data.observations) ||
          data.observations.length !== steps.length ||
          data.observations.some((o) => typeof o?.actual !== "string")
        )
          return finish(incomplete("未收到有效检查结果"));
        const checks: Check[] = [
          {
            rule: "页面渲染",
            source: "browser",
            status: data.visible ? "pass" : "fail",
            expected: "可见内容或控件",
            actual: data.visible ? "已渲染" : "页面空白",
            durationMs: elapsed(data.renderMs),
          },
          {
            rule: "运行异常",
            source: "browser",
            status: data.error ? "fail" : "pass",
            expected: "无未捕获异常",
            actual: short(data.error) || "未发现异常",
            durationMs: Date.now() - start,
          },
        ];
        steps.forEach(({ rule, expected }, i) => {
          const { actual, durationMs } = data.observations[i];
          checks.push({
            rule,
            source: "fixture",
            status: actual === expected ? "pass" : "fail",
            expected,
            actual: short(actual),
            durationMs: elapsed(durationMs),
          });
        });
        finish(checks);
      };
    }
    window.addEventListener("message", connect);
    try {
      frame.srcdoc = documentFor(code, probe);
      document.body.appendChild(frame);
    } catch {
      finish(incomplete("无法建立隔离预览"));
    }
  });
}
