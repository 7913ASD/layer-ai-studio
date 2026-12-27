import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable(
  "projects",
  {
    id: text().primaryKey(),
    owner: text().notNull(),
    title: text().notNull(),
    recipes: text().notNull().default("[]"),
    current: text(),
    revision: integer().notNull().default(0),
    updated: integer().notNull(),
  },
  (t) => [index("projects_owner").on(t.owner, t.updated)],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text().primaryKey(),
    project: text()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    requestId: text().notNull(),
    prompt: text().notNull(),
    base: text(),
    revision: integer().notNull(),
    scenario: text().notNull(),
    state: text().notNull(),
    mode: text().notNull().default("model"),
    timeline: text().notNull().default("[]"),
    attempt: integer().notNull(),
    candidate: text(),
    artifact: text(),
    summary: text(),
    checks: text().notNull().default("[]"),
    problem: text(),
    tokens: integer().notNull().default(0),
    created: integer().notNull(),
    updated: integer().notNull(),
  },
  (t) => [
    uniqueIndex("run_request").on(t.project, t.requestId),
    index("run_history").on(t.project, t.created),
  ],
);

export const versions = sqliteTable(
  "versions",
  {
    id: text().primaryKey(),
    project: text()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    runId: text().notNull().unique(),
    parent: text(),
    seq: integer().notNull(),
    code: text().notNull(),
    scenario: text().notNull(),
    summary: text().notNull(),
    created: integer().notNull(),
  },
  (t) => [uniqueIndex("version_sequence").on(t.project, t.seq)],
);

export const shares = sqliteTable("shares", {
  id: text().primaryKey(),
  project: text()
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: "cascade" }),
  version: text()
    .notNull()
    .references(() => versions.id, { onDelete: "cascade" }),
  created: integer().notNull(),
});

export const quota = sqliteTable("quota", {
  scope: text().primaryKey(),
  used: integer().notNull(),
});
