import type { AppCode, Check } from "./preview";
export type Scenario = "requests-v1" | "requests-v2" | "generic";
export type Project = {
  id: string;
  title: string;
  current: string | null;
  revision: number;
  updated: number;
};
export type Version = {
  id: string;
  seq: number;
  summary: string;
  created: number;
  parent: string | null;
  scenario: Scenario;
  runId: string;
};
export type Finding = Check & {
  schemaVersion: 1;
  artifactId: string;
  attempt: number;
  runId: string;
  evidenceRefs: string[];
};
export type Trace = { at: number; label: string; note?: string; key?: string; failed?: boolean };
export type Choice = {
  id: string;
  label: string;
  title: string;
  summary: string;
  code?: AppCode;
  tokens: number;
  ms: number;
  error?: string;
};
export type Run = {
  mode?: "model" | "manual" | "race" | "merge" | "remix";
  timeline?: Trace[];
  choices?: Choice[];
  recipes?: import("./studio-bridge").Recipe[];
  id: string;
  project: string;
  prompt: string;
  base: string | null;
  state: "generating" | "checking" | "ready" | "failed";
  attempt: number;
  artifact: string | null;
  summary: string | null;
  problem: string | null;
  checks: Finding[];
  tokens: number;
  created: number;
  updated: number;
  scenario: Scenario;
  code?: AppCode;
};
export type Detail = {
  recipes?: import("./studio-bridge").Recipe[];
  project: Project;
  versions: Version[];
  runs: Run[];
  code: AppCode | null;
};
