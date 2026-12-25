import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

function readBody(relativePath) {
  const source = readFileSync(join(REPOSITORY_ROOT, relativePath), 'utf8');
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

describe('/acu-implement 依据最新审核重开不实任务的可执行路径', () => {
  it('给出非交互重开命令、原因与关联审核记录，以及连带重开下游的语义', () => {
    const source = readBody('skills/acu-implement/SKILL.md');
    assert.match(
      source,
      /acu reopen --change <change-id> --task <T#> --reason/,
      '必须写明依据最新审核重开的非交互命令与原因参数',
    );
    for (const phrase of [
      '最新审核',
      '不实任务：',
      '关联验证项：',
      'reopens.json',
      '旧执行证据',
      '旧审核',
      '依赖它且已完成的全部后续任务',
      'task.completed-with-incomplete-dependency',
    ]) {
      assert.ok(source.includes(phrase), `实现技能正文应包含「${phrase}」`);
    }
    assert.match(
      source,
      /仅证据过期[\s\S]{0,200}(?:不(?:要|得)?运[行用][^\n]*acu reopen|不重开)[\s\S]{0,200}(?:重新运行|重跑|acu verify)/,
      '仅证据过期时必须重新运行验证而不是重开任务',
    );
  });

  it('重开不自动新增任务：新修复工作须经任务阶段并由用户确认', () => {
    const source = readBody('skills/acu-implement/SKILL.md');
    assert.match(source, /不自动新增任务|不新增、不重排、不重新编号任务|不得自行往 `tasks\.md` 加任务/);
    assert.match(
      source,
      /(?:新增|新的修复|回归任务)[\s\S]{0,240}\/acu-tasks[\s\S]{0,160}用户确认|新增任务[\s\S]{0,200}\/acu-tasks/,
      '新的修复或回归任务必须经 /acu-tasks 由用户确认，不得由实现阶段自动新增',
    );
  });
});

describe('/acu-review 只报告带任务与验证项引用的阻塞，不修改被评审状态', () => {
  it('审核阻塞用「不实任务」与「关联验证项」关联，且审核不得取消勾选或自行新增任务', () => {
    const source = readBody('skills/acu-review/SKILL.md');
    for (const phrase of ['不实任务：', '关联验证项：', '不得取消任务勾选', '不得自行新增任务']) {
      assert.ok(source.includes(phrase), `审核技能正文应包含「${phrase}」`);
    }
    assert.ok(
      source.includes('不改写任务、证据、配置或实现'),
      '审核只读旧契约必须保留',
    );
    assert.match(
      source,
      /(?:仅证据过期|只是证据过期|证据过期)[\s\S]{0,200}(?:不写|不要写|不标)[^\n]{0,60}不实任务/,
      '仅证据过期时不得写成「不实任务」阻塞',
    );
    assert.match(
      source,
      /(?:重开|取消任务完成)[\s\S]{0,120}(?:实现阶段|acu reopen)|(?:实现阶段|acu reopen)[\s\S]{0,120}(?:重开|取消任务完成)/,
      '审核只报告问题，重开由实现阶段依据最新审核执行',
    );
  });
});
