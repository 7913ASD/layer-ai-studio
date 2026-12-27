import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { checkCandidate, previewDocument, validateCode } from "../lib/preview.ts";

const code = { html: "<main>示例</main>", css: "body{margin:0}", js: 'document.title = "示例"' };
const status = (input) => validateCode(input)[0].status;

test("accepts self-contained fragments, inline SVG and JS rendered apps without executing scripts", () => {
  assert.equal(
    status({ ...code, html: '<svg xmlns="http://www.w3.org/2000/svg"><use href="#x"/></svg>' }),
    "pass",
  );
  assert.equal(
    status({ ...code, css: "a {color: red; background:url('data:image/svg+xml,...')}" }),
    "pass",
  );
  assert.equal(status({ ...code, html: "", js: "throw Error('must not run on the server')" }), "pass");
  const doc = previewDocument(code);
  assert.match(doc, /default-src 'none'/);
  assert.match(doc, /connect-src 'none'/);
  assert.match(doc, /form-action 'none'/);
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf(code.html));
  assert.ok(doc.includes(code.js));
  assert.doesNotMatch(doc, /postMessage|data-config=|requestId/);
});

test("invalid inputs are rejected and never interpolated into previews", () => {
  for (const invalid of [
    undefined,
    null,
    {},
    { ...code, css: null },
    { html: "", css: "", js: "" },
    { ...code, html: "<script>throw 1</script>" },
    { ...code, js: 'const x="</ScRiPt ><img src=x>"' },
    { ...code, css: "</STYLE><script>throw 1</script>" },
    { ...code, html: "<iframe srcdoc='...'></iframe>" },
    { ...code, html: "<meta http-equiv=refresh content=0>" },
    { ...code, html: '<img src="https://example.invalid/p.png">' },
    { ...code, html: '<a href="//example.invalid">click</a>' },
    { ...code, html: '<a href="other/path">click</a>' },
    { ...code, html: '<a href="https&#58;//example.invalid">click</a>' },
    { ...code, js: 'img.src = "https://example.invalid/1.png"' },
    { ...code, css: "@import 'other.css'" },
    { ...code, css: "body{background:url( https://example.invalid )}" },
    { ...code, js: "fetch('/api/private')" },
    { ...code, js: "window.parent.postMessage('hi','*')" },
  ]) {
    assert.equal(status(invalid), "fail");
    const doc = previewDocument(invalid);
    assert.match(doc, /未通过结构检查/);
    assert.ok(!doc.includes(code.js));
  }
});

test("server environment never asserts that the browser ran", async () => {
  assert.equal((await checkCandidate(code, "generic"))[0].status, "unknown");
  assert.equal((await checkCandidate({ ...code, js: "fetch('/')" }, "generic"))[0].status, "fail");
});

// Exercise the actual bootstrap and private MessageChannel with a DOM double.
// Only the trusted probe runs in Node, never an app supplied for inspection.
async function exercise(scenario, options = {}) {
  const events = new Map();
  const log = [];
  const visible = {
    getClientRects: () => [1],
    getBoundingClientRect: () => ({ width: 30, height: 18 }),
  };
  const controls = {
    logs: {
      value: "",
      setSelectionRange() {},
      dispatchEvent(e) {
        if (e.type === "paste") {
          this.value = e.clipboardData.getData("text/plain");
          return false;
        }
        return true;
      },
    },
    apply: {
      click() {
        input = JSON.parse(controls.logs.value);
        render();
        log.push("apply");
      },
    },
    service: {
      value: "*",
      dispatchEvent(e) {
        if (e.type === "change") {
          render();
          log.push(this.value);
        }
      },
    },
    dedup: {
      checked: false,
      click() {
        this.checked = !this.checked;
        render();
        log.push(this.checked);
      },
    },
    total: { ...visible },
    rate: { ...visible },
    rows: {},
  };
  let input, fixtures;
  function render() {
    controls.service.disabled = controls.dedup.disabled = input.length === 0;
    const service = controls.service.value;
    let rows = input.filter((r) => service === "*" || r.service === service);
    if (controls.dedup.checked) {
      const latest = new Map();
      for (const row of rows) {
        const key = options.idOnly ? row.requestId : row.service + "/" + row.requestId;
        const prev = latest.get(key);
        if (
          options.wrongOrder ||
          !prev ||
          row.at > prev.at ||
          (!options.firstTie && row.at === prev.at)
        )
          latest.set(key, row);
      }
      rows = [...latest.values()];
    }
    controls.total.innerText = String(rows.length);
    const failures = rows.filter((r) => r.status >= 500 && r.status < 600);
    controls.rate.innerText = rows.length
      ? ((100 * failures.length) / rows.length).toFixed(1) + "%"
      : "—";
    controls.rows.rows = rows.map((r) => ({
      ...visible,
      hasAttribute: () => true,
      dataset: {
        requestId: options.wrongId && r.requestId === "B" ? "X" : r.requestId,
        status: String(r.status),
      },
    }));
  }

  let removed = false;
  const frame = {
    style: {},
    contentWindow: {},
    setAttribute(name, value) {
      this[name] = value;
    },
    remove() {
      removed = true;
    },
  };
  const host = {
    setTimeout: (callback, ms) => setTimeout(callback, options.timeout ? 0 : ms),
    clearTimeout,
    addEventListener(type, fn) {
      events.set(type, fn);
    },
    removeEventListener(type) {
      events.delete(type);
    },
  };
  function appendChild() {
    if (options.timeout) return;
    const [, config, script] = frame.srcdoc.match(/<script data-config='([^']+)'>([\s\S]*?)<\/script>/);
    fixtures = JSON.parse(config).input;
    input = fixtures.a || [];
    render();
    const listen = (type, fn) => events.set(type, fn);
    const context = {
      MessageChannel,
      performance,
      Event,
      NodeFilter: { SHOW_TEXT: 4 },
      DataTransfer: class {
        setData(type, value) {
          this[type] = value;
        }
        getData(type) {
          return this[type];
        }
      },
      ClipboardEvent: class extends Event {
        constructor(type, options) {
          super(type, options);
          this.clipboardData = options.clipboardData;
        }
      },
      parent: {
        postMessage(data, _, ports) {
          const message = events.get("message");
          message({ data, origin: "null", source: {}, ports: [] });
          message({ data, origin: "null", source: frame.contentWindow, ports });
        },
      },
      window: { addEventListener: listen, setTimeout: queueMicrotask },
      document: {
        addEventListener: listen,
        currentScript: { dataset: { config }, remove() {} },
        createTreeWalker: () => ({ nextNode: () => null }),
        body: { querySelectorAll: () => (options.blank ? [] : [visible]) },
        querySelector: (selector) => controls[selector.match(/data-testid="(.+?)"/)[1]],
      },
    };
    runInNewContext(script, context);
    if (options.error) events.get("error")({ message: "test issue" });
    if (options.rejection) events.get("unhandledrejection")({ reason: Error("rejected") });
    events.get("load")();
  }
  globalThis.window = host;
  globalThis.document = { createElement: () => frame, body: { appendChild } };
  try {
    const checks = await checkCandidate(code, scenario);
    assert.equal(frame.sandbox, "allow-scripts");
    assert.equal(frame.referrerPolicy, "no-referrer");
    assert.ok(!events.has("message") && removed);
    assert.ok(checks.length <= 13 && checks.every((c) => Number.isInteger(c.durationMs)));
    return { checks, log, fixtures };
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
}

