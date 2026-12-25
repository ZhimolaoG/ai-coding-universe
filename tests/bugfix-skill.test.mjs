import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-bugfix');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-bugfix/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

function readBody(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

function readFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, 'SKILL.md 必须以 --- 包围的 YAML frontmatter 开头');
  const data = parse(match[1]);
  assert.ok(data !== null && typeof data === 'object' && !Array.isArray(data));
  return data;
}

describe('/acu-bugfix 缺陷定位与修复技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-bugfix，license 为 MIT', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-bugfix');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    const description = String(frontmatter.description ?? '').trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u);
    assert.ok(description.includes('/acu-bugfix'));
    assert.ok(description.includes('异常日志') && description.includes('根因'));

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/u).length <= 500);
  });

  it('从异常日志与未知根因出发，一次完成定位与修复，并在阶段闸门停止', () => {
    const source = readBody(readSkill());
    for (const heading of [
      '## 适用条件',
      '## 必读文件',
      '## 步骤',
      '## 产物模板与引用',
      '## 阶段闸门摘要',
    ]) {
      assert.ok(source.includes(heading), `正文应包含「${heading}」`);
    }

    for (const phrase of [
      '异常日志',
      '现象描述',
      '不要求根因已知',
      '不要求缺陷已确认',
      '/acu-bugfix',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含「${phrase}」`);
    }

    assert.match(source, /先建立并收紧反馈回路[\s\S]{0,80}硬闸门/);
    assert.match(source, /根因\[?.*?未知|根因[^\n]{0,40}未知/);
    assert.match(source, /一次调用[\s\S]{0,80}定位[\s\S]{0,80}修复/);
    assert.match(source, /用户明确说“只定位”[\s\S]{0,40}停在根因已证实/);
    assert.match(source, /若用户只要求定位[\s\S]{0,40}停下/);
    assert.match(source, /不要自动调用\*{0,2}\s*`?\/acu-review`?/);
    assert.match(source, /不创建 Git 提交/);
  });

  it('把先红后改、复现最小化、可证伪假设、最小修复与清理设为完整闭环', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      '修改实现前',
      '反馈回路',
      '实际运行',
      '具体症状',
      '可重复',
      '秒级',
      '非确定性',
      '最小化',
      '3–5 条',
      '假设',
      '可证伪',
      '一次只改变一个变量',
      '[DEBUG-',
      '最小修复',
      '回归测试',
      '保留',
      '原始',
      '清理',
      '未运行 acu validate',
      '无法建立',
      '脱敏',
      '临时插桩',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含「${phrase}」`);
    }
    assert.match(source, /不要求根因已知/);
    assert.match(source, /无法建立[\s\S]{0,120}受阻[\s\S]{0,160}用户提供/);
    assert.match(source, /没有正确回归接缝|无正确回归接缝/);
    assert.match(source, /回归测试[\s\S]{0,80}修复前[\s\S]{0,40}失败/);
  });

  it('建立或接续独立缺陷修复变更，写提案与诊断记录，仍要求审核与提交', () => {
    const source = readBody(readSkill());
    for (const phrase of [
      'proposal.md',
      'diagnosis.md',
      '缺陷修复 → 审核 → 提交',
      '跳过阶段：无',
      '进行中',
      '已定位',
      '已修复',
      '受阻',
      '基线提交',
      'git rev-parse HEAD',
      'git status --porcelain',
      '多个活跃变更',
      '不改规范来迁就实现',
      '/acu-review',
      '/acu-commit',
      '/acu-discuss',
      '新功能',
      '大型重构',
      '阶段闸门摘要',
      '等待用户确认',
    ]) {
      assert.ok(source.includes(phrase), `正文应明确包含「${phrase}」`);
    }
    assert.match(source, /新建缺陷修复变更|建立或接续缺陷修复变更/);
    assert.match(source, /流程固定为\s*`?缺陷修复 → 审核 → 提交`?/);
    assert.match(source, /不要自动调用\*{0,2}\s*`?\/acu-review`?/);
  });

  it('引用本技能目录内的提案、诊断模板与分支指南，且模板覆盖校验要求', () => {
    const source = readSkill();
    const references = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    for (const reference of references) {
      assert.ok(existsSync(join(SKILL_DIRECTORY, reference)), `引用的 ${reference} 应存在`);
    }
    assert.ok(references.size >= 3);
    assert.doesNotMatch(source, /\.\.\/(?:\.\.\/)*skills\/acu-/);

    const proposal = readFileSync(join(SKILL_DIRECTORY, 'references', 'proposal-template.md'), 'utf8');
    for (const phrase of [
      '# 变更提案：<change-id>',
      '- 适用流程：缺陷修复 → 审核 → 提交',
      '- 跳过阶段：无',
      '## 背景与问题',
      '## 目标',
      '## 预期结果',
      '## 范围',
      '## 约束',
    ]) {
      assert.ok(proposal.includes(phrase), `提案模板应包含「${phrase}」`);
    }

    const diagnosis = readFileSync(join(SKILL_DIRECTORY, 'references', 'diagnosis-template.md'), 'utf8');
    for (const phrase of [
      '# 缺陷诊断：<change-id>',
      '- 状态：进行中',
      '## 症状与期望',
      '## 反馈回路',
      '## 复现与最小化',
      '## 假设与证据',
      '## 根因',
      '## 修复与回归保护',
      '## 验证',
      '## 清理',
      '已修复',
      '受阻',
    ]) {
      assert.ok(diagnosis.includes(phrase), `诊断模板应包含「${phrase}」`);
    }

    const guide = readFileSync(join(SKILL_DIRECTORY, 'references', 'diagnosis-guide.md'), 'utf8');
    for (const phrase of [
      '反馈回路优先',
      '收紧回路',
      '复现与最小化',
      '非确定性',
      '性能回归',
      '无法建立回路时',
      '假设的写法',
      '单变量插桩',
      '回归保护与清理',
      '[DEBUG-',
      'HITL',
    ]) {
      assert.ok(guide.includes(phrase), `诊断指南应包含「${phrase}」`);
    }
  });
});
