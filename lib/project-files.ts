import { strToU8, zipSync } from "fflate";
import type { AppCode } from "./preview";

// Only these four file bodies come from the generated artifact. In particular
// the model never chooses paths, npm dependencies, scripts or build plugins.
export function sourceFiles(code: AppCode): Record<string, string> {
  if (!code.react) return { html: code.html, css: code.css, js: code.js };
  return {
    "src/App.jsx": code.react.app,
    "src/components/View.jsx": code.react.view,
    "src/logic.js": code.react.logic,
    "src/styles.css": code.css,
  };
}

export function withSourceFiles(code: AppCode, files: Record<string, string>): AppCode {
  if (!code.react) throw new Error("请先升级为 React 项目。");
  return {
    ...code,
    react: {
      app: files["src/App.jsx"],
      view: files["src/components/View.jsx"],
      logic: files["src/logic.js"],
    },
    css: files["src/styles.css"],
  };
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
import App from "./App.jsx";
import "./styles.css";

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
  "package.json": JSON.stringify(manifest, null, 2) + "\n",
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
- src/App.jsx 组织应用状态和交互。
- src/components/View.jsx 渲染界面组件。
- src/logic.js 处理业务数据与计算。
- src/styles.css 控制布局和视觉样式。

## 构建与预览

\`\`\`sh
npm run build
npm run preview
\`\`\`

将构建生成的 dist 目录部署到静态网站即可。项目不需要 Layer 账号或模型 API 密钥。
`,
};

export function projectFiles(code: AppCode): Record<string, string> {
  if (!code.react) throw new Error("请先通过对话将旧版应用升级为 React 项目。");
  return { ...sourceFiles(code), ...scaffold };
}

export function projectZip(code: AppCode): Uint8Array {
  const files = Object.entries(projectFiles(code)).map(([name, body]) => [name, strToU8(body)]);
  // A fixed DOS timestamp keeps repeated exports of the same snapshot identical.
  return zipSync(Object.fromEntries(files), { level: 6, mtime: new Date(2000, 0, 1) });
}
