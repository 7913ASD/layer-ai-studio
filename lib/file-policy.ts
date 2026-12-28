// The whole project is in memory. Only relative POSIX source paths can ever
// become ZIP entries. Reject aliases that collide on case-insensitive systems.
const source = /^src\/(?:[A-Za-z0-9_-]+\/){0,5}[A-Za-z0-9_-]+\.(?:jsx|js|css)$/;
const reserved =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|node_modules|__proto__|prototype|constructor)$/i;

export function validSourcePath(path: string): boolean {
  if (typeof path !== "string" || path.length > 120 || !source.test(path)) return false;
  if (path.toLowerCase() === "src/main.jsx") return false;
  return !path.split("/").some((segment) => reserved.test(segment.split(".")[0]));
}

export function assertSourceFiles(files: Record<string, string>): void {
  if (
    !files ||
    typeof files !== "object" ||
    Array.isArray(files) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(files))
  )
    throw Error("请提供以文件路径为键的源码对象");
  const paths = Object.keys(files);
  if (paths.length > 24) throw Error("最多支持 24 个源码文件");
  const seen = new Set<string>();
  for (const path of paths) {
    if (!validSourcePath(path)) throw Error("非法或保留路径 " + path.slice(0, 120));
    const folded = path.toLowerCase();
    if (seen.has(folded)) throw Error("文件名大小写冲突 " + path);
    seen.add(folded);
    const value = files[path];
    if (typeof value !== "string" || !value.trim() || value.length > 36000 || value.includes("\0"))
      throw Error(path + " · 需要非空文本，最多 36,000 字符");
  }
  for (const entry of ["src/App.jsx", "src/styles.css"]) {
    if (!Object.hasOwn(files, entry)) throw Error("缺少必要文件 " + entry);
  }
  if (JSON.stringify({ html: "", css: "", js: "", files }).length > 48000)
    throw Error("项目总量超过 48,000 字符，请精简源码");
}

// Compatibility adapter for the previous fixed four-source snapshot.
export function legacySources(react: { app: string; view: string; logic: string }, css: string) {
  return {
    "src/App.jsx": react.app,
    "src/components/View.jsx": react.view,
    "src/logic.js": react.logic,
    "src/styles.css": css,
  };
}
