import type { AppCode, Check } from "./preview";
import type { Version } from "./types";
import type { Recipe, Step } from "./studio-bridge";
import { sourceFiles, projectFiles } from "./project-files.ts";

export type Line = { text: string; left?: number; right?: number };
const split = (s: string) => (s ? s.replace(/\r\n/g, "\n").split("\n") : []);

// Keep equal margins even when an unusually long file exceeds the LCS budget.
// In that case the middle is a full replacement. Neither side drops content.
export function diffLines(before: string, after: string): Line[] {
  const a = split(before),
    b = split(after);
  const rows: Line[] = [];
  let i = 0,
    j = 0,
    endA = a.length,
    endB = b.length;
  const keep = () => rows.push({ text: a[i], left: ++i, right: ++j });
  const drop = () => rows.push({ text: a[i], left: ++i });
  const add = () => rows.push({ text: b[j], right: ++j });
  while (i < endA && j < endB && a[i] === b[j]) keep();
  while (i < endA && j < endB && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const off = i,
    stride = endB - off + 1,
    count = stride * (endA - off + 1);
  if (count <= 1_500_000 && i < endA && j < endB) {
    const lcs = new Uint16Array(count);
    for (let r = endA - 1; r >= off; r--) {
      for (let c = endB - 1; c >= off; c--) {
        const k = (r - off) * stride + c - off;
        lcs[k] = a[r] === b[c] ? 1 + lcs[k + stride + 1] : Math.max(lcs[k + 1], lcs[k + stride]);
      }
    }
    while (i < endA && j < endB) {
      const k = (i - off) * stride + j - off;
      if (a[i] === b[j]) keep();
      else if (lcs[k + stride] >= lcs[k + 1]) drop();
      else add();
    }
  }
  while (i < endA) drop();
  while (j < endB) add();
  while (i < a.length) keep();
  return rows;
}

export type ProjectNode = { name: string; path: string; children?: ProjectNode[] };

// Only the display tree is sorted. The stored snapshot and ZIP metadata keep
// their original order, and identical leaf names stay distinct by full path.
export function fileTree(paths: string[]): ProjectNode[] {
  const root: ProjectNode[] = [];
  for (const path of [...paths].sort()) {
    const segments = path.split("/");
    let siblings = root;
    let prefix = "";
    for (const folder of segments.slice(0, -1)) {
      prefix += folder + "/";
      let node = siblings.find((entry) => entry.path === prefix);
      if (!node) {
        node = { name: folder, path: prefix, children: [] };
        const i = siblings.findIndex((entry) => !entry.children);
        siblings.splice(i < 0 ? siblings.length : i, 0, node);
      }
      siblings = node.children!;
    }
    siblings.push({ path, name: segments.at(-1)! });
  }
  return root;
}

export function changes(before: AppCode, after: AppCode) {
  const left = { ...sourceFiles(before) };
  const right = { ...sourceFiles(after) };
  const wasReact = !!(before.react || before.files);
  const isReact = !!(after.react || after.files);
  if (wasReact !== isReact) {
    // Preserve the CSS comparison when a legacy page becomes a React project.
    const legacy = wasReact ? right : left;
    legacy["src/styles.css"] = legacy.css;
    delete legacy.css;
  } else if (isReact) {
    // A new package import changes the exported manifest as well as the code.
    const a = projectFiles(before)["package.json"];
    const b = projectFiles(after)["package.json"];
    if (a !== b) {
      left["package.json"] = a;
      right["package.json"] = b;
    }
  }
  const paths = new Set([...Object.keys(left), ...Object.keys(right)]);
  return Array.from(paths, (file) => {
    const rows = diffLines(left[file] ?? "", right[file] ?? "");
    return {
      file,
      kind: !Object.hasOwn(left, file) ? "added" : !Object.hasOwn(right, file) ? "deleted" : "existing",
      rows,
      added: rows.filter((r) => !r.left).length,
      removed: rows.filter((r) => !r.right).length,
    };
  });
}

type Branch = { version: Version; depth: number; last: boolean; rails: number[]; fork: boolean };
export function versionTree(versions: Version[]): Branch[] {
  const children = new Map<string | null, Version[]>();
  const ids = new Set(versions.map((v) => v.id));
  for (const v of [...versions].sort((a, b) => a.seq - b.seq)) {
    const parent = v.parent && ids.has(v.parent) ? v.parent : null;
    const list = children.get(parent) ?? [];
    list.push(v);
    children.set(parent, list);
  }
  const result: Branch[] = [];
  // Linear edits share a lane. Forks open a new one, with a rail spanning siblings.
  function visit(id: string | null, depth: number, rails: number[]) {
    const list = children.get(id) ?? [];
    const fork = !!id && list.length > 1;
    const lane = depth + Number(fork);
    list.forEach((version, i) => {
      const last = i === list.length - 1;
      result.push({ version, depth: lane, last, rails, fork });
      visit(version.id, lane, fork && !last ? [...rails, depth] : rails);
    });
  }
  visit(null, 0, []);
  return result;
}

type LogEntry = { at: string; service: string; requestId: string; status: number; ms: number };
const entry = (second: number, requestId: string, status: number, service = "checkout"): LogEntry => ({
  at: "2026-05-03T09:00:0" + second + "Z",
  service,
  requestId,
  status,
  ms: 100 + second,
});
const events = [
  entry(1, "X", 503),
  entry(2, "Y", 200),
  entry(3, "X", 200),
  entry(4, "Z", 201, "catalog"),
];
export const probes = [
  { name: "倒序日志", rows: [...events].reverse() },
  { name: "正序日志", rows: events },
  {
    name: "跨服务同名",
    rows: [entry(1, "K", 503), entry(2, "K", 201, "catalog"), entry(3, "N", 200)],
  },
  { name: "相同时间", rows: [entry(1, "Q", 204), entry(1, "Q", 502), entry(2, "W", 200)] },
  {
    name: "状态码边界",
    rows: [entry(1, "Z", 499), entry(2, "P", 500), entry(3, "V", 599), entry(4, "F", 600)],
  },
];

// A row survives exactly when no newer event (or later tie) supersedes it.
export function expectedRate(rows: LogEntry[]) {
  const latest = rows.filter(
    (item, i) =>
      !rows.some(
        (r, j) =>
          r.service === item.service &&
          r.requestId === item.requestId &&
          (r.at > item.at || (r.at === item.at && j > i)),
      ),
  );
  if (!latest.length) return "—";
  const failures = latest.filter((r) => r.status >= 500 && r.status <= 599);
  return ((100 * failures.length) / latest.length).toFixed(1) + "%";
}
const target = (id: string, label: string) => ({ selector: '[data-testid="' + id + '"]', label });
function loadSteps(rows: LogEntry[]): Step[] {
  return [
    { kind: "input", target: target("logs", "日志"), value: JSON.stringify(rows) },
    { kind: "click", target: target("apply", "应用日志") },
  ];
}
const dedup: Step = { kind: "check", target: target("dedup", "开启去重"), checked: true };
const rate = target("rate", "5xx 失败率");
export function rateCase(rows: LogEntry[]): Recipe {
  const steps = loadSteps(rows);
  // Empty lists can disable the toggle, so enable it before pasting [].
  return {
    id: "log-rate",
    name: "全部服务去重",
    steps: rows.length ? [...steps, dedup] : [dedup, ...steps],
    assertion: { target: rate, expected: expectedRate(rows) },
  };
}
export function commonCases(a: Version, b: Version, pair: AppCode[]): Recipe[] {
  const coffee =
    pair.length === 2 &&
    pair.every((c) => {
      const source = Object.entries(sourceFiles(c))
        .filter(([file]) => file === "html" || /\.jsx?$/.test(file))
        .map(([, content]) => content)
        .join("\n");
      return ["plus", "coupon", "total", "subtotal", "discount"].every((key) =>
        new RegExp(`data-testid\\s*=\\s*["']${key}["']`).test(source),
      );
    });
  if (coffee)
    return [
      {
        id: "sample-coffee",
        name: "示例 · 两杯用券 ¥40",
        steps: [
          { kind: "click", target: target("plus", "增加一杯") },
          { kind: "click", target: target("coupon", "使用优惠券") },
        ],
        assertion: { target: target("total", "应付"), expected: "¥40" },
      },
    ];
  if (!a.scenario.startsWith("requests-") || !b.scenario.startsWith("requests-")) return [];
  const cases: Recipe[] = [
    {
      id: "log-filter",
      name: "筛选 checkout",
      steps: [
        ...loadSteps(events),
        { kind: "select", target: target("service", "服务"), value: "checkout" },
      ],
      assertion: { target: rate, expected: "33.3%" },
    },
  ];
  if (a.scenario === "requests-v2" && b.scenario === "requests-v2") {
    cases.push({ ...rateCase(probes[0].rows), name: "倒序日志去重" });
  }
  return cases;
}
export type Trial = {
  phase: "变换" | "缩减";
  name: string;
  rows: LogEntry[];
  check: Check;
};
export type SearchResult = { trials: Trial[]; witness?: Trial; minimal: boolean };

export async function findCounterexample(
  run: (recipe: Recipe) => Promise<Check>,
  update: (trial: Trial) => void,
  signal: AbortSignal,
): Promise<SearchResult> {
  const trials: Trial[] = [];
  async function test(name: string, rows: LogEntry[], phase: Trial["phase"]) {
    signal.throwIfAborted();
    const recipe = rateCase(rows);
    const check = await run(recipe);
    signal.throwIfAborted();
    // A missing control or an interrupted run is not a rate mismatch.
    const actual = check.actual;
    const status =
      check.status === "unknown" || !actual || !/^([0-9]+(?:\.\d+)?%|—)$/.test(actual)
        ? "unknown"
        : actual === recipe.assertion.expected
          ? "pass"
          : "fail";
    const trial: Trial = {
      phase,
      name,
      rows,
      check: { ...check, status, expected: recipe.assertion.expected },
    };
    trials.push(trial);
    update(trial);
    return status === "fail" ? trial : null;
  }
  for (const { name, rows } of probes) {
    const seed = await test(name, rows, "变换");
    if (!seed) continue;
    // Seeds contain at most four rows. Enumerate all proper subsequences in
    // ascending cardinality, preserving input order, to certify the minimum.
    const sets = Array.from({ length: (1 << rows.length) - 1 }, (_, mask) =>
      rows.filter((_, i) => mask & (1 << i)),
    ).sort((a, b) => a.length - b.length);
    const minimal = (n: number) =>
      !trials.some((t) => t.phase === "缩减" && t.rows.length < n && t.check.status === "unknown");
    for (const subset of sets) {
      const witness = await test(name, subset, "缩减");
      if (witness) return { trials, witness, minimal: minimal(subset.length) };
    }
    return { trials, witness: seed, minimal: minimal(rows.length) };
  }
  return { trials, minimal: false };
}

// Isolated teaching control, never stored in a project. Uses the last array
// element for each key, intentionally ignoring timestamps.
export const teachingCode: AppCode = {
  html: '<h3>教学示范 · 按输入顺序覆盖</h3><textarea data-testid="logs">[]</textarea><button data-testid="apply">应用日志</button><label><input type="checkbox" data-testid="dedup"> 去重</label><p>5xx 失败率 <strong data-testid="rate">—</strong></p>',
  css: "body{padding:14px;font:15px/1.6 system-ui}textarea{display:block;width:96%;height:90px;margin-bottom:12px}button{margin-right:14px}strong{color:#c43830}",
  js: `const pick=id=>document.querySelector('[data-testid="'+id+'"]');
  let raw=[];
  function render(){
    const map=new Map();
    for(const row of raw)map.set(row.service+"/"+row.requestId,row);
    const rows=pick("dedup").checked?[...map.values()]:raw;
    const failed=rows.filter(r=>r.status>=500 && r.status<600);
    pick("rate").textContent=rows.length?(100*failed.length/rows.length).toFixed(1)+"%":"—";
  }
  pick("apply").onclick=()=>{raw=JSON.parse(pick("logs").value);render()};
  pick("dedup").onchange=render;`,
};
