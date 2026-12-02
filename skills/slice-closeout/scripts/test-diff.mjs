#!/usr/bin/env node
// 测试报告的差：命令面。逻辑在 lib/test-diff.mjs。退出 0 正常；1 有新增的红；2 用法错误或读不到报告。
import { readFileSync } from "node:fs";
import { parseArgs } from "./lib/core.mjs";
import { readReport, diffFailures, overlapping, flaky, formatDiff, formatOverlap, formatFlaky } from "./lib/test-diff.mjs";

const USAGE = `用法：
  test-diff.mjs --base <报告> --head <报告> [--format json]   失败集合的差：新增的红、仍红、已修
  test-diff.mjs --head <报告> --overlap <用例文件>           和这个文件同时在跑的文件
  test-diff.mjs --head <报告,报告,...> --flaky               几份报告里时红时绿的用例

报告是 vitest 的 JSON 报告（--reporter=json --outputFile=<路径>）。两棵树的文件名按仓库一级的目录（apps、packages 等）对齐，
没有就从最后一个测试或源码目录起；对不上时用 --strip-base、--strip-head 给出各自要去掉的路径前缀。
只报事实：哪些红是新增的、谁和谁同时在跑、哪些时红时绿。原因按机理去读，不归给负载。

退出 0 正常；1 有新增的红；2 用法错误或读不到报告。`;

const { opts, error } = parseArgs(process.argv.slice(2), { base: "value", head: "value", overlap: "value", flaky: "flag", format: "value", "strip-base": "value", "strip-head": "value" });
if (error) { console.error(error); console.error(USAGE); process.exit(2); }
if (opts.help) { console.log(USAGE); process.exit(0); }

const fail = (message) => { console.error(message); process.exit(2); };
const load = (path, strip) => {
  try { return readReport(JSON.parse(readFileSync(path, "utf8")), strip); }
  catch (e) { return fail(`读不了报告 ${path}：${e.message}`); }
};
const heads = (opts.head ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (!heads.length) fail(`缺 --head\n${USAGE}`);

if (opts.overlap) {
  if (heads.length !== 1) fail("--overlap 只读一份 --head");
  try { console.log(formatOverlap(opts.overlap, overlapping(load(heads[0], opts["strip-head"]), opts.overlap))); }
  catch (e) { fail(e.message); }
  process.exit(0);
}
if (opts.flaky) {
  console.log(formatFlaky(flaky(heads.map((h) => load(h, opts["strip-head"])))));
  process.exit(0);
}
if (!opts.base || heads.length !== 1) fail(`差集要一份 --base 与一份 --head\n${USAGE}`);
const diff = diffFailures(load(opts.base, opts["strip-base"]), load(heads[0], opts["strip-head"]));
if (opts.format === "json") console.log(JSON.stringify({ kind: "pqw-test-diff", ...diff }, null, 2));
else console.log(formatDiff(diff));
process.exit(diff.added.length ? 1 : 0);
