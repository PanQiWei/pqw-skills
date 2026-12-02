// 测试报告的差：读 vitest 的 JSON 报告，算失败集合的差、同时在跑的文件、几份报告里时红时绿的用例。只读，纯 Node，无依赖。
// 用在三处：开工量基线之后对照、收口与合入前判新增的红、定位偶发的红时算当时谁和它同时在跑。只报事实，不下「负载」的结论。

/** 仓库一级的目录名：路径里第一次出现它们的地方之前，是这棵树自己的位置，两棵树不同。 */
const REPO_DIRS = ["apps", "packages", "tools", "skills", "libs", "services"];
/** 没有仓库一级的目录时，从最后一个测试或源码目录起算。 */
const TEST_DIRS = ["tests", "test", "__tests__", "spec", "src"];
/** 整个文件没有跑起来时（加载失败、语法错），它在失败集合里的名字。 */
export const WHOLE_FILE = "（整个文件没有跑起来）";

/** 一个用例文件在两棵树上都对得上的名字：给了 strip 就去掉这个前缀；否则从第一个仓库一级的目录起，没有就从最后一个测试或源码目录起。 */
export function keyOf(path, strip = null) {
  if (strip && path.startsWith(strip)) return path.slice(strip.length).replace(/^\/+/, "");
  const segs = path.split("/");
  let at = segs.findIndex((s) => REPO_DIRS.includes(s));
  if (at < 0) for (let i = segs.length - 2; i >= 0 && at < 0; i--) if (TEST_DIRS.includes(segs[i])) at = i;
  return at < 0 ? segs[segs.length - 1] : segs.slice(at).join("/");
}

/** 读一份报告：每个文件的起止时刻、红的与绿的用例。 */
export function readReport(json, strip = null) {
  const files = new Map();
  for (const r of json.testResults ?? []) {
    const key = keyOf(r.name, strip);
    const cases = r.assertionResults ?? [];
    const failed = cases.filter((c) => c.status === "failed").map((c) => c.fullName);
    const passed = cases.filter((c) => c.status === "passed").map((c) => c.fullName);
    if (cases.length === 0 && r.status === "failed") failed.push(WHOLE_FILE);
    files.set(key, { start: r.startTime ?? 0, end: r.endTime ?? 0, failed, passed });
  }
  return { files };
}

const names = (report, field) => new Set([...report.files].flatMap(([file, f]) => f[field].map((n) => `${file} › ${n}`)));
const sorted = (set) => [...set].sort();

/** 失败集合的差：新增的红（头上红、基线上不红），仍红（两边都红），已修（基线上红、头上不红）。 */
export function diffFailures(base, head) {
  const b = names(base, "failed");
  const h = names(head, "failed");
  return {
    added: sorted([...h].filter((n) => !b.has(n))),
    still: sorted([...h].filter((n) => b.has(n))),
    fixed: sorted([...b].filter((n) => !h.has(n))),
  };
}

/** 和这个文件同时在跑的文件：起止时刻有重叠，首尾相接不算。 */
export function overlapping(report, key) {
  const target = report.files.get(key);
  if (!target) throw new Error(`报告里没有 ${key}：文件名按 keyOf 的规则算，或用 --strip-head 给出前缀`);
  return [...report.files].filter(([k, f]) => k !== key && f.start < target.end && target.start < f.end).map(([k]) => k).sort();
}

/** 几份报告里时红时绿的用例：在出现它的报告里有红有绿。只数次数，不解释原因。 */
export function flaky(reports) {
  const tally = new Map();
  for (const r of reports) {
    for (const [file, f] of r.files) {
      for (const [list, red] of [[f.failed, 1], [f.passed, 0]]) {
        for (const n of list) {
          const key = `${file} › ${n}`;
          const t = tally.get(key) ?? { failed: 0, runs: 0 };
          tally.set(key, { failed: t.failed + red, runs: t.runs + 1 });
        }
      }
    }
  }
  return [...tally].filter(([, t]) => t.failed > 0 && t.failed < t.runs).map(([test, t]) => ({ test, ...t })).sort((a, b) => a.test.localeCompare(b.test));
}

const section = (title, items) => [`${title}：${items.length}`, ...items.map((i) => `  - ${i}`)].join("\n");

export const formatDiff = (d) => [section("新增的红", d.added), section("仍红", d.still), section("已修", d.fixed)].join("\n");
export const formatOverlap = (key, list) => section(`和 ${key} 同时在跑的`, list);
export const formatFlaky = (list) => section("时红时绿", list.map((f) => `${f.test}：${f.runs} 次里红 ${f.failed} 次`));
