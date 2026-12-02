// test-diff：两份测试报告的失败集合做差（新增、仍红、已修）；按起止时刻算同时在跑的用例文件；几份同一头的报告里时红时绿的。
import { test } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { dispose } from "./fixture.mjs";
import { readReport, diffFailures, overlapping, flaky } from "../skills/slice-closeout/scripts/lib/test-diff.mjs";

const SCRIPT = new URL("../skills/slice-closeout/scripts/test-diff.mjs", import.meta.url).pathname;

/** 一份 vitest JSON 报告：files 是 [路径, 开始, 结束, { 用例名: 状态 }]；没有用例的文件当作整个文件没加载起来。 */
const report = (root, files) => ({
  testResults: files.map(([path, start, end, cases]) => ({
    name: join(root, path),
    startTime: start,
    endTime: end,
    status: Object.values(cases).includes("failed") || Object.keys(cases).length === 0 ? "failed" : "passed",
    assertionResults: Object.entries(cases).map(([fullName, status]) => ({ fullName, status })),
  })),
});

const BASE = report("/repo-base/app", [
  ["tests/a.spec.ts", 0, 10, { "a one": "failed", "a two": "passed" }],
  ["tests/b.spec.ts", 0, 10, { "b one": "failed" }],
  ["tests/c.spec.ts", 0, 10, { "c one": "passed" }],
]);
const HEAD = report("/repo-head/app", [
  ["tests/a.spec.ts", 0, 5, { "a one": "failed", "a two": "failed" }],
  ["tests/b.spec.ts", 3, 8, { "b one": "passed" }],
  ["tests/c.spec.ts", 8, 12, { "c one": "passed" }],
  ["tests/d.spec.ts", 20, 30, {}],
]);

test("差集：同一批用例在两棵不同根的树上，按共同目录之下的相对路径对齐；新增、仍红、已修各自排序", () => {
  const got = diffFailures(readReport(BASE), readReport(HEAD));
  assert.deepEqual(got.added, ["tests/a.spec.ts › a two", "tests/d.spec.ts › （整个文件没有跑起来）"]);
  assert.deepEqual(got.still, ["tests/a.spec.ts › a one"]);
  assert.deepEqual(got.fixed, ["tests/b.spec.ts › b one"]);
});

test("同时在跑：起止时刻有重叠的文件，不含自己；首尾相接不算重叠", () => {
  const head = readReport(HEAD);
  assert.deepEqual(overlapping(head, "tests/b.spec.ts"), ["tests/a.spec.ts"]);
  assert.deepEqual(overlapping(head, "tests/c.spec.ts"), []);
  assert.throws(() => overlapping(head, "tests/x.spec.ts"), /报告里没有 tests\/x\.spec\.ts/);
});

test("时红时绿：同一个头的几份报告里有红有绿的用例；只报事实，不下负载的结论", () => {
  const again = report("/repo-head2/app", [["tests/a.spec.ts", 0, 5, { "a one": "failed", "a two": "passed" }], ["tests/b.spec.ts", 0, 5, { "b one": "passed" }]]);
  assert.deepEqual(flaky([readReport(HEAD), readReport(again)]), [{ test: "tests/a.spec.ts › a two", failed: 1, runs: 2 }]);
});

test("命令面：没有新增的红退出 0；有新增的退出 1 并列出三栏；--format json 结构稳定；缺参数或读不到退出 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "pqw-test-diff-"));
  try {
    writeFileSync(join(dir, "base.json"), JSON.stringify(BASE));
    writeFileSync(join(dir, "head.json"), JSON.stringify(HEAD));
    writeFileSync(join(dir, "same.json"), JSON.stringify(BASE));
    const run = (...args) => spawnSync("node", [SCRIPT, ...args], { encoding: "utf8" });
    const clean = run("--base", join(dir, "base.json"), "--head", join(dir, "same.json"));
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /新增的红：0/);
    const red = run("--base", join(dir, "base.json"), "--head", join(dir, "head.json"));
    assert.equal(red.status, 1);
    assert.match(red.stdout, /新增的红：2[\s\S]*tests\/a\.spec\.ts › a two[\s\S]*仍红：1[\s\S]*已修：1/);
    assert.doesNotMatch(red.stdout, /负载/);
    const json = JSON.parse(run("--base", join(dir, "base.json"), "--head", join(dir, "head.json"), "--format", "json").stdout);
    assert.deepEqual(Object.keys(json), ["kind", "added", "still", "fixed"]);
    const ov = run("--head", join(dir, "head.json"), "--overlap", "tests/b.spec.ts");
    assert.equal(ov.status, 0);
    assert.match(ov.stdout, /tests\/a\.spec\.ts/);
    const fl = run("--head", `${join(dir, "head.json")},${join(dir, "base.json")}`, "--flaky");
    assert.equal(fl.status, 0);
    assert.match(fl.stdout, /tests\/b\.spec\.ts › b one：2 次里红 1 次/);
    assert.equal(run("--base", join(dir, "base.json")).status, 2);
    assert.equal(run("--base", join(dir, "nope.json"), "--head", join(dir, "head.json")).status, 2);
  } finally { dispose(dir); }
});
