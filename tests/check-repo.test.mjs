// check-repo：圈外的问题只有一处正文；上下文地图的每一格兑现。在仓库的副本上改坏一处再跑，只看这一类检查报没报；别的检查依赖本机外部技能，不在这里断言。
import { test } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { REPO_ROOT, dispose } from "./fixture.mjs";

const SKIP = new Set([".git", "node_modules", "coverage", "tmp"]);
const CHECK = "[圈外的问题只有一处正文]";
const ENTRY = "skills/single-session-dev-flow/SKILL.md";

/** 仓库副本：不带 Git、依赖与过程目录。 */
const copyRepo = () => {
  const dir = mkdtempSync(join(tmpdir(), "pqw-check-repo-"));
  cpSync(REPO_ROOT, dir, { recursive: true, filter: (src) => !SKIP.has(src.slice(REPO_ROOT.length).split("/")[0]) });
  return dir;
};
const run = (dir) => spawnSync("node", [join(dir, "scripts/check-repo.mjs")], { encoding: "utf8" }).stdout;
/** 这一类检查报出的条目。 */
const reported = (stdout, check = CHECK) => {
  const lines = stdout.split("\n");
  const at = lines.findIndex((l) => l.startsWith(check));
  if (at < 0) return [];
  const end = lines.findIndex((l, i) => i > at && !l.startsWith("  - "));
  return lines.slice(at + 1, end < 0 ? undefined : end).map((l) => l.slice(4));
};
const edit = (dir, file, from, to) => {
  const text = readFileSync(join(dir, file), "utf8");
  assert.ok(text.includes(from), `${file} 里没有「${from}」`);
  writeFileSync(join(dir, file), text.replace(from, to));
};

test("圈外的问题：仓库本身不报；别处提到「圈外发现」或「圈外的问题」却没链到入口那一节的行逐行报；带链接的、标题行与进度总览的「圈外发现：」行不报", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(reported(run(dir)), []);
    appendFileSync(join(dir, "skills/cleanup/SKILL.md"), "\n碰到圈外的问题记一行。\n\n本程的圈外发现交给人。\n\n圈外发现按入口[圈外的问题](../single-session-dev-flow/SKILL.md#圈外的问题)记。\n\n## 圈外发现\n\n### 圈外的问题\n\n圈外发现：2 条，挡住验收 1 条\n\n- 圈外发现：写在列表里的不是进度行\n");
    const lines = readFileSync(join(dir, "skills/cleanup/SKILL.md"), "utf8").split("\n");
    const at = (needle) => lines.findIndex((l) => l.startsWith(needle)) + 1;
    assert.deepEqual(reported(run(dir)), [
      `skills/cleanup/SKILL.md:${at("碰到圈外的问题")} 提到圈外的问题却没有链到入口那一节`,
      `skills/cleanup/SKILL.md:${at("本程的圈外发现")} 提到圈外的问题却没有链到入口那一节`,
      `skills/cleanup/SKILL.md:${at("- 圈外发现：写在列表里")} 提到圈外的问题却没有链到入口那一节`,
    ]);
  } finally { dispose(dir); }
});

test("圈外的问题：入口那一节缺失，或节里没有那张表，各报一处", () => {
  const dir = copyRepo();
  try {
    edit(dir, ENTRY, "\n## 圈外的问题\n", "\n## 别的问题\n");
    assert.deepEqual(reported(run(dir)), [`${ENTRY} 缺「## 圈外的问题」一节`]);
    edit(dir, ENTRY, "\n## 别的问题\n", "\n## 圈外的问题\n");
    edit(dir, ENTRY, "| 它在哪 | 处置 |", "| 位置 | 做法 |");
    assert.deepEqual(reported(run(dir)), [`${ENTRY} 的「## 圈外的问题」缺表「| 它在哪 | 处置 |」`]);
  } finally { dispose(dir); }
});

const MAP = "[上下文地图]";
const HOOK = "先答三问：应然、实然、差异。做法加载技能 `think-ought-vs-is`。";
const mapReported = (dir) => reported(run(dir), MAP);

