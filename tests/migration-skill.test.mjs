import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

function source(relativePath) {
  return readFileSync(join(REPOSITORY_ROOT, relativePath), 'utf8');
}

function includesAll(text, phrases, label) {
  for (const phrase of phrases) {
    assert.ok(text.includes(phrase), `${label} 应明确写出「${phrase}」`);
  }
}

describe('旧活跃变更迁移的技能契约', () => {
  it('任务阶段要求先读迁移状态，并只在用户确认后保留既有编号与勾选、补录结构化验证项', () => {
    const skill = source('skills/acu-tasks/SKILL.md');
    includesAll(
      skill,
      [
        '需要迁移',
        'acu verification',
        'acu status',
        '旧',
        '补录',
        '## 验证项',
        '不得猜测命令',
        '不自动',
        'acu review-archive',
      ],
      'acu-tasks',
    );
    assert.match(skill, /保留[^。\n]*(?:编号|勾选)/u);
    assert.match(skill, /(?:不|不得)[^。\n]*(?:升级|转成|改写)[^。\n]*(?:证据|通过|报告)/u);

    const template = source('skills/acu-tasks/references/tasks-template.md');
    includesAll(template, ['需要迁移', '补录', '旧', '验证项', '不会自动', '不猜测'], '任务清单模板');
  });

  it('实现阶段把迁移核对放在重新验证之前，旧勾选与旧报告不能代替新证据', () => {
    const skill = source('skills/acu-implement/SKILL.md');
    includesAll(
      skill,
      [
        '需要迁移',
        'migration.required',
        'acu verify',
        'acu observe',
        '旧',
        '不自动',
        '补录',
        '外部验收',
        '重新审核',
      ],
      'acu-implement',
    );
    assert.match(skill, /(?:旧|已有)[^。\n]*(?:\[x\]|勾选)[^。\n]*(?:不会|不得|不能)[^。\n]*(?:证据|当前通过)/u);
  });

  it('审核阶段必须先原样保留旧报告，再写带轮次的新审核，不得把旧结论改成通过', () => {
    const skill = source('skills/acu-review/SKILL.md');
    includesAll(
      skill,
      [
        '需要迁移',
        '旧格式',
        '原样',
        'acu review-archive',
        '轮次',
        '旧阻塞关闭核对',
        '不会升级',
        '不得改写',
      ],
      'acu-review',
    );
    assert.match(skill, /(?:不得|不能|不要)[^。\n]*(?:补齐|升级|改写)[^。\n]*(?:旧|当前)[^。\n]*(?:报告|结论)/u);
  });

  it('提交与帮助阶段识别迁移状态并停止归档或提交，不自动修复', () => {
    const commit = source('skills/acu-commit/SKILL.md');
    includesAll(
      commit,
      ['需要迁移', 'migration.required', 'archive.migration-required', '立即停止', '不得归档', '旧'],
      'acu-commit',
    );
    const help = source('skills/acu-help/SKILL.md');
    const routing = source('skills/acu-help/references/routing.md');
    includesAll(help, ['需要迁移', 'acu status', '补录'], 'acu-help');
    includesAll(routing, ['需要迁移', 'migration', '补录', 'migration.required'], '路由参考');
  });
});
