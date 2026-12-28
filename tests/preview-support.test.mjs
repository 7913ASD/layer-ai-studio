import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { attachStorage, sandboxSupport, forgetPreview } from "../lib/preview-support.ts";
import { compatibleSnapshot } from "../lib/snapshot-compat.ts";
import { previewDocument, validateCode } from "../lib/preview.ts";
import { report } from "../lib/report.ts";
import { projectFiles } from "../lib/project-files.ts";
import { fileSnapshot } from "./fixtures/files-project.mjs";

// Execute the trusted iframe bootstrap, never arbitrary project sources.
function sandbox(settings) {
  const messages = [];
  const events = {};
  class Input {}
  class Submit {
    constructor(type, options) {
      this.type = type;
      Object.assign(this, options);
    }
  }
  const window = {
    addEventListener(name, fn) {
      events[name] = fn;
    },
  };
  const parent = {
    postMessage(...args) {
      messages.push(args);
    },
  };
  const script = sandboxSupport(true, settings);
  assert.doesNotMatch(script, /<\/script/i);
  runInNewContext(script, {
    window,
    parent,
    SubmitEvent: Submit,
    DOMException,
    HTMLInputElement: Input,
  });
  return { data: window.localStorage, messages, events, Input };
}

test("sandboxed submit dispatches once, respects validation, disabled controls, composition and cancellation", () => {
  const { events, Input } = sandbox();
  const results = [];
  const form = {
    reportValidity: () => true,
    dispatchEvent(event) {
      results.push(event);
    },
  };
  const input = Object.assign(new Input(), { form, type: "text" });
  const button = { type: "submit", form, matches: () => false };
  form.elements = [input, button];
  const enter = { key: "Enter", target: input, preventDefault() {} };
  const click = { button: 0, target: { closest: () => button }, preventDefault() {} };
  events.keydown(enter);
  assert.equal(results.length, 0); // implicit activation belongs to the button
  events.click(click);
  assert.equal(results.length, 1);
  assert.equal(results[0].submitter, button);
  assert.ok(results[0].bubbles && results[0].cancelable);
  events.click({ ...click, defaultPrevented: true });
  button.matches = () => true;
  events.click(click);
  button.matches = () => false;
  form.reportValidity = () => false;
  events.click(click);
  assert.equal(results.length, 1);
  form.reportValidity = () => true;
  form.elements = [input];
  events.keydown({ ...enter, isComposing: true });
  events.keydown({ ...enter, defaultPrevented: true });
  events.keydown(enter);
  assert.equal(results.length, 2);
  assert.equal(results[1].submitter, null);
});

test("only the current opaque frame may write a bounded, project-specific snapshot", (t) => {
  const backing = new Map([["unrelated", "private"]]);
  const bindings = new Set();
  const frame = { contentWindow: {} };
  const origin = "https://studio.test";
  const before = globalThis.window;
  globalThis.window = {
    location: { origin },
    addEventListener: (_, fn) => bindings.add(fn),
    removeEventListener: (_, fn) => bindings.delete(fn),
    localStorage: {
      getItem: (k) => backing.get(k),
      setItem: (k, v) => backing.set(k, v),
      removeItem: (k) => backing.delete(k),
    },
  };
  t.after(() => {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  });
  const attach = (id) => attachStorage(frame, id, () => assert.fail("unavailable"));
  const a = attach("one");
  const { data, messages } = sandbox(a.settings);
  assert.equal(data.getItem("unrelated"), null);
  const text = "</scRipt><script>not executable</script>";
  data.setItem("__proto__", text);
  data.setItem("__proto__", text);
  assert.equal(messages.length, 1);
  const [[message, to]] = messages;
  assert.equal(to, origin);
  const send = (props) =>
    bindings.forEach((fn) =>
      fn({ source: frame.contentWindow, origin: "null", data: message, ...props }),
    );
  send({ source: {} });
  send({ origin });
  send({ data: { ...message, channel: "wrong" } });
  send({ data: { ...message, payload: '{"key":"value"}' } });
  send({ data: { ...message, payload: "[[]]" } });
  send({ data: { ...message, payload: JSON.stringify([["k", "x".repeat(65537)]]) } });
  assert.equal(backing.size, 1);
  send({});
  assert.equal(backing.size, 2);
  a.close();
  assert.equal(bindings.size, 0);
  const b = attach("two");
  assert.equal(sandbox(b.settings).data.length, 0);
  b.close();
  const restored = attach("one");
  assert.equal(sandbox(restored.settings).data.getItem("__proto__"), text);
  restored.close();
  forgetPreview("one");
  assert.deepEqual([...backing], [["unrelated", "private"]]);
});