test("上下文地图：仓库本身不报；删掉一处指路行或一个模板空位，报出是哪一格、哪个文件、缺什么", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(mapReported(dir), []);
    const closeout = "skills/slice-closeout/SKILL.md";
    writeFileSync(join(dir, closeout), readFileSync(join(dir, closeout), "utf8").replaceAll(HOOK, ""));
    assert.deepEqual(mapReported(dir), [`11 切片收口 × think-ought-vs-is：${closeout} 缺指路行「${HOOK}」`]);
    edit(dir, "skills/context-pack/slice-kickoff-template.md", "  - 实然：", "  - 现状：");
    assert.deepEqual(mapReported(dir).slice(0, 1), ["8 切片开工包 × think-ought-vs-is：skills/context-pack/slice-kickoff-template.md 缺空位「  - 实然：」"]);
  } finally { dispose(dir); }
});

test("上下文地图：别处一行里同时出现模型的两个标志词却没点技能名，报复述；点了技能名的、指向写代码的四条的不报", () => {
  const dir = copyRepo();
  try {
    appendFileSync(join(dir, "skills/cleanup/SKILL.md"), "\n先写应然，再看实然，从差异做事。\n\n应然与实然的做法见 `think-ought-vs-is`。\n\n- 应然：只有一个标志词的空位\n\n做对之后留一轮做好一轮。\n\n做对与做好一轮见[写代码的四条](../single-session-dev-flow/SKILL.md#写代码的四条)。\n");
    const lines = readFileSync(join(dir, "skills/cleanup/SKILL.md"), "utf8").split("\n");
    assert.deepEqual(mapReported(dir), [
      `skills/cleanup/SKILL.md:${lines.indexOf("先写应然，再看实然，从差异做事。") + 1} 复述了「应然与实然」却没有点技能名 \`think-ought-vs-is\``,
      `skills/cleanup/SKILL.md:${lines.indexOf("做对之后留一轮做好一轮。") + 1} 复述了「先做对，再做好」却没有点技能名 \`think-right-then-well\``,
    ]);
  } finally { dispose(dir); }
});

test("上下文地图：思维模型技能的骨架，description 领头、正文行数、固定的节各报一处", () => {
  const dir = copyRepo();
  const skill = "skills/think-ought-vs-is/SKILL.md";
  try {
    edit(dir, skill, "description: 思维模型：", "description: 横切技能：");
    edit(dir, skill, "\n## 写在哪\n", "\n## 放哪\n");
    appendFileSync(join(dir, skill), "\n多出来的一行\n".repeat(30));
    const got = mapReported(dir);
    assert.equal(got.length, 3);
    assert.equal(got[0], `${skill} 的 description 不以「思维模型：」领头`);
    assert.match(got[1], new RegExp(`^${skill} 正文 \\d+ 行，超过 50 行：细节挪到展开页$`));
    assert.equal(got[2], `${skill} 缺「## 写在哪」一节`);
  } finally { dispose(dir); }
});

/** 按 JSON 改地图：change 拿到解析后的对象和按行名找格的函数，就地改。 */
const editMap = (dir, change) => {
  const path = join(dir, "design/context-map.json");
  const map = JSON.parse(readFileSync(path, "utf8"));
  change(map, (row, skill) => map.rows.find((r) => r.row === row).cells[skill]);
  writeFileSync(path, JSON.stringify(map, null, 2));
};

test("上下文地图：skills 下多出一个不在地图里的 think- 技能，或格子的 kind 写错，各报一处", () => {
  const dir = copyRepo();
  try {
    cpSync(join(dir, "skills/think-ought-vs-is"), join(dir, "skills/think-extra"), { recursive: true });
    assert.ok(mapReported(dir).includes("skills/think-extra 不在 design/context-map.json 的 models 里"));
    editMap(dir, (_, cell) => { cell("11 切片收口", "think-ought-vs-is").kind = "链"; });
    assert.ok(mapReported(dir).includes("11 切片收口 × think-ought-vs-is：kind「链」不是 主、行、空 之一"));
  } finally { dispose(dir); }
});

test("上下文地图：README 的矩阵表照地图生成，地图改了一格而 README 没跟上，报缺的那一行", () => {
  const dir = copyRepo();
  try {
    editMap(dir, (_, cell) => { cell("12 汇报", "think-ought-vs-is").kind = "行"; });
    const got = mapReported(dir);
    assert.ok(got.includes("README.md 的思维模型矩阵缺一行「| 12 汇报 |  | 行 |  |  |  |  |  |  | 行 |  |」：照 design/context-map.json 改"), got.join("\n"));
  } finally { dispose(dir); }
});

