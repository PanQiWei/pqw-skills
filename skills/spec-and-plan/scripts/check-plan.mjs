#!/usr/bin/env node
// 核 plan、spec 与交接信息包的骨架是否仍合模板。逻辑在 lib/check-plan.mjs，本文件只是命令面。
// 退出 0 结构合模板；1 有缺陷（逐条列出「文件:行 缺陷」）；2 用法错误或读不到文件。
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { checkFiles, formatDefects, hintFiles, ledgerRows, staleLedger, STDIN } from "./lib/check-plan.mjs";

const USAGE = `用法：check-plan.mjs [--plan <plan.md>] [--spec <spec.md>] [--handoff <交接信息包>] [--now <UTC 时刻>] [--format json]
      check-plan.mjs --plan <plan.md> --ledger [--repo <目录>] [--format json]
按 spec-and-plan 的模板核结构：必需的节在且顺序对、进度行、预计收尾行与处置行格式对、切片表与文档维护表表头齐、维护表「最近更新」是 UTC 时刻或「未…」、子代理表的状态以状态词开头、状态是已合回或已结束的行写了 token（子代理表没有 token 一列的旧模板只给提示；按表头名取列）、每个切片有「交付这片的意义」「开工包」「收口」、收口有「做好一轮」与「改动成员的合入检查」、未收口且开工包已填的切片写齐开工包的思维模型栏（进度总览没有「思维模型：」一行的旧模板只给提示；这一行少了模板列的技能名也只给提示）、预计收尾晚于人的验收窗口时有截程交付或人说「按一程做」的处置（旧模板写了「分程建议」也算；没有「人的验收窗口」一行的旧模板只给提示；切片写「人怎么验：无」给提示）、处置编号连续、没有晚于时钟的时刻（预计收尾与人的验收窗口除外）；spec 的「责任分级」有重点行，重点行带反引号括起的路径，每条验收写明经过的成员且都在责任分级里（或写明按范围验收）。缺陷按「文件:行 缺什么」列出，整节缺失取不到行时只写文件。
交接信息包按 pass-the-baton 的模板核：抬头、各节在且顺序对、边界带责任分级表、起点一行带提交号、四问四条都有答案；「起点与风险」有预计收尾一行的新模板另核切片大纲一节与表头、人的验收窗口与预计收尾的格式，预计收尾晚于人回来的时刻时「已定事项」要有人说按一程做的一行（没有预计收尾一行的旧模板只给提示；切片大纲里人怎么验写无给提示）。
plan 有「证据账」一节的新模板另核：证据账表头、第 0 片（或「第 0 片：不需要：<理由>」一行）、未收口且开工包已填的切片写齐「先建的检查」「影响面慢测」；与 --spec 同给时，spec 的每条验收在证据账里有一行。交接信息包有「会晚翻车的假设」一行的新模板另核假设表与验收标准每条的「检查：」「基线：」。没有这两处的旧模板只给提示。
只核结构，不核内容好坏。

--ledger 不核结构，只列证据账里要重跑的行：没有记录、没写依赖的路径、记录的提交找不到、依赖的路径在记录之后改了或新加了文件（含没提交的改动）。有要重跑的退出 1，都新鲜退出 0，plan 没有证据账说一句并退出 0。

  --plan <路径>       交付计划；与 --handoff 至少给一个
  --spec <路径>       实施规格；给了就一起核
  --handoff <路径>    交接信息包；交付会话开工时单给它核。写 - 从标准输入读，例如接上取工单正文的命令
  --now <UTC 时刻>    把它当作检查时的时钟，缺省取当前时刻；回放旧 plan 与测试用
  --format json       打印 { ok, defects: [{ file, line, message }], hints: [{ file, line, message }] }；--ledger 时打印 { ok, ledger, stale: [{ id, line, kind, reason, files }] }，kind 是 unrecorded、no-paths、missing-commit 或 changed
  --ledger            只列证据账里要重跑的行，要 --plan
  --repo <目录>       --ledger 在哪个 Git 仓库里看改动，缺省是 plan 所在目录

路径写 - 时从标准输入读，缺陷里的文件名记「标准输入」；只有一个参数能这样写。
提示不算缺陷，不改退出码。退出 0 合模板；1 有缺陷；2 用法错误或读不到文件。`;

