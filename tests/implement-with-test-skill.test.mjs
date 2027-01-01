import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_NAME = 'acu-implement-with-test';
const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', SKILL_NAME);
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

/** 读取技能正文；文件缺失时让断言给出明确信息。 */
function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-implement-with-test/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

/** 去掉 YAML frontmatter，关键约束必须落在正文而非仅写在 description 里。 */
function readBody(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

/** 解析 SKILL.md 开头的 YAML frontmatter。 */
function readFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, 'SKILL.md 必须以 --- 包围的 YAML frontmatter 开头');
  const data = parse(match[1]);
  assert.ok(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    'SKILL.md 的 frontmatter 必须是 YAML 映射',
  );
  return data;
}

/** 列出 references/ 下递归的全部文件。 */
function listReferenceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listReferenceFiles(absolutePath));
    } else if (entry.isFile()) {
      files.push(absolutePath);
    }
  }
  return files.sort();
}

describe('/acu-implement-with-test 逐任务测试闭环实现技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到技能名，license 为 MIT', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, SKILL_NAME);
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(
      description.includes('/acu-implement-with-test'),
      'description 应写明 /acu-implement-with-test',
    );

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/).length <= 500, '正文应不超过 500 行');
  });

  it('按固定章节组织，从磁盘读取本次行为契约、可选设计与任务清单', () => {
    const source = readBody(readSkill());
    const headings = [
      '## 适用条件',
      '## 必读文件',
      '## 参数与轮次',
      '## 步骤',
      '## 产物模板与引用',
      '## 阶段闸门摘要',
    ];
    const positions = headings.map((heading) => source.indexOf(heading));
    for (const [index, position] of positions.entries()) {
      assert.ok(position >= 0, `正文应有“${headings[index]}”章节`);
    }
    for (let index = 1; index < positions.length; index += 1) {
      assert.ok(
        positions[index - 1] < positions[index],
        `章节顺序应为：${headings.join(' → ')}`,
      );
    }

    for (const phrase of [
      '/acu-implement-with-test',
      '显式',
      '已确认',
      'proposal.md',
      'design.md',
      'spec.md',
      'tasks.md',
      'acu/changes/',
      'acu/config.yaml',
      'acu/constitution.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      '从磁盘读取',
      '多个活跃变更',
      '只实现确认范围',
      '不改规范来迁就实现',
      '每次变更都必须有独立 Spec 与任务',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /覆盖率门槛[\s\S]{0,160}变异测试/,
      '实现必须落实覆盖率门槛与变异测试要求',
    );
    assert.match(
      source,
      /多个活跃变更[\s\S]{0,160}(?:选择|确认)/,
      '多个活跃变更时必须先让用户选择',
    );
  });

  it('定义 --max-rounds 参数、正整数校验、逐任务独立计数与省略时的持续循环', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '--max-rounds <N>',
      '--max-rounds=<N>',
      '正整数',
      '省略',
      '没有固定次数上限',
      '每个任务',
      '独立重置',
      '无效',
      '停下',
      '不进入实现',
      '测试轮次',
      '初始红色',
      '不计入',
      '轮次耗尽',
      '剩余轮次',
    ]) {
      assert.ok(source.includes(phrase), `参数契约应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /省略[\s\S]{0,100}(?:直到|直至)[\s\S]{0,40}通过/,
      '省略 --max-rounds 时应持续到测试通过',
    );
    assert.match(
      source,
      /(?:0|零|负数)[\s\S]{0,120}(?:无效|拒绝)|无效[\s\S]{0,160}正整数/,
      '非正整数参数必须被拒绝',
    );
    assert.match(
      source,
      /(?:轮次耗尽|没有剩余轮次)[\s\S]{0,160}(?:停下|停止)/,
      '轮次耗尽时必须停下',
    );
  });

  it('一次只做一个任务，测试通过才进入下一任务，失败则修复并重测', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '严格按任务依赖顺序执行',
      '依赖全部完成',
      '一次只做一个',
      '当前任务',
      '不得开始下一项',
      '不得跳过当前任务',
      '测试不通过',
      '测试通过',
      '继续测试',
      '重新运行',
      '下一项任务',
      '修复',
      '- [ ]',
      '- [x]',
    ]) {
      assert.ok(source.includes(phrase), `逐任务闭环应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /测试(?:通过)[\s\S]{0,140}(?:进入|开始|继续)[\s\S]{0,50}下一/,
      '测试通过后才进入下一项任务',
    );
    assert.match(
      source,
      /测试(?:不通过|失败)[\s\S]{0,200}(?:诊断|修复)[\s\S]{0,220}(?:重新运行|重测|继续测试)/,
      '测试失败后必须诊断修复并继续测试',
    );
    assert.match(
      source,
      /(?:依赖[\s\S]{0,80}(?:未完成|尚未完成)[\s\S]{0,80}(?:不得|不能|不)开始)|(?:不得开始下一项)/,
      '依赖未完成时不得开始下一项',
    );
  });

  it('失败修复不得削弱测试或伪造结果，并落实覆盖率、变异测试与当前验证证据', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '测试先行',
      '最高可测接缝',
      '会失败的测试',
      '缺少目标行为',
      '最小实现',
      '回归测试',
      '覆盖率门槛',
      '100%',
      '统计范围',
      '变异测试',
      '存活变异体',
      '实际运行',
      '测试、类型检查、lint',
      '构建',
      '未配置',
      '不得编造',
      '验证失败',
      '不得勾选',
      '不得削弱',
      '删除或跳过测试',
      '伪造',
      'acu verification --change <change-id> --json',
      'checkRegistration.gaps',
      'verification.not-run',
      'verification.failed',
      'verification.stale',
      'acu verify --change <change-id> --item <V#>',
      '证据过期',
    ]) {
      assert.ok(source.includes(phrase), `测试质量契约应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /(?:不得|不能)[\s\S]{0,100}(?:削弱|删除|跳过)[\s\S]{0,60}测试/,
      '必须禁止为通过而削弱、删除或跳过测试',
    );
    assert.match(
      source,
      /(?:验证失败|验证阻断|证据过期)[\s\S]{0,160}(?:不得勾选|保持 `- \[ \]`)/,
      '验证失败或阻断时不得勾选任务',
    );
  });

  it('范围冲突、缺失测试或外部阻塞时停下并建议正确的上游阶段', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '规范矛盾',
      '验收场景冲突',
      '实现与规范不一致',
      '停止',
      '/acu-spec',
      '/acu-discuss',
      '/acu-tasks',
      '不擅自修改规范',
      '外部',
      '环境前提',
    ]) {
      assert.ok(source.includes(phrase), `停止条件应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /(?:规范矛盾|验收场景冲突|实现与规范不一致)[\s\S]{0,200}(?:停止|停下)/,
      '发现冲突时必须停止',
    );
  });

  it('不创建 Git 提交或推送，停在阶段闸门并等待用户确认', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '不创建 Git 提交',
      '不推送',
      'git commit',
      'git push',
      '/acu-commit',
      '阶段闸门摘要',
      '完成了什么',
      '关键决定',
      '待确认事项',
      '下一阶段建议',
      '等待用户确认',
      '不要自动调用',
      '/acu-review',
      '已完成任务',
      '剩余工作',
      '检查结果',
      '测试轮次',
    ]) {
      assert.ok(source.includes(phrase), `阶段边界应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /(?:不要自动调用|不自动调用)[\s\S]{0,80}\/acu-review/,
      '不要自动调用 /acu-review',
    );
  });

  it('references 位于技能目录内且给出轮次状态机、测试门与报告模板', () => {
    const source = readBody(readSkill());
    const referenced = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    assert.ok(
      referenced.has('references/loop-protocol.md'),
      '正文应引用 references/loop-protocol.md',
    );
    assert.ok(existsSync(REFERENCES_DIRECTORY), '技能应有 references/ 目录');

    const referenceFiles = listReferenceFiles(REFERENCES_DIRECTORY);
    assert.ok(referenceFiles.length >= 1, '应至少包含 loop-protocol.md');
    for (const reference of referenced) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应存在`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }
    for (const file of [SKILL_FILE, ...referenceFiles]) {
      const content = readFileSync(file, 'utf8');
      assert.ok(!content.includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }

    const protocol = readFileSync(join(REFERENCES_DIRECTORY, 'loop-protocol.md'), 'utf8');
    for (const phrase of [
      '状态机',
      '轮次',
      '--max-rounds',
      '测试门',
      '初始红色',
      '修复',
      '通过',
      '轮次耗尽',
      '停止',
      '报告模板',
      '失败分类',
      '环境',
      '规范',
    ]) {
      assert.ok(protocol.includes(phrase), `轮次协议应包含“${phrase}”`);
    }
  });
});