test("上下文地图：entries 里的入口少点一个模型，报是哪个入口、哪个模型", () => {
  const dir = copyRepo();
  try {
    const teach = "skills/teach-pqw-skills/SKILL.md";
    assert.ok(readFileSync(join(dir, teach), "utf8").includes("think-evidence"));
    writeFileSync(join(dir, teach), readFileSync(join(dir, teach), "utf8").replaceAll("think-evidence", "那个模型"));
    assert.deepEqual(mapReported(dir), [`${teach} 没有点到 think-evidence：从这个入口走不到这个思维模型`]);
  } finally { dispose(dir); }
});

const CANDID_HOOK = "看到人这一侧的风险就说一次：提醒、依据、建议、选择。做法加载技能 `candid-friend`。";

test("上下文地图：流程轴上的横切技能，删掉一处指路行或一个模板空位，报出是哪一格、哪个文件、缺什么", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(mapReported(dir), []);
    writeFileSync(join(dir, ENTRY), readFileSync(join(dir, ENTRY), "utf8").replaceAll(CANDID_HOOK, ""));
    assert.deepEqual(mapReported(dir), [`开工、够不够格 × candid-friend：${ENTRY} 缺指路行「${CANDID_HOOK}」`]);
    writeFileSync(join(dir, ENTRY), readFileSync(join(REPO_ROOT, ENTRY), "utf8"));
    edit(dir, "skills/requirement-and-invariants/requirement-template.md", "- 人的决定：", "- 人说：");
    assert.deepEqual(mapReported(dir), ["1 需求与不变式 × candid-friend：skills/requirement-and-invariants/requirement-template.md 缺空位「- 人的决定：」"]);
  } finally { dispose(dir); }
});

test("上下文地图：横切技能的正文超过 50 行，或技能目录不在，各报一处", () => {
  const dir = copyRepo();
  try {
    const skill = "skills/candid-friend/SKILL.md";
    appendFileSync(join(dir, skill), "\n多出来的一行\n".repeat(30));
    assert.deepEqual(mapReported(dir).filter((m) => m.startsWith(skill)).map((m) => m.replace(/\d+ 行，/, "N 行，")), [`${skill} 正文 N 行，超过 50 行：细节挪到展开页`]);
    editMap(dir, (map) => { map.crosscut[0].skill = "no-such-skill"; });
    assert.ok(mapReported(dir).includes("横切技能 no-such-skill 没有 skills/no-such-skill/SKILL.md"));
  } finally { dispose(dir); }
});

test("上下文地图：标「主」的格，环节技能里没点技能名报一处；「主」格没列 files 也报", () => {
  const dir = copyRepo();
  try {
    const report = "skills/progress-artifacts/SKILL.md";
    writeFileSync(join(dir, report), readFileSync(join(dir, report), "utf8").replaceAll("`think-ought-vs-is`", "那个模型"));
    assert.deepEqual(mapReported(dir), [`12 汇报 × think-ought-vs-is：${report} 没有点名 \`think-ought-vs-is\``]);
    editMap(dir, (_, cell) => { delete cell("12 汇报", "think-ought-vs-is").files; });
    assert.deepEqual(mapReported(dir), ["12 汇报 × think-ought-vs-is：标「主」却没有列 files"]);
  } finally { dispose(dir); }
});

const CARD = "skills/single-session-dev-flow/resident-card.md";

test("常驻卡片：仓库本身不报；少点一个技能、一行末尾不是技能名、末尾的技能不存在，各报一处", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(mapReported(dir), []);
    const line = "- **对人。** 看到需求不清、不值得做，或一程大过人验得完的量，说一次，带依据和建议。人催进度而约定的验证还没跑完，也说一次：还要多久，卡在哪。人定了就照做。`candid-friend`";
    edit(dir, CARD, line, "- **对人。** 说一次，人定了就照做。");
    assert.deepEqual(mapReported(dir), [`常驻卡片 ${CARD} 没有点到 \`candid-friend\``, `常驻卡片 ${CARD} 的「- **对人。** 说一次，人定了就照做。」末尾不是技能名`]);
    edit(dir, CARD, "- **对人。** 说一次，人定了就照做。", `${line.replace("`candid-friend`", "`candid-friend` `no-such-skill`")}`);
    assert.deepEqual(mapReported(dir), [`常驻卡片 ${CARD} 的「${line} \`no-such-skill\`」末尾的 \`no-such-skill\` 不是发行技能`]);
  } finally { dispose(dir); }
});

