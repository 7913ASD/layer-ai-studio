import { buildSync } from "esbuild";

// Only trusted npm packages enter this bundle. Generated code is transformed
// separately as text and executed exclusively by a sandboxed iframe.
export function previewRuntime() {
  return buildSync({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        export { React };
        export function mount(App) {
          const root = createRoot(document.getElementById("root"));
          flushSync(() => root.render(React.createElement(App)));
        }
      `,
      resolveDir: process.cwd(),
    },
    format: "iife",
    globalName: "LayerRuntime",
    bundle: true,
    minify: true,
    write: false,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  }).outputFiles[0].text;
}
