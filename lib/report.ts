import type { Run } from "./types";
import type { AppCode } from "./preview";

// Project prompts, private cookies and workspace identifiers stay out of the report.
// Export code only if the selected snapshot belongs to this exact run.
export function report(run: Run, versionId?: string, code?: AppCode | null) {
  const includeSource = run.state === "ready" && run.artifact && run.artifact === versionId && code;
  const artifact = includeSource
    ? {
        schemaVersion: 1,
        id: run.artifact,
        kind: "webapp",
        parentId: run.base,
        runId: run.id,
        payload: {
          html: code.html,
          css: code.css,
          js: code.js,
          ...(code.files && { files: code.checkedFiles ?? code.files }),
          ...(code.react && {
            react: { app: code.react.app, view: code.react.view, logic: code.react.logic },
          }),
        },
      }
    : null;
  return {
    schemaVersion: 1,
    runId: run.id,
    state: run.state,
    scenario: run.scenario,
    attempt: run.attempt,
    artifactId: run.artifact,
    tokens: run.tokens,
    elapsedMs: Math.max(0, run.updated - run.created),
    artifact,
    recordedRules: run.checks
      .filter(
        (c) => c.attempt === run.attempt && c.source === "browser" && c.rule.startsWith("录制 · "),
      )
      .map(({ rule, expected }) => ({ rule, expected })),
    checks: run.checks,
  };
}
