import { strToU8, zipSync } from "fflate";
import type { AppCode } from "./preview";

import { analyzeProject } from "./react-project.ts";
import { legacySources } from "./file-policy.ts";

// Read only source text, never expose model-chosen build scripts or metadata.
export function sourceFiles(code: AppCode): Record<string, string> {
  if (code.files) return { ...code.files };
  if (code.react) return legacySources(code.react, code.css);
  return { html: code.html, css: code.css, js: code.js };
}

export function withSourceFiles(code: AppCode, files: Record<string, string>): AppCode {
  if (!code.react && !code.files) throw new Error("请先升级为 React 项目。");
  const next = Object.fromEntries(
    Object.entries(files).filter(([path]) => !Object.hasOwn(scaffold, path) && path !== "package.json"),
  );
  if (
    code.react &&
    !code.files &&
    Object.keys(next).length === 4 &&
    Object.keys(sourceFiles(code)).every((path) => Object.hasOwn(next, path))
  ) {
    return {
      html: "",
      js: "",
      css: next["src/styles.css"],
      react: {
        app: next["src/App.jsx"],
        view: next["src/components/View.jsx"],
        logic: next["src/logic.js"],
      },
    };
  }
  return { html: "", css: "", js: "", files: next };
}

const manifest = {
  name: "layer-react-app",
  private: true,
  version: "1.0.0",
  type: "module",
  engines: { node: "^20.19.0 || >=22.12.0" },
  scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
  dependencies: { react: "19.2.6", "react-dom": "19.2.6" },
  devDependencies: { vite: "8.0.13", "@vitejs/plugin-react": "6.0.2" },
};

const scaffold = {
  "src/main.jsx": `import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);
`,
  "index.html": `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Layer App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
  "vite.config.js": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "./",
});
`,
  "README.md": `# Layer 导出的 React 应用

这是一个可独立运行的 Vite 项目。建议使用 Node.js 22.12 或更新版本。
本地运行时没有 Layer 的预览沙箱，请先检查生成的源码。

## 启动与修改

在包含 package.json 的目录中依次运行以下命令，再打开终端输出的本地地址。

\`\`\`sh
npm install
npm run dev
\`\`\`

- src/main.jsx 挂载 React 应用并加载样式。
- src/App.jsx 是根组件，其他组件、业务逻辑和数据从这里按需导入。
- src/styles.css 为全局样式。额外 CSS 随对应组件引入。
- package.json 中的第三方依赖由本版本实际使用的导入生成。

## 构建与预览

\`\`\`sh
npm run build
npm run preview
\`\`\`

将构建生成的 dist 目录部署到静态网站即可。项目不需要 Layer 账号或模型 API 密钥。
`,
};

export function projectFiles(code: AppCode): Record<string, string> {
  if (!code.react && !code.files) throw new Error("请先通过对话将旧版应用升级为 React 项目。");
  const source = sourceFiles(code);
  const { dependencies, order } = analyzeProject(source);
  const pkg = { ...manifest, dependencies: { ...manifest.dependencies, ...dependencies } };
  const ordered = ["src/App.jsx", ...order.filter((path) => path !== "src/App.jsx")];
  const modules = Object.fromEntries(ordered.map((path) => [path, source[path]]));
  const list = Object.entries(dependencies)
    .map(([name, version]) => "- " + name + "@" + version)
    .join("\n");
  return {
    ...modules,
    ...scaffold,
    "package.json": JSON.stringify(pkg, null, 2) + "\n",
    "README.md":
      scaffold["README.md"] +
      "\n## 项目文件\n\n" +
      ordered.map((path) => "- " + path).join("\n") +
      "\n" +
      (list ? "\n## 额外依赖\n\n" + list + "\n" : ""),
  };
}

export function projectZip(code: AppCode): Uint8Array {
  const files = Object.entries(projectFiles(code)).map(([name, body]) => [name, strToU8(body)]);
  // A fixed DOS timestamp keeps repeated exports of the same snapshot identical.
  return zipSync(Object.fromEntries(files), { level: 6, mtime: new Date(2000, 0, 1) });
}
