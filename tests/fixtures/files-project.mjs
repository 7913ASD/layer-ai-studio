import { counter } from "./react-project.mjs";

// A movable component and a nested business module, independent of the v3 layout.
export const appPath = "src/App.jsx";
export const viewPath = "src/widgets/CounterButton.jsx";
export const logicPath = "src/domain/count.js";
export const cssPath = "src/styles.css";

export function fileCounter(initial = 0) {
  const { title, summary, app, view, logic, css } = counter(initial);
  return {
    title,
    summary,
    files: {
      [appPath]: app
        .replace("./components/View.jsx", "./widgets/CounterButton.jsx")
        .replace("./logic.js", "./domain/count.js"),
      [viewPath]: view,
      [logicPath]: logic,
      [cssPath]: css,
    },
    remove: [],
  };
}

export function fileSnapshot({ files } = fileCounter()) {
  return { html: "", js: "", css: "", files };
}