const BATON_HOOK = "一程的承诺、大小与交出收回归交接期，由设计会话做，人在场。做法加载技能 `pass-the-baton`。";

test("上下文地图：阶段技能 pass-the-baton，删掉一处指路行报是哪一格、哪个文件；正文超过 60 行、入口没点到它，各报一处", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(mapReported(dir), []);
    const landing = "skills/formal-docs-landing/SKILL.md";
    writeFileSync(join(dir, landing), readFileSync(join(dir, landing), "utf8").replaceAll(BATON_HOOK, ""));
    assert.deepEqual(mapReported(dir), [`6 正式落盘 × pass-the-baton：${landing} 缺指路行「${BATON_HOOK}」`]);
    writeFileSync(join(dir, landing), readFileSync(join(REPO_ROOT, landing), "utf8"));
    const skill = "skills/pass-the-baton/SKILL.md";
    appendFileSync(join(dir, skill), "\n多出来的一行\n".repeat(40));
    assert.deepEqual(mapReported(dir).map((m) => m.replace(/\d+ 行，/, "N 行，")), [`${skill} 正文 N 行，超过 60 行：细节挪到展开页`]);
    writeFileSync(join(dir, skill), readFileSync(join(REPO_ROOT, skill), "utf8"));
    const teach = "skills/teach-pqw-skills/SKILL.md";
    writeFileSync(join(dir, teach), readFileSync(join(dir, teach), "utf8").replaceAll("pass-the-baton", "那个技能"));
    assert.ok(mapReported(dir).includes(`${teach} 没有点到 pass-the-baton：从这个入口走不到这个阶段技能`));
  } finally { dispose(dir); }
});

test("上下文地图：entries 里的入口没点到横切技能，报是哪个入口、哪个技能", () => {
  const dir = copyRepo();
  try {
    const teach = "skills/teach-pqw-skills/SKILL.md";
    writeFileSync(join(dir, teach), readFileSync(join(dir, teach), "utf8").replaceAll("candid-friend", "那个技能"));
    assert.ok(mapReported(dir).includes(`${teach} 没有点到 candid-friend：从这个入口走不到这个横切技能`));
  } finally { dispose(dir); }
});

test("版本常量：根目录两份清单（plugin.json、kimi.plugin.json）的版本与 .claude-plugin/plugin.json 不一致时各报一处；一致时不报", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(reported(run(dir), "[版本常量]"), []);
    const version = JSON.parse(readFileSync(join(dir, ".claude-plugin/plugin.json"), "utf8")).version;
    edit(dir, "plugin.json", `"version": "${version}"`, '"version": "0.0.1"');
    edit(dir, "kimi.plugin.json", `"version": "${version}"`, '"version": "0.0.2"');
    assert.deepEqual(reported(run(dir), "[版本常量]"), [
      `plugin.json 的版本 0.0.1 与 .claude-plugin/plugin.json 的 ${version} 不一致`,
      `kimi.plugin.json 的版本 0.0.2 与 .claude-plugin/plugin.json 的 ${version} 不一致`,
    ]);
  } finally { dispose(dir); }
});

const CONTRACT = "design/consumer-contract.json";
const CONTRACT_CHECK = "[接入约定]";
const TEACH = "skills/teach-pqw-skills/SKILL.md";

test("接入约定：仓库本身不报；槽位表、交接信息包的节、常驻卡片任何一样与约定文件对不上，各报一处", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), []);
    edit(dir, TEACH, "| 文档检查命令 |", "| 文档核对命令 |");
    edit(dir, "skills/pass-the-baton/handoff-pack-template.md", "\n## 四问\n", "\n## 五问\n");
    appendFileSync(join(dir, "skills/single-session-dev-flow/resident-card.md"), "- 多出来的一行。\n");
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), [
      `${CONTRACT} 的 slots 与 ${TEACH} 的槽位表不一致：约定里多「文档检查命令」，表里多「文档核对命令」`,
      `${CONTRACT} 的 handoffSections 与交接信息包模板的二级标题不一致：约定里多「四问」，模板里多「五问」`,
      `${CONTRACT} 的 residentCardSha256 与常驻卡片的内容不一致`,
    ]);
  } finally { dispose(dir); }
});