test("checks, replays and shared previews get an empty, temporary storage facade", () => {
  const { data, messages } = sandbox();
  data.setItem("key", 42);
  assert.equal(data.getItem("key"), "42");
  assert.throws(() => data.setItem("other", "x".repeat(65536)), /已满/);
  assert.equal(data.length, 1);
  data.clear();
  assert.equal(data.getItem("key"), null);
  assert.equal(messages.length, 0);
});

test("legacy in-memory todo state is upgraded for preview and export without rewriting the original", () => {
  const hook = "src/hooks/usePersistentTodos.js";
  const original = {
    html: "",
    css: "",
    js: "",
    files: {
      "src/App.jsx": `import React from "react";
import {usePersistentTodos} from "./hooks/usePersistentTodos.js";
const TodoForm = () => null;
export default function App(){const {addTodo,clearCompleted}=usePersistentTodos();return <TodoForm onAdd={addTodo} />}`,
      "src/styles.css": "body{margin:0}",
      [hook]: `import {useState} from "react";
export function usePersistentTodos(){const [todos,setTodos] = useState(()=>[]);return {todos,addTodo:setTodos,clearCompleted:()=>setTodos([])}}`,
    },
  };
  const fixed = compatibleSnapshot(original);
  assert.equal(validateCode(fixed)[0].status, "pass");
  assert.equal(compatibleSnapshot(fixed), fixed);
  assert.doesNotMatch(original.files[hook], /localStorage/);
  assert.match(projectFiles(fixed)[hook], /localStorage.getItem/);
  assert.match(projectFiles(fixed)[hook], /localStorage.setItem/);
  assert.match(previewDocument(fixed), /form-action 'none'/);
  const owner = compatibleSnapshot(original, true);
  const run = { id: "run", state: "ready", artifact: "id", checks: [], created: 1, updated: 2 };
  assert.deepEqual(report(run, "id", owner).artifact.payload.files, original.files);
  assert.equal(fixed.checkedFiles, undefined);
  assert.doesNotMatch(projectFiles(owner)[hook], /checkedFiles/);
  const comments = {
    ...original,
    files: {
      ...original.files,
      "src/App.jsx": original.files["src/App.jsx"].replace("TodoForm onAdd", "TodoForm\n   onAdd"),
      [hook]: "// localStorage unavailable before upgrade\n" + original.files[hook],
    },
  };
  assert.match(compatibleSnapshot(comments).files[hook], /useLayerSave/);
  const other = fileSnapshot();
  assert.equal(compatibleSnapshot(other), other);
});

test("first-generation acceptance contracts cannot silently degrade to a render check", () => {
  const simple = fileSnapshot();
  assert.equal(validateCode(simple, "数字 2048 进制换算")[0].status, "pass");
  assert.equal(validateCode(simple, "看板带一个待办标签")[0].status, "pass");
  assert.match(validateCode(simple, "待办清单，能新增、完成、删除")[0].actual, /todo-input/);
  assert.match(validateCode(simple, "2048 的方向键移动与合并")[0].actual, /mergeGrid/);
  assert.equal(validateCode(simple)[0].status, "pass");
});
