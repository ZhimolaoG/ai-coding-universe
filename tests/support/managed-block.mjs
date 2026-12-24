import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY_ROOT } from './temp-project.mjs';

export const MANAGED_START = '<!-- acu-workflow:start -->';
export const MANAGED_END = '<!-- acu-workflow:end -->';
export const ENTRY_SKILLS_PLACEHOLDER = '{{ENTRY_SKILLS}}';

const TEMPLATE_PATH = join(
  REPOSITORY_ROOT,
  'skills',
  'acu-init',
  'references',
  'entry-block-template.md',
);

const REQUIRED_BLOCK_PHRASES = [
  'acu/GLOSSARY.md',
  'acu/adr/',
  'acu/agents/work-items.md',
  'acu/agents/domain.md',
];

/**
 * 取出入口文件中由标记圈定的 ACU 受管区块（含起止标记）。
 * 断言只针对这段内容，避免标记外的用户正文掩盖缺失。
 */
export function extractManagedBlock(text, label = '入口文件') {
  const start = text.indexOf(MANAGED_START);
  assert.notEqual(start, -1, `${label} 缺少 ACU 受管区块开始标记`);
  const end = text.indexOf(MANAGED_END, start);
  assert.notEqual(end, -1, `${label} 缺少 ACU 受管区块结束标记`);
  assert.equal(
    text.indexOf(MANAGED_START, start + MANAGED_START.length),
    -1,
    `${label} 不应有重复的受管区块开始标记`,
  );
  return text.slice(start, end + MANAGED_END.length);
}

/** 按共享模板独立推导出期望的受管区块正文，用于与 CLI 落盘内容比对。 */
export function expectedManagedBlock(skillNames) {
  const template = readFileSync(TEMPLATE_PATH, 'utf8').replace(/\r\n/g, '\n');
  const lines = template.split('\n');
  const opening = lines.indexOf('```markdown');
  assert.notEqual(opening, -1, '共享受管区块模板缺少 ```markdown 代码块');
  const closing = lines.indexOf('```', opening + 1);
  assert.notEqual(closing, -1, '共享受管区块模板的 ```markdown 代码块没有闭合');
  const body = lines.slice(opening + 1, closing).join('\n');
  assert.ok(
    body.includes(ENTRY_SKILLS_PLACEHOLDER),
    `共享受管区块模板应使用 ${ENTRY_SKILLS_PLACEHOLDER} 占位符`,
  );
  const entrySkills = skillNames.map((name) => `\`/${name}\``).join('、');
  return body.replace(ENTRY_SKILLS_PLACEHOLDER, entrySkills);
}

/** 断言受管区块指向 acu/ 自有目录的约定层与领域文档。 */
export function assertManagedBlockGuides(block, label = '受管区块') {
  for (const phrase of REQUIRED_BLOCK_PHRASES) {
    assert.ok(block.includes(phrase), `${label} 应包含“${phrase}”`);
  }
}
