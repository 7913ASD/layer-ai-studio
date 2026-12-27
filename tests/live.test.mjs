import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
const bundle = await build({
  entryPoints: [new URL("../lib/studio-bridge.ts", import.meta.url).pathname],
  write: false,
  bundle: true,
  format: "esm",
  platform: "node",
});
const { draftCSS, applyDraft, connectCanvas, replayRecipe } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const code = {
  html: "<h1>样例</h1>",
  css: "body{margin:0}",
  js: "throw Error('never execute the app in node')",
};
const target = (name) => ({ selector: "#" + name, label: name });
const recipe = {
  id: "91d47db6-b4ab-4669-b5e9-e0e1c48988f1",
  name: "金额",
  steps: [
    { kind: "input", target: target("qty"), value: "2" },
    { kind: "select", target: target("flavor"), value: "latte" },
    { kind: "check", target: target("coupon"), checked: true },
    { kind: "click", target: target("order") },
  ],
  assertion: { target: target("total"), expected: "¥40" },
};
test("scope style edits to the chosen element, preserve the source and reject unsafe rules", () => {
  assert.equal(draftCSS({ edits: [] }), "");
  const edits = [
    {
      target: { selector: '[data-testid="bill"]>h1:nth-of-type(2)' },
      style: { background: "#ddeeff", padding: "8px", "border-radius": "12px" },
    },
  ];
  const next = applyDraft(code, { theme: 1, edits });
  assert.ok(next.css.startsWith(code.css));
  assert.match(next.css, /--accent:/);
  assert.doesNotMatch(next.css, /\bstrong\b/, "do not force dark ink on values inside dark charts");
  assert.ok(next.css.includes(edits[0].target.selector));
  assert.match(next.css, /padding:8px!important/);
  assert.equal(code.css, "body{margin:0}");
  assert.equal(next.js, code.js);
  assert.equal(next.html, code.html);
  for (const edit of [
    { ...edits[0], target: { selector: "body{}div" } },
    { ...edits[0], style: { background: "url(/tracking)" } },
    { ...edits[0], style: { content: "100px" } },
  ])
    assert.throws(() => draftCSS({ edits: [edit] }));
  assert.throws(() => applyDraft({ ...code, css: " ".repeat(36000) }, { edits }));
});

test("no browser produces unknown, never a synthetic pass", async () => {
  assert.equal((await replayRecipe(code, recipe)).status, "unknown");
});

