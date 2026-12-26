import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILL_DIRECTORY = join(REPOSITORY_ROOT, 'skills', 'acu-tasks');
const SKILL_FILE = join(SKILL_DIRECTORY, 'SKILL.md');
const REFERENCES_DIRECTORY = join(SKILL_DIRECTORY, 'references');

function readSkill() {
  assert.ok(existsSync(SKILL_FILE), 'skills/acu-tasks/SKILL.md 应存在');
  return readFileSync(SKILL_FILE, 'utf8');
}

function readBody(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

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

function expectPhrases(source, phrases, label = '正文') {
  for (const phrase of phrases) {
    assert.ok(source.includes(phrase), `${label}应明确包含“${phrase}”`);
  }
}

describe('/acu-tasks 任务清单技能', () => {
  it('frontmatter 声明仅用户显式调用，中文 description 提到 /acu-tasks，license 为 MIT', () => {
    const source = readSkill();
    const frontmatter = readFrontmatter(source);

    assert.equal(frontmatter.name, 'acu-tasks');
    assert.equal(frontmatter['disable-model-invocation'], true);
    assert.equal(frontmatter.license, 'MIT');
    assert.equal(typeof frontmatter.description, 'string');
    const description = frontmatter.description.trim();
    assert.ok(description.length > 0 && description.length <= 1024);
    assert.match(description, /[\u4e00-\u9fff]/u, 'description 必须是中文');
    assert.ok(description.includes('/acu-tasks'), 'description 应写明 /acu-tasks');

    const body = readBody(source);
    assert.ok(body.trimEnd().split(/\r?\n/).length <= 500, '正文应不超过 500 行');
  });

  it('按固定章节组织，先读磁盘上下文，再拆分任务并校验', () => {
    const source = readBody(readSkill());
    const headings = ['## 适用条件', '## 必读文件', '## 步骤', '## 产物模板与引用', '## 阶段闸门摘要'];
    const positions = headings.map((heading) => source.indexOf(heading));
    for (const [index, position] of positions.entries()) {
      assert.ok(position >= 0, `正文应有“${headings[index]}”章节`);
    }
    for (let index = 1; index < positions.length; index += 1) {
      assert.ok(positions[index - 1] < positions[index], `章节顺序应为：${headings.join(' → ')}`);
    }

    const sourceWithFrontmatter = readSkill();
    expectPhrases(sourceWithFrontmatter, [
      '/acu-tasks',
      '显式',
      'proposal.md',
      'design.md',
      '规范增量',
      'acu/changes/',
      'acu/specs/',
      'acu/config.yaml',
      'acu/constitution.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      '多个活跃变更',
      '从磁盘读取',
      '确认',
    ]);
    assert.match(source, /多个活跃变更[\s\S]{0,160}(?:选择|确认)/, '多个活跃变更时必须先让用户选择');

    const contextAt = source.indexOf('## 必读文件');
    const stepsAt = source.indexOf('## 步骤');
    const writeAt = source.indexOf('tasks.md', stepsAt);
    assert.ok(contextAt >= 0 && stepsAt > contextAt, '应先列必读文件，再进入步骤');
    assert.ok(writeAt > stepsAt, '应在读取上下文之后再写入 tasks.md');
  });

  it('任务语法使用稳定编号、复选框与三个必需字段，并规定拆分与依赖覆盖规则', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '稳定编号',
      'T1',
      'T2',
      '**T1**',
      '**T2**',
      '- [ ]',
      '- [x]',
      '对应需求：',
      '依赖：',
      '验证：',
      '`无`',
      '编号更小',
      '循环',
      '删除',
      '新增或修改',
      '至少被一个任务',
      '垂直切片',
      '可独立验证',
      '验证标准',
    ]);
    assert.match(source, /依赖[\s\S]{0,160}(?:编号更小|更小)/, '必须说明依赖只能指向编号更小的任务');
    assert.match(source, /每个新增或修改需求[\s\S]{0,120}至少被一个任务/, '必须说明新增/修改需求的覆盖要求');
    assert.match(source, /删除的需求不得被引用|删除需求不得引用/, '必须说明删除需求不可引用');
    assert.match(source, /不得重排|不得重新编号|保持稳定/, '更新清单时必须保持既有任务编号稳定');
  });

  it('此阶段只写 tasks.md，不改业务代码、测试、依赖、配置或上游产物', () => {
    const source = readBody(readSkill());
    expectPhrases(source, ['只写入', 'tasks.md', '业务代码', '测试', '依赖', '配置', 'design.md', '规范增量']);
    assert.match(source, /不(?:得|要)?修改业务代码|不改业务代码/, '应明确不修改业务代码');
    assert.match(source, /只(?:写入|改)[\s\S]{0,120}tasks\.md/, '应明确本阶段只写 tasks.md');
    assert.match(source, /不(?:要)?自动调用/, '阶段结尾必须明确不要自动调用下一技能');
    assert.match(source, /\/acu-implement/, '下一阶段建议应为 /acu-implement');
  });

  it('要求用 acu validate --change 校验，先解析本地 CLI 并提供 npx 与离线的中文回退', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      'acu validate --change <change-id>',
      'npx --yes ai-coding-universe validate --change <change-id>',
      '未运行 acu validate',
      '手工',
      '中文',
      '校验通过',
      '全部',
    ]);
    assert.match(source, /CLI 无法运行[\s\S]{0,180}未运行 acu validate/, 'CLI 不可用时必须诚实说明未校验');
  });

  it('阶段闸门展示任务总数与编号顺序，等待用户确认后才建议进入实现', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '完成了什么',
      '关键决定',
      '待确认事项',
      '下一阶段建议',
      '任务总数',
      '编号顺序',
      '任务顺序',
    ]);
    assert.match(source, /任务总数[\s\S]{0,160}任务顺序|任务总数[\s\S]{0,160}编号顺序/, '应展示任务总数与顺序');
    assert.match(source, /用户(?:明确)?确认[\s\S]{0,180}\/acu-implement|确认后才[\s\S]{0,120}\/acu-implement/, '确认后才建议进入实现');
    assert.match(source, /不(?:要|得)?(?:自动|直接)开始实现|不自动推进|不得自动推进/, '阶段结尾不得自动开始实现');
  });

  it('模板与指南都在本技能 references/ 内、非空且不越出技能目录', () => {
    const source = readBody(readSkill());
    const referenced = new Set(
      [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
    );
    for (const reference of referenced) {
      const absolutePath = join(SKILL_DIRECTORY, reference);
      assert.ok(existsSync(absolutePath), `正文引用的 ${reference} 应位于本技能目录内`);
      assert.ok(statSync(absolutePath).isFile(), `${reference} 必须是文件`);
      assert.ok(readFileSync(absolutePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }
    for (const required of ['references/tasks-template.md', 'references/task-breakdown-guidance.md']) {
      assert.ok(referenced.has(required), `正文应引用 ${required}`);
      assert.ok(existsSync(join(SKILL_DIRECTORY, required)), `acu-tasks 应包含 ${required}`);
    }
    for (const file of [
      SKILL_FILE,
      ...[...referenced].map((reference) => join(SKILL_DIRECTORY, reference)),
    ]) {
      assert.ok(!readFileSync(file, 'utf8').includes('../'), `${file} 不得用 ../ 跳出技能目录`);
    }

    const template = readFileSync(join(REFERENCES_DIRECTORY, 'tasks-template.md'), 'utf8');
    expectPhrases(
      template,
      [
        '# 任务清单：',
        '**T1**',
        '**T2**',
        '对应需求：',
        '依赖：无',
        '依赖：T1',
        '验证：',
        'REQ-<AREA>-001',
        '- [ ]',
        '- [x]',
        '稳定编号',
        '已完成',
      ],
      '任务模板',
    );

    const guidance = readFileSync(
      join(REFERENCES_DIRECTORY, 'task-breakdown-guidance.md'),
      'utf8',
    );
    expectPhrases(
      guidance,
      [
        '垂直切片',
        '可独立验证',
        '稳定编号',
        '不得重新编号',
        '新增或修改',
        '删除',
        '编号更小',
        '循环',
        '验证',
        '关联命令',
        '[x]',
        '[ ]',
        '未运行 acu validate',
        '不修改业务代码',
      ],
      '拆分指南',
    );
  });

  it('模板与技能说明何时声明验证项、何时关联多个任务，以及任务完成与当前验证通过的区别', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '## 验证项',
      'V1',
      '证据方式：',
      '工具执行',
      '观察证据',
      '通过标准：',
      '关联任务：',
      '环境：外部',
      '环境前提：',
      '观察方式：',
      '任务完成',
      '当前验证通过',
      '复选框',
      '未运行',
      '多个任务',
      '一个任务',
      'acu verification --change <change-id> --json',
      'acu verify --change <change-id> --item <V#>',
      '命令：',
      '不写证据',
      '证据过期',
    ]);
    assert.match(source, /为本次变更[\s\S]{0,100}声明验证项/, '应说明何时声明验证项');
    assert.match(
      source,
      /多个任务[\s\S]{0,140}(?:同一|共同)[\s\S]{0,120}验证项|一项[^\n]{0,80}多个任务/,
      '应说明多个任务共同对应一项验证时在同一验证项中关联多个任务',
    );
    assert.match(
      source,
      /\[x\][\s\S]{0,180}(?:不|不能|不得|并不)[\s\S]{0,80}当前验证通过/,
      '应说明任务完成复选框不等于当前验证通过',
    );

    const template = readFileSync(join(REFERENCES_DIRECTORY, 'tasks-template.md'), 'utf8');
    expectPhrases(
      template,
      [
        '## 验证项',
        '### V1',
        '### V2',
        '证据方式：工具执行',
        '证据方式：观察证据',
        '通过标准：',
        '关联任务：T1',
        '关联任务：T1、T2',
        '对应需求：',
        '环境：外部',
        '环境前提：',
        '观察方式：',
        '任务完成',
        '当前验证通过',
        '未运行',
        '多个任务',
        'acu verification --change <change-id> --json',
        '命令：',
        'acu verify --change <change-id> --item <V#>',
      ],
      '含验证项的任务模板',
    );

    const guidance = readFileSync(
      join(REFERENCES_DIRECTORY, 'task-breakdown-guidance.md'),
      'utf8',
    );
    expectPhrases(
      guidance,
      [
        '验证项',
        '命令：',
        'acu verify --change <change-id> --item <V#>',
        'V1',
        '证据方式：',
        '通过标准：',
        '关联任务：',
        '观察证据',
        '环境：外部',
        '环境前提：',
        '观察方式：',
        '多个任务',
        '任务完成',
        '当前验证通过',
        '未运行',
      ],
      '拆分指南',
    );
  });

  it('预计新增或修改检查脚本的任务必须安排预检、用户确认登记与随后取得实际证据的步骤', () => {
    const source = readBody(readSkill());
    expectPhrases(source, [
      '新增或修改检查脚本',
      '登记步骤',
      '`acu verification --change <change-id> --json`',
      '`acu check-decision --change <change-id> --candidate <candidate-id> --decision register --confirm`',
      '`--decision not-applicable --confirm`',
      '用户明确确认',
      '不得自动修改 `acu/config.yaml`',
      '未决',
      '不适用',
      '必须取得实际验证证据',
    ]);
    assert.match(
      source,
      /新增或修改检查脚本[\s\S]{0,260}登记步骤/,
      '任务清单作者必须为新增或修改检查脚本安排登记步骤',
    );
    assert.match(
      source,
      /登记步骤[\s\S]{0,500}`acu verification --change <change-id> --json`/,
      '登记的验证步骤必须从同一只读预检开始',
    );
    for (const [label, text] of [
      ['任务模板', readFileSync(join(REFERENCES_DIRECTORY, 'tasks-template.md'), 'utf8')],
      ['拆分指南', readFileSync(join(REFERENCES_DIRECTORY, 'task-breakdown-guidance.md'), 'utf8')],
    ]) {
      expectPhrases(
        text,
        [
          '新增或修改检查脚本',
          '登记步骤',
          '`acu verification --change <change-id> --json`',
          '`acu check-decision --change <change-id> --candidate <candidate-id> --decision register --confirm`',
          '`--decision not-applicable --confirm`',
          '用户明确确认',
        ],
        label,
      );
    }
  });
});
