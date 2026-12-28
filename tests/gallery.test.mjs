import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import clsx from "clsx";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { gallery } from "../lib/gallery.ts";
import { analyzeProject } from "../lib/react-project.ts";
import { catalog } from "../lib/catalog.mjs";

const garden = gallery.find((item) => item.id === "garden").code;

// This test can execute only this repository's authored example. Never pass
// generated code, a network response, or a visitor's shared project to the VM.
test("the garden fixture renders its nested controls and flower through the preview compiler", () => {
  const plan = analyzeProject(garden.files);
  assert.deepEqual(Object.keys(plan.dependencies), ["clsx"]);
  assert.equal(plan.dependencies.clsx, catalog.clsx.version);
  assert.deepEqual([...plan.order].sort(), Object.keys(garden.files).sort());
  assert.ok(plan.order.includes("src/components/controls/Swatches.jsx"));
  let html;
  const LayerRuntime = {
    React,
    packages: { clsx },
    mount(App) {
      html = renderToStaticMarkup(React.createElement(App));
    },
  };
  runInNewContext(plan.script, { LayerRuntime }, { timeout: 1500 });
  assert.match(html, /<h1>万花工坊<\/h1>/);
  assert.equal(html.match(/<ellipse /g).length, 36);
  for (const id of ["violet", "mint", "peach", "petals", "twist", "shuffle"])
    assert.ok(html.includes('data-testid="' + id + '"'), id);
  assert.match(html, /data-testid="violet"[^>]*class="swatch is-active"[^>]*aria-pressed="true"/);
  assert.equal(html.match(/is-active/g).length, 1);
  assert.match(plan.css, /\.swatch\.is-active/);
});

test("petal geometry follows count, twist and color without mutating source data", async () => {
  const source = garden.files["src/lib/petals.js"];
  const { petalLayers } = await import(
    "data:text/javascript;base64," + Buffer.from(source).toString("base64")
  );
  const colors = Object.freeze({ base: "#106557", accent: "#ed5f38" });
  for (const [count, twist] of [
    [5, -50],
    [12, 18],
    [26, 50],
  ]) {
    const layers = petalLayers(count, twist, colors);
    assert.deepEqual(
      layers.map((row) => row.fill),
      [colors.base, colors.accent, colors.base],
    );
    for (const layer of layers) {
      assert.equal(layer.rotations.length, count);
      assert.equal(new Set(layer.rotations).size, count);
      assert.ok(layer.rotations.every((r) => r.endsWith(" rotate(" + twist + " 0 -78)")));
    }
  }
});