// The VM runs only the studio's fixed bootstrap against a small DOM double.
// Values cross real MessagePorts. Hostile handshakes precede the valid one.
function browser(
  t,
  { missing = "", duplicate = "", hidden = "", disabled = "", total = "¥40", timeout = false } = {},
) {
  const buttons = {},
    actions = [],
    listeners = {},
    host = {};
  const ports = [];
  const visible = (id, tag, type) => {
    const el = {
      id,
      localName: tag,
      type,
      getAttribute: () => null,
      querySelector: () => null,
      closest: () => null,
      getClientRects: () => (hidden === id ? [] : [1]),
      matches(s) {
        if (s.startsWith(":disabled")) return id === disabled;
        return s.split(",").some((q) => q === tag || q === tag + "[type=" + type + "]");
      },
      scrollIntoView() {},
      click() {
        actions.push(id);
        this.checked = !this.checked;
      },
      dispatchEvent(e) {
        actions.push(id + "." + e.type);
      },
    };
    buttons[id] = el;
    return el;
  };
  visible("qty", "input", "number");
  visible("flavor", "select");
  visible("coupon", "input", "checkbox").checked = false;
  visible("order", "button");
  visible("total", "output").innerText = total;
  const frame = {
    contentWindow: {},
    style: {},
    setAttribute(k, v) {
      this[k] = v;
    },
    remove() {
      this.removed = true;
    },
  };
  function attach() {
    if (timeout) return;
    const [, bridge, mode, script] = frame.srcdoc.match(
      /<script data-bridge="([^"]+)" data-mode="(\w+)">([\s\S]*?)<\/script>/,
    );
    assert.equal(frame.sandbox, "allow-scripts");
    assert.equal(frame.referrerPolicy, "no-referrer");
    assert.match(frame.srcdoc, /connect-src 'none'/);
    assert.ok(frame.srcdoc.indexOf(script) < frame.srcdoc.indexOf(code.html));
    assert.ok(!frame.srcdoc.includes("¥40"));
    function listen(k, fn) {
      listeners[k] = fn;
    }
    class Channel extends MessageChannel {
      constructor() {
        super();
        ports.push(this.port1, this.port2);
      }
    }
    runInNewContext(script, {
      Element: Object,
      MessageChannel: Channel,
      Event,
      window: { addEventListener: listen },
      parent: {
        postMessage(data, _, ports) {
          const event = { source: frame.contentWindow, origin: "null", data, ports };
          for (const spoof of [
            { source: {} },
            { origin: "https://invalid" },
            { data: "wrong" },
            { ports: [] },
          ]) {
            host.message({ ...event, ...spoof });
            assert.ok(host.message, "spoof ignored");
          }
          host.message(event);
        },
      },
      document: {
        currentScript: { dataset: { bridge, mode }, remove() {} },
        body: {
          contains() {
            return true;
          },
        },
        elementsFromPoint() {
          return [buttons.total];
        },
        createElement() {
          return { style: {}, setAttribute() {} };
        },
        documentElement: { append() {} },
        querySelectorAll(selector) {
          const id = selector.slice(1),
            item = buttons[id];
          return !item || id === missing ? [] : id === duplicate ? [item, item] : [item];
        },
      },
    });
    listeners.load();
  }
  globalThis.document = { body: { appendChild: attach }, createElement: () => frame };
  globalThis.window = {
    setTimeout: (fn, ms) => setTimeout(fn, timeout ? 0 : ms),
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener(k, fn) {
      host[k] = fn;
    },
    removeEventListener(k) {
      delete host[k];
    },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    for (const p of ports) p.close();
  });
  return { frame, actions, buttons, host, attach, listeners };
}
test("drive the real private-channel bootstrap with every action, check actual text and clean up", async (t) => {
  const { frame, actions, buttons, host } = browser(t);
  const indices = [];
  const result = await replayRecipe(code, recipe, { delay: 0, onStep: (n) => indices.push(n) });
  assert.equal(result.status, "pass");
  assert.equal(result.actual, "¥40");
  assert.equal(result.rule, "录制 · " + recipe.id);
  assert.deepEqual(indices, [0, 1, 2, 3, 4]);
  assert.deepEqual(actions, [
    "qty.input",
    "qty.change",
    "flavor.input",
    "flavor.change",
    "coupon",
    "order",
  ]);
  assert.equal(buttons.qty.value, "2");
  assert.equal(buttons.flavor.value, "latte");
  assert.equal(frame.removed, true);
  assert.ok(!host.message);
});
for (const failure of ["missing", "hidden", "duplicate", "disabled"]) {
  test(
    "never pass a " + failure + " control even if the expected output is already visible",
    async (t) => {
      browser(t, { [failure]: "qty" });
      const check = await replayRecipe(code, recipe, { delay: 0 });
      assert.equal(check.status, "fail");
      assert.match(check.actual, /第 1 步/);
    },
  );
}
test("visible replay keeps its final frame and reports the actual mismatched text", async (t) => {
  const { attach, frame } = browser(t, { total: "¥50" });
  const result = await replayRecipe(code, recipe, { mount: { replaceChildren: attach }, delay: 0 });
  assert.equal(result.status, "fail");
  assert.equal(result.actual, "¥50");
  assert.equal(result.expected, "¥40");
  assert.ok(!frame.removed);
});
test("loss of the channel or explicit cancellation ends replay without passing", async (t) => {
  const { host, frame } = browser(t, { timeout: true });
  assert.equal((await replayRecipe(code, recipe)).status, "unknown");
  assert.ok(!host.message);
  assert.equal(frame.removed, true);
  const controller = new AbortController();
  const pending = replayRecipe(code, recipe, { signal: controller.signal });
  controller.abort();
  assert.match((await pending).actual, /中止/);
});
test("select a visible result under a decorative SVG and keep privacy checks", async (t) => {
  const { frame, attach, listeners, buttons } = browser(t);
  const sent = [];
  const bridge = connectCanvas(
    frame,
    code,
    "pick",
    (msg) => sent.push(msg),
    () => assert.fail(),
  );
  try {
    attach();
    const svg = {
      localName: "svg",
      closest() {
        return this;
      },
      contains() {
        return false;
      },
    };
    buttons.total.getBoundingClientRect = () => ({ left: 5, top: 5, width: 50, height: 38 });
    const click = () =>
      listeners.click({
        target: svg,
        clientX: 15,
        clientY: 15,
        isTrusted: true,
        preventDefault() {},
        stopImmediatePropagation() {},
      });
    click();
    buttons.total.innerText = "password: leak";
    click();
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally {
    bridge.close();
  }
  assert.equal(sent.find((m) => m.kind === "result")?.text, "¥40");
  assert.ok(sent.some((m) => m.kind === "warning"));
  assert.ok(!JSON.stringify(sent).includes("leak"));
});
test("record only trusted, supported, bounded input and withhold sensitive values", async (t) => {
  const { frame, attach, listeners, buttons } = browser(t);
  const sent = [];
  const bridge = connectCanvas(
    frame,
    code,
    "record",
    (msg) => sent.push(msg),
    () => assert.fail(),
  );

  attach();
  const el = buttons.qty;
  for (const [type, value, isTrusted] of [
    ["text", "forged", false],
    ["password", "leak", true],
    ["email", "leak", true],
    ["text", "token: leak", true],
    ["text", "x".repeat(501), true],
    ["number", "2", true],
  ]) {
    Object.assign(el, { type, value });
    listeners.input({ isTrusted, type: "input", target: el });
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
  bridge.close();
  assert.equal(sent.filter((m) => m.kind === "warning").length, 4);
  assert.equal(JSON.stringify(sent).includes("leak"), false);
  assert.deepEqual(
    sent.filter((m) => m.kind === "step").map((m) => m.step),
    [recipe.steps[0]],
  );
});