test("接入约定：与上一个发行 tag 相比，内容变了而 version 没涨报一处；涨了不报；内容没变而 version 变了也报", () => {
  const dir = copyRepo();
  const git = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" });
  const setVersion = (n) => {
    const c = JSON.parse(readFileSync(join(dir, CONTRACT), "utf8"));
    writeFileSync(join(dir, CONTRACT), `${JSON.stringify({ ...c, version: n }, null, 2)}\n`);
  };
  try {
    const base = JSON.parse(readFileSync(join(dir, CONTRACT), "utf8")).version;
    git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "x"); git("tag", "v99.0.0");
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), []);
    edit(dir, TEACH, "| 文档检查命令 |", "| 文档核对命令 |");
    edit(dir, CONTRACT, '"文档检查命令"', '"文档核对命令"');
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), [`${CONTRACT} 的内容与 v99.0.0 不同，version 却没有涨（仍是 ${base}）：消费项目要跟着改的变化必须涨 version`]);
    setVersion(base + 1);
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), []);
    edit(dir, TEACH, "| 文档核对命令 |", "| 文档检查命令 |");
    edit(dir, CONTRACT, '"文档核对命令"', '"文档检查命令"');
    assert.deepEqual(reported(run(dir), CONTRACT_CHECK), [`${CONTRACT} 的内容与 v99.0.0 相同，version 却从 ${base} 变成 ${base + 1}：没有要消费项目跟着改的变化就不涨`]);
  } finally { dispose(dir); }
});

const LINK_CHECK = "[连通性]";
const linkReported = (dir) => reported(run(dir), LINK_CHECK);
const REQ = "skills/requirement-and-invariants/SKILL.md";
const REQ_LINE = "位置：定义期第 1 步。上一步 无，下一步 `domain-impact-analysis`。顺序与例外见入口技能 `single-session-dev-flow`。";

test("连通性：仓库本身不报；流程轴技能的位置行被改、被挪到正文前几行之外，各报是哪个文件、该是哪一行", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(linkReported(dir), []);
    edit(dir, REQ, REQ_LINE, REQ_LINE.replace("第 1 步", "第一步"));
    assert.deepEqual(linkReported(dir), [`${REQ} 正文前 6 行里缺位置行「${REQ_LINE}」`]);
    edit(dir, REQ, `${REQ_LINE.replace("第 1 步", "第一步")}\n`, "");
    appendFileSync(join(dir, REQ), `\n${REQ_LINE}\n`);
    assert.deepEqual(linkReported(dir), [`${REQ} 正文前 6 行里缺位置行「${REQ_LINE}」`]);
  } finally { dispose(dir); }
});

test("连通性：地图里上一步与下一步不互逆、流程轴列了不存在的技能、没有 flow，各报一处", () => {
  const dir = copyRepo();
  try {
    editMap(dir, (map) => { map.flow.steps.find((s) => s.skill === "domain-impact-analysis").prev = []; });
    assert.deepEqual(linkReported(dir).filter((m) => m.includes("互逆")), ["design/context-map.json 的 flow 不互逆：requirement-and-invariants 的下一步有 domain-impact-analysis，domain-impact-analysis 的上一步没有 requirement-and-invariants"]);
    editMap(dir, (map) => { map.flow.steps[0].skill = "no-such-skill"; });
    assert.ok(linkReported(dir).includes("流程轴技能 no-such-skill 没有 skills/no-such-skill/SKILL.md"));
    editMap(dir, (map) => { delete map.flow; });
    assert.ok(linkReported(dir).includes("design/context-map.json 没有 flow：流程轴的位置行无处可核"));
  } finally { dispose(dir); }
});

const UP_TEXT = "回到上层：全部思维模型的表、放在一件事上的次序与整条流的顺序，在入口技能 `single-session-dev-flow`；按场景做事从总入口 `pqw-mode` 进。";
const UP_LINE = UP_TEXT;

