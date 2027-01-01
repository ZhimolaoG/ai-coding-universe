import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-implement');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

/** 读取 /acu-implement 的正文；文件缺失时让断言给出明确信息。 */
function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-implement/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

/** 去掉 YAML frontmatter，只保留技能正文；关键约束必须写在正文而非仅写在 description 里。 */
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

/** 列出 references/ 下递归的全部文件（技能自身支持文件）。 */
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

/** 读取正文里以反引号路径形式引用的参考文件，并确认都落在本技能目录内。 */
function readReferencedFiles(source) {
  const references = new Set(
    [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
  );
  for (const reference of references) {
    const absolutePath = join(SKILL_DIRECTORY, reference);
    assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内且存在`);
    assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
    assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
  }
  return references;
}

describe('/acu-implement 测试先行的实现技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-implement，license 为 MIT', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-implement');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-implement'), 'description 应写明 /acu-implement');

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/).length <= 500, '正文应不超过 500 行');
  });

  it('按固定章节组织，并要求从磁盘读取本次 Spec、可选设计与任务清单', () => {
    const source = readBody(readSkill());
    const headings = ['## 适用条件', '## 必读文件', '## 步骤', '## 产物模板与引用', '## 阶段闸门摘要'];
    const positions = headings.map((heading) => source.indexOf(heading));
    for (const [index, position] of positions.entries()) {
      assert.ok(position >= 0, `正文应有“${headings[index]}”章节`);
    }
    for (let index = 1; index < positions.length; index += 1) {
      assert.ok(positions[index - 1] < positions[index], `章节顺序应为：${headings.join(' → ')}`);
    }

    for (const phrase of [
      '/acu-implement',
      '显式',
      '已确认',
      'proposal.md',
      'design.md',
      '行为契约',
      'tasks.md',
      'acu/changes/',
      'acu/config.yaml',
      'acu/constitution.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      '多个活跃变更',
      '从磁盘读取',
      '小改动',
      '预期结果',
      '只实现确认范围',
      '不改规范来迁就实现',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /每次变更都必须有独立 Spec 与任务/, '不得存在按规模跳过 Spec 或任务的路径');
    assert.match(source, /覆盖率门槛[\s\S]{0,120}变异测试/, '实现必须落实覆盖率门槛与变异测试要求');
    assert.match(source, /多个活跃变更[\s\S]{0,160}(?:选择|确认)/, '多个活跃变更时必须先让用户选择');
  });

  it('严格按任务依赖顺序执行，逐项完成才把 tasks.md 的复选框从 [ ] 改为 [x]', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '严格按任务依赖顺序执行',
      '依赖全部完成',
      '开始条件',
      '未完成',
      '不得开始下一项',
      'T1',
      'T2',
      '- [ ]',
      '- [x]',
      'tasks.md',
      '对应任务',
      '稳定编号',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /依赖[\s\S]{0,120}(?:未完成|尚未完成)[\s\S]{0,80}(?:不得|不能|不)开始/, '依赖未完成时不得开始下一项');
    assert.match(source, /`- \[ \]`[\s\S]{0,80}`- \[x\]`/, '必须写明把对应任务的 `- [ ]` 改成 `- [x]`');
  });

  it('行为变更默认测试先行，缺陷修复先添加复现测试并保留为回归测试', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '行为变更',
      '默认测试先行',
      '最高可测接缝',
      '会失败的测试',
      '缺少目标行为',
      '最小实现',
      '缺陷修复',
      '复现测试',
      '回归测试',
      '保留',
      '不得先写实现再补测试',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /先[\s\S]{0,120}失败测试[\s\S]{0,260}最小实现/,
      '必须先写失败测试，再写最小实现使其通过',
    );
    assert.match(source, /缺陷修复[\s\S]{0,120}复现测试/, '缺陷修复必须先添加复现测试');
    assert.match(source, /回归测试[\s\S]{0,80}保留|保留[\s\S]{0,80}回归测试/, '复现测试修复后必须保留为回归测试');
  });

  it('纯文档、格式、样式等可豁免测试但必须写明理由；没有测试设施时先建立最小可运行测试环境', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '纯文档',
      '格式',
      '样式',
      '豁免',
      '写明理由',
      '不得以',
      '没时间',
      '只是小改动',
      '没有测试设施',
      '最小可运行测试环境',
      '与项目语言匹配',
      '测试命令',
      '至少一个测试文件',
      '测试质量',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /豁免[\s\S]{0,120}理由/, '测试豁免必须在完成摘要中写明理由');
    assert.match(
      source,
      /没有测试设施[\s\S]{0,160}(?:先|首先)[\s\S]{0,120}最小可运行测试环境/,
      '没有测试设施时必须先建立最小可运行测试环境',
    );
  });

  it('每完成一项运行配置中的检查并记录实际命令与结果，验证失败不得勾选任务', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      'acu/config.yaml',
      '测试',
      '类型检查',
      'lint',
      '构建',
      '实际运行',
      '命令',
      '结果',
      '验证失败',
      '不得勾选',
      '未配置',
      '不得编造',
      'acu validate --change <change-id>',
      'npx --yes ai-coding-universe validate --change <change-id>',
      '未运行 acu validate',
      'acu verify --change <change-id> --item <V#>',
      '证据过期',
      '环境变量值',
      '--attach',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /验证失败[\s\S]{0,80}不得勾选|未通过[\s\S]{0,80}不得勾选/, '验证失败时不得勾选任务');
    assert.match(source, /未配置[\s\S]{0,120}(?:不得|不能)编造|不得编造[\s\S]{0,120}未配置/, '未配置的检查不得编造结果');
  });

  it('每项任务完成后用同一只读预检核对检查登记与证据，未决、拒绝或不适用都不得绕过实际验证', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '每完成一项任务',
      '`acu verification --change <change-id> --json`',
      'checkRegistration.gaps',
      'checkRegistration.candidates',
      '当前命令',
      '候选命令',
      '适用验证项',
      '差异',
      'verification.registration-gap',
      'verification.not-run',
      'verification.failed',
      'verification.stale',
      '没有关联验证项',
      '不得把对应任务标为完成',
      '保持 `- [ ]`',
      '等待配置决定',
      '不自动调用用户',
      '不得自动确认',
      '不自动修改 `acu/config.yaml`',
      '用户明确确认',
      '`acu check-decision --change <change-id> --candidate <candidate-id> --decision register --confirm`',
      '`acu check-decision --change <change-id> --candidate <candidate-id> --decision not-applicable --confirm`',
      '`acu verify --change <change-id> --item <V#>`',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /每完成一项任务[\s\S]{0,240}`acu verification --change <change-id> --json`/,
      '每项任务完成后必须调用同一只读预检',
    );
    assert.match(
      source,
      /(?:未决|拒绝)[\s\S]{0,160}(?:不得|不能)[\s\S]{0,80}(?:标为完成|勾选)/,
      '未决或用户拒绝确认时不得勾选任务',
    );
    assert.match(
      source,
      /不适用[\s\S]{0,220}(?:不|不得|不能)[\s\S]{0,80}(?:免除|跳过)[\s\S]{0,100}(?:验证|证据)/,
      '明确不适用不得免除实际验证义务',
    );
  });

  it('遇到规范矛盾、验收场景冲突或实现与规范不一致时停止并建议回到受影响阶段', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '规范矛盾',
      '验收场景冲突',
      '实现与规范不一致',
      '停止',
      '受影响的阶段',
      '/acu-spec',
      '/acu-discuss',
      '不擅自修改规范',
      '不修改规范',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(
      source,
      /(?:规范矛盾|验收场景冲突|实现与规范不一致)[\s\S]{0,200}(?:停止|停下)/,
      '发现冲突时必须停止，不要继续实现',
    );
    assert.match(source, /\/acu-spec[\s\S]{0,60}\/acu-discuss|\/acu-discuss[\s\S]{0,60}\/acu-spec/, '必须建议回到 /acu-spec 或 /acu-discuss');
  });

  it('实现阶段不创建 Git 提交、不推送，并把提交留给后续阶段', () => {
    const source = readBody(readSkill());
    for (const phrase of ['不创建 Git 提交', '不推送', 'git commit', 'git push', '/acu-commit']) {
      assert.ok(source.includes(phrase), `正文应明确包含“${phrase}”`);
    }
    assert.match(source, /(?:不|不得|不要)[\s\S]{0,40}创建 Git 提交/, '应明确实现阶段不创建 Git 提交');
    assert.match(source, /(?:不|不得|不要)[\s\S]{0,40}推送/, '应明确实现阶段不推送');
  });

  it('阶段闸门展示已完成任务、检查结果与剩余工作，等待用户确认后才建议 /acu-review', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '阶段闸门摘要',
      '完成了什么',
      '关键决定',
      '待确认事项',
      '下一阶段建议',
      '等待用户确认',
      '不要自动调用',
      '/acu-review',
      '已完成任务',
      '检查结果',
      '剩余工作',
      '确认后才建议审核',
    ]) {
      assert.ok(source.includes(phrase), `阶段闸门应明确包含“${phrase}”`);
    }
    assert.match(source, /等待用户确认[\s\S]{0,220}\/acu-review|确认后才建议审核[\s\S]{0,120}\/acu-review/, '确认后才建议 /acu-review');
    assert.match(source, /不要自动调用[\s\S]{0,80}\/acu-review|不自动调用[\s\S]{0,80}\/acu-review/, '不要自动调用 /acu-review');
  });

  it('references 位于本技能目录内、非空，正文引用 TDD 与测试质量参考文档且不跳出目录', () => {
    const source = readBody(readSkill());
    const referenced = readReferencedFiles(source);
    for (const required of ['references/tdd-principles.md', 'references/testing-guide.md']) {
      assert.ok(referenced.has(required), `正文应引用 ${required}`);
      assert.ok(existsSync(join(SKILL_DIRECTORY, required)), `acu-implement 应包含 ${required}`);
    }

    assert.ok(existsSync(REFERENCES_DIRECTORY), 'acu-implement 应有 references/ 目录');
    const referenceFiles = listReferenceFiles(REFERENCES_DIRECTORY);
    assert.ok(referenceFiles.length >= 2, '应至少包含 TDD 与测试质量参考文档');
    for (const file of [SKILL_FILE, ...referenceFiles]) {
      const content = readFileSync(file, 'utf8');
      assert.ok(!content.includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }
    assert.doesNotMatch(source, /\.\.\/(?:\.\.\/)*skills\/acu-/, '正文不得引用其他技能目录');
    assert.doesNotMatch(source, /matt|pocock/i, '正文不得依赖未安装的 Matt 技能文件');
  });

  it('TDD 参考文档覆盖红绿循环、测试接缝、失败原因与回归测试', () => {
    const tdd = readFileSync(join(REFERENCES_DIRECTORY, 'tdd-principles.md'), 'utf8');
    for (const phrase of [
      '红',
      '绿',
      '失败测试',
      '最高可测接缝',
      '缺少目标行为',
      '最小实现',
      '复现测试',
      '回归测试',
      '重构',
      '不得先写实现',
      '一次只走一个切片',
      '公开接口',
    ]) {
      assert.ok(tdd.includes(phrase), `TDD 参考文档应包含“${phrase}”`);
    }
  });

  it('测试质量参考文档覆盖豁免、最小测试环境、接缝选择与检查证据', () => {
    const guide = readFileSync(join(REFERENCES_DIRECTORY, 'testing-guide.md'), 'utf8');
    for (const phrase of [
      '测试质量',
      '接缝',
      '公开接口',
      '实现细节',
      '豁免',
      '纯文档',
      '格式',
      '样式',
      '理由',
      '没有测试设施',
      '最小可运行测试环境',
      '与项目语言匹配',
      '测试命令',
      '至少一个测试文件',
      '失败',
      '未配置',
      '不得编造',
      '证据',
      '回归测试',
    ]) {
      assert.ok(guide.includes(phrase), `测试质量参考文档应包含“${phrase}”`);
    }
  });
});
