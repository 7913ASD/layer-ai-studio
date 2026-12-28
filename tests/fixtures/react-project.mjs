// Synthetic model output for the provider, persistence and report contracts.
export function counter(initial = 0) {
  return {
    title: "计数器",
    summary: "从 " + initial + " 开始计数，点击加一。",
    app: `import React, { useState } from "react";
import View from "./components/View.jsx";
import { increment } from "./logic.js";
export default function App() {
  const [count, setCount] = useState(${initial});
  return <View count={count} onAdd={() => setCount(increment)} />;
}`,
    view: `import React from "react";
export default function View({ count, onAdd }) {
  return <main><button data-testid="count" onClick={onAdd}>{count}</button></main>;
}`,
    logic: "export function increment(value) { return value + 1; }",
    css: "button { color: blue }",
  };
}

export function snapshot({ app, view, logic, css } = counter()) {
  return { html: "", js: "", css, react: { app, view, logic } };
}