test("连通性：思维模型或横切技能少了回到上层的一行，报是哪个文件；地图没有 up 也报", () => {
  const dir = copyRepo();
  try {
    for (const [skill, line] of [["think-evidence", `主线：慢即是快。${UP_TEXT}`], ["candid-friend", UP_TEXT]]) {
      const md = `skills/${skill}/SKILL.md`;
      edit(dir, md, line, "");
      assert.deepEqual(linkReported(dir), [`${md} 缺回到上层的一行「${line}」`]);
      edit(dir, md, "\n", `\n${line}\n`);
    }
    editMap(dir, (map) => { delete map.up; });
    assert.deepEqual(linkReported(dir), ["design/context-map.json 没有 up：思维模型与横切技能回到上层的一行无处可核"]);
  } finally { dispose(dir); }
});

test("连通性：一个发行技能没有被别的技能目录点名，报出它；自己目录里的点名不算", () => {
  const dir = copyRepo();
  try {
    const teach = "skills/teach-pqw-skills/SKILL.md";
    writeFileSync(join(dir, teach), readFileSync(join(dir, teach), "utf8").replaceAll("`write-agents-md`", "那个技能"));
    appendFileSync(join(dir, "skills/write-agents-md/SKILL.md"), "\n本技能是 `write-agents-md`。\n");
    assert.deepEqual(linkReported(dir), ["skills/write-agents-md 没有被别的技能点名：从别的技能走不到它"]);
  } finally { dispose(dir); }
});

const SPINE_CHECK = "[总纲]";
const spineReported = (dir) => reported(run(dir), SPINE_CHECK);
const LIVE_MAP = JSON.parse(readFileSync(join(REPO_ROOT, "design", "context-map.json"), "utf8"));
const LESS = LIVE_MAP.spine.lines[0].line;
const PREMISE_CHECK = "[前提]";
const premiseReported = (dir) => reported(run(dir), PREMISE_CHECK);
const PREMISE = LIVE_MAP.premise.line;

test("前提：仓库本身不报；登记的入口文件少了前提或改了一个字，报是哪个文件；地图没有 premise 也报", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(premiseReported(dir), []);
    for (const file of LIVE_MAP.premise.files) {
      edit(dir, file, PREMISE, PREMISE.replace("你正相反", "你差不多"));
      assert.deepEqual(premiseReported(dir), [`${file} 缺前提「${PREMISE.slice(0, 20)}……」：照 design/context-map.json 的 premise 原样放`]);
      edit(dir, file, PREMISE.replace("你正相反", "你差不多"), PREMISE);
    }
    editMap(dir, (map) => { delete map.premise; });
    assert.deepEqual(premiseReported(dir), ["design/context-map.json 没有 premise：全部模型共用的前提无处可核"]);
  } finally { dispose(dir); }
});

test("总纲：仓库本身不报；登记的入口文件少了一句总纲，报是哪个文件、哪一句", () => {
  const dir = copyRepo();
  try {
    assert.deepEqual(spineReported(dir), []);
    for (const file of ["skills/single-session-dev-flow/resident-card.md", "skills/pqw-mode/SKILL.md", "skills/single-session-dev-flow/SKILL.md", "skills/teach-pqw-skills/mental-models.md"]) {
      edit(dir, file, LESS, LESS.replace("不是验证", "不是别的"));
      assert.deepEqual(spineReported(dir), [`${file} 缺总纲「${LESS}」`]);
      edit(dir, file, LESS.replace("不是验证", "不是别的"), LESS);
    }
  } finally { dispose(dir); }
});

test("总纲：一个思维模型不属于任何一句，或同时属于两句，各报一处；地图没有 spine 也报", () => {
  const dir = copyRepo();
  try {
    editMap(dir, (map) => { map.spine.lines[0].models = map.spine.lines[0].models.filter((m) => m !== "think-orthogonal"); });
    assert.deepEqual(spineReported(dir).filter((m) => m.includes("think-orthogonal 属于")), ["think-orthogonal 属于 0 句总纲：每个思维模型恰好归一句"]);
    editMap(dir, (map) => { map.spine.lines[0].models.push("think-orthogonal", "think-evidence"); });
    assert.deepEqual(spineReported(dir).filter((m) => m.includes("属于")), ["think-evidence 属于 2 句总纲：每个思维模型恰好归一句"]);
    editMap(dir, (map) => { delete map.spine; });
    assert.deepEqual(spineReported(dir), ["design/context-map.json 没有 spine：两句总纲无处可核"]);
  } finally { dispose(dir); }
});
