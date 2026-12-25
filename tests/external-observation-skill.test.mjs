import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (...segments) => readFileSync(join(ROOT, ...segments), 'utf8');

function expectPhrases(text, phrases, label) {
  for (const phrase of phrases) {
    assert.ok(text.includes(phrase), `${label}应明确包含「${phrase}」`);
  }
}

describe('外部验收与观察证据的技能、模板契约', () => {
  it('任务清单模板与技能把外部验收写成独立任务，并说明环境变量、观察入口与用户确认', () => {
    const template = read('skills', 'acu-tasks', 'references', 'tasks-template.md');
    expectPhrases(
      template,
      [
        '环境：外部',
        '环境前提：环境变量 ACU_E2E_URL 指向真实浏览器入口',
        '需要用户确认：是',
        'acu observe --change <change-id> --item V2 --observer agent',
        '--observer <agent|user>',
        '--operation',
        '--result',
        '--confirm',
        'verification.prerequisites-missing',
        'verification.confirmation-required',
        '只有修改已确认的规范',
        '不能代替真实外部验收',
        '不能藏在普通实现任务里',
        '绝不记录或输出环境变量的值',
      ],
      '任务模板',
    );

    const skill = read('skills', 'acu-tasks', 'SKILL.md');
    expectPhrases(
      skill,
      [
        '环境：外部',
        '外部验收是独立任务',
        '环境变量 <NAME>',
        '需要用户确认：是',
        '不能藏在普通实现任务里',
      ],
      'acu-tasks 技能',
    );

    const guidance = read(
      'skills',
      'acu-tasks',
      'references',
      'task-breakdown-guidance.md',
    );
    expectPhrases(
      guidance,
      [
        'acu observe --change <change-id> --item <V#> --observer <agent|user>',
        '环境：外部',
        '需要用户确认：是',
        '测试桩、手写通过或风险接受不能替代外部验收',
        '只有修改已确认的规范才能移除验证义务',
      ],
      '任务拆分指南',
    );
  });

  it('实现与审核技能要求先读外部前提，区分代理观察与用户确认，并阻塞未完成的外部验收', () => {
    const implement = read('skills', 'acu-implement', 'SKILL.md');
    expectPhrases(
      implement,
      [
        'prerequisites',
        'prerequisiteStatus',
        'verification.prerequisites-missing',
        'verification.confirmation-required',
        'acu observe --change <change-id> --item <V#> --observer <agent|user>',
        '--operation',
        '--result',
        '--attach',
        '--confirm',
        '代理实际观察写 `--observer agent`',
        '用户实际观察写 `--observer user`',
        '不得把代理观察记成用户观察',
        '不得由代理代替用户确认',
        '不得用本地测试桩、手写「通过」或风险接受补齐',
      ],
      'acu-implement 技能',
    );

    const review = read('skills', 'acu-review', 'SKILL.md');
    expectPhrases(
      review,
      [
        '## 外部与观察验收',
        'prerequisiteStatus',
        'verification.prerequisites-missing',
        'verification.confirmation-required',
        'observer',
        'userConfirmed',
        '代理观察',
        '用户观察',
        '绝不写变量值',
        '风险接受',
        '只有修改已确认的规范',
      ],
      'acu-review 技能',
    );

    const template = read('skills', 'acu-review', 'references', 'review-template.md');
    expectPhrases(
      template,
      [
        '## 外部与观察验收',
        '已满足 / 缺失 / 未知',
        '环境变量 ACU_E2E_URL 未设置',
        '代理观察',
        '用户观察',
        '需要用户确认：是',
        '风险接受',
      ],
      '审核报告模板',
    );

    const checklist = read('skills', 'acu-review', 'references', 'review-checklist.md');
    expectPhrases(
      checklist,
      [
        '## 外部与观察验收',
        'prerequisiteStatus',
        '代理观察与用户观察',
        'userConfirmed',
        'verification.prerequisites-missing',
        'verification.confirmation-required',
        '风险接受',
      ],
      '审核检查清单',
    );
  });

  it('提交技能与检查清单保留外部验收阻塞与规范变更要求', () => {
    const commit = read('skills', 'acu-commit', 'SKILL.md');
    expectPhrases(
      commit,
      [
        'verification.prerequisites-missing',
        'verification.confirmation-required',
        '风险接受',
        '外部或观察验收',
        '只能通过修改已确认的规范移除',
      ],
      'acu-commit 技能',
    );
    const checklist = read(
      'skills',
      'acu-commit',
      'references',
      'commit-checklist.md',
    );
    expectPhrases(
      checklist,
      [
        '外部与观察验收',
        '外部前提缺失',
        '外部或观察验收不能由本地测试桩、手写通过或风险接受替代',
        '只能来自已确认规范的修改',
      ],
      '提交检查清单',
    );
  });
});
