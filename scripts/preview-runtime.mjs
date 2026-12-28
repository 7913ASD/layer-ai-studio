import { catalog } from "../lib/catalog.mjs";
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
        export const packages = Object.create(null);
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

// Build one trusted IIFE per package; a project only receives the ones
// reached from its entry point. React components share the iframe renderer.
export function previewPackages() {
  return Object.fromEntries(
    Object.entries(catalog).map(([name, spec]) => {
      const key = JSON.stringify(name);
      const result = buildSync({
        stdin: {
          contents: "export {" + spec.exports.join(",") + "} from " + key + ";",
          resolveDir: process.cwd(),
        },
        format: "iife",
        globalName: "LayerAddon",
        external: ["react"],
        platform: "browser",
        minify: true,
        bundle: true,
        write: false,
        define: { "process.env.NODE_ENV": '"production"' },
      });
      return [
        name,
        [
          "(function(require){",
          result.outputFiles[0].text,
          "LayerRuntime.packages[" + key + "] = LayerAddon;",
          '})(id=>{if(id==="react")return LayerRuntime.React;throw Error("Unknown runtime dependency")});',
        ].join("\n"),
      ];
    }),
  );
}