test("v1 pastes A, B, empty, filters checkout, and never uses the v2 toggle", async () => {
  const { checks, log, fixtures } = await exercise("requests-v1");
  assert.ok(!("c" in fixtures));
  assert.deepEqual(log, ["apply", "checkout", "apply", "*", "apply"]);
  assert.equal(checks.filter((c) => c.source === "fixture").length, 5);
  assert.ok(
    checks.every((c) => c.status === "pass"),
    JSON.stringify(checks),
  );
});

test("v2 checks every assertion including restoration and the empty state", async () => {
  const { checks, log, fixtures } = await exercise("requests-v2");
  assert.deepEqual(
    fixtures.c,
    JSON.parse(readFileSync(new URL("fixtures/requests-c.json", import.meta.url), "utf8")),
  );
  assert.equal(checks.filter((c) => c.source === "fixture").length, 11);
  assert.deepEqual(
    checks.slice(-3).map((c) => c.rule),
    ["B · checkout 去重", "C · 跨服务同名请求", "空数组"],
  );
  assert.deepEqual(log, [
    "apply",
    "checkout",
    true,
    "*",
    false,
    "apply",
    true,
    "checkout",
    "apply",
    "*",
    false,
    "apply",
  ]);
  assert.ok(checks.length === 13 && checks.every((c) => c.status === "pass"), JSON.stringify(checks));
});

test("negative controls catch out-of-order deduplication and altered failure IDs", async () => {
  const { checks } = await exercise("requests-v2", { wrongOrder: true });
  assert.deepEqual(
    checks.filter((c) => c.status === "fail").map((c) => c.rule),
    ["B · 全部去重", "B · checkout 去重"],
  );
  const changed = await exercise("requests-v1", { wrongId: true });
  assert.ok(changed.checks.some((c) => c.status === "fail" && c.actual.includes("X/500")));
});

test("C rejects merging services or keeping the first timestamp tie", async () => {
  for (const fault of ["idOnly", "firstTie"]) {
    const { checks } = await exercise("requests-v2", { [fault]: true });
    assert.deepEqual(
      checks.filter((c) => c.status === "fail").map((c) => c.rule),
      ["C · 跨服务同名请求"],
      fault,
    );
  }
});

test("generic checks cover blank output, script errors, promise rejections and timeout cleanup", async () => {
  const ok = await exercise("generic");
  assert.deepEqual(
    ok.checks.map((c) => c.status),
    ["pass", "pass"],
  );
  for (const [option, issue] of [
    ["blank", "页面空白"],
    ["error", "test issue"],
    ["rejection", "rejected"],
    ["timeout", "超时"],
  ]) {
    const { checks } = await exercise("generic", { [option]: true });
    assert.ok(
      checks.some(
        (c) => c.status === (option === "timeout" ? "unknown" : "fail") && c.actual.includes(issue),
      ),
      JSON.stringify(checks),
    );
  }
});
