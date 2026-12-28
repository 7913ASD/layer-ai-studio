import { z } from "zod";
import { assertSourceFiles, validSourcePath } from "./file-policy.ts";
import type { Check } from "./preview";
import type { Recipe } from "./studio-bridge";

const target = z.object({ selector: z.string().min(1).max(240), label: z.string().min(1).max(48) });
const step = z.union([
  z.object({ kind: z.literal("click"), target }),
  z.object({ kind: z.enum(["input", "select"]), target, value: z.string().max(500) }),
  z.object({ kind: z.literal("check"), target, checked: z.boolean() }),
]);
const recipe = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(40),
    steps: z.array(step).min(1).max(15),
    assertion: z.object({
      target,
      expected: z
        .string()
        .trim()
        .min(1)
        .max(240)
        .transform((s) => s.replace(/\s+/g, " ")),
    }),
  })
  .refine((c) => JSON.stringify(c).length <= 6000);
export const recipeBody = z.object({
  revision: z.number().int().min(0),
  recipes: z
    .array(recipe)
    .max(5)
    .refine((list) => new Set(list.map((r) => r.id)).size === list.length),
});
const source = z.string().max(36000);
const moduleSource = source.min(1);
const fileMap = z.record(z.string().refine(validSourcePath), moduleSource).refine((files) => {
  try {
    assertSourceFiles(files);
    return true;
  } catch {
    return false;
  }
});
export const codeBody = z
  .object({
    html: source,
    css: source,
    js: source,
    react: z.object({ app: moduleSource, view: moduleSource, logic: moduleSource }).optional(),
    files: fileMap.optional(),
  })
  .refine((code) => !code.files || (!code.react && !code.html && !code.js && !code.css))
  .refine((code) => !code.react || (!code.html && !code.js && !!code.css.trim()))
  .refine((code) => JSON.stringify(code).length <= 48000);
export const ruleName = (recipe: Recipe) => "录制 · " + recipe.id;
export function auditRecipe(c: Check, recipes: Recipe[]): Check {
  if (c.source !== "browser" || !c.rule.startsWith("录制 · ")) return c;
  const recipe = recipes.find((r) => ruleName(r) === c.rule);
  if (!recipe) return { ...c, status: "unknown", actual: "用例关联已失效" };
  const expected = recipe.assertion.expected;
  return {
    ...c,
    expected,
    status:
      c.status === "unknown"
        ? "unknown"
        : c.status === "pass" && c.actual === expected
          ? "pass"
          : "fail",
  };
}