/** 解析参数；错误时打印原因与用法并退出 2。 */
function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { console.log(USAGE); process.exit(0); }
    if (a === "--ledger") { opts.ledger = true; continue; }
    if (!["--plan", "--spec", "--handoff", "--format", "--now", "--repo"].includes(a)) usageError(`未知参数 ${a}`);
    if (i + 1 >= argv.length) usageError(`${a} 缺少值`);
    opts[a.slice(2)] = argv[++i];
  }
  if (opts.ledger && (!opts.plan || opts.plan === STDIN)) usageError("--ledger 要 --plan <文件>");
  if (!opts.plan && !opts.handoff) usageError("未提供：--plan 或 --handoff");
  if ([opts.plan, opts.spec, opts.handoff].filter((p) => p === STDIN).length > 1) usageError("只有一个参数能用 - 从标准输入读");
  return { ...opts, now: parseNow(opts.now) };
}
/** --now 读成毫秒；没给返回 undefined，由核对器取当前时刻。 */
const parseNow = (text) => {
  if (text === undefined) return undefined;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) usageError(`--now 不是时刻：${text}`);
  return ms;
};
const usageError = (message) => { console.error(message); console.error(USAGE); process.exit(2); };
const opts = parseArgs(process.argv.slice(2));

/** 读文件，- 读标准输入；同一路径只读一次，标准输入读不了第二遍。读不到退出 2。 */
const cache = new Map();
const read = (p) => {
  if (!cache.has(p)) {
    try { cache.set(p, readFileSync(p === STDIN ? 0 : resolve(p), "utf8")); } catch { console.error(`读不到：${p === STDIN ? "标准输入" : p}`); process.exit(2); }
  }
  return cache.get(p);
};

/** 记录的提交之后，这些路径下改了或新加的文件：已跟踪的与工作树比，没跟踪的列出来。提交不存在返回 { missing: true }。 */
const changedSince = (repo) => (commit, paths) => {
  const git = (...args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (git("cat-file", "-e", `${commit}^{commit}`).status !== 0) return { missing: true };
  const lines = (r) => r.stdout.split("\n").filter(Boolean);
  const files = [...lines(git("diff", "--name-only", commit, "--", ...paths)), ...lines(git("ls-files", "--others", "--exclude-standard", "--", ...paths))];
  return { files: [...new Set(files)].sort() };
};

if (opts.ledger) {
  const rows = ledgerRows(read(opts.plan));
  const stale = rows ? staleLedger(rows, changedSince(resolve(opts.repo ?? dirname(resolve(opts.plan))))) : [];
  if (opts.format === "json") console.log(JSON.stringify({ ok: stale.length === 0, ledger: rows !== null, stale: stale.map(({ id, line, kind, reason, files }) => ({ id, line, kind, reason, files })) }, null, 2));
  else if (!rows) console.log("plan 没有「## 证据账」，不核");
  else console.log([...stale.map((r) => `${opts.plan}:${r.line} ${r.id} ${r.reason}`), stale.length ? `证据账：${stale.length} 行要重跑` : `证据账：${rows.length} 行都还新鲜`].join("\n"));
  process.exit(stale.length ? 1 : 0);
}

const defects = checkFiles(opts, read);
const hints = hintFiles(opts, read);
if (opts.format === "json") console.log(JSON.stringify({ ok: defects.length === 0, defects, hints }, null, 2));
else console.log(formatDefects(defects, hints));
process.exit(defects.length === 0 ? 0 : 1);
