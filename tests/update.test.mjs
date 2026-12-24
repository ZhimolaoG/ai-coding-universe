import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  assertManagedBlockGuides,
  expectedManagedBlock,
  extractManagedBlock,
} from './support/managed-block.mjs';
import { createTempProject, REPOSITORY_ROOT } from './support/temp-project.mjs';

const START = '<!-- acu-workflow:start -->';
const END = '<!-- acu-workflow:end -->';
const PACKAGE_SKILL = join(REPOSITORY_ROOT, 'skills', 'acu-init', 'SKILL.md');
const PACKAGE_SKILLS = readdirSync(join(REPOSITORY_ROOT, 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('acu-'))
  .map((entry) => entry.name)
  .sort();

function occurrences(text, needle) {
  return text.split(needle).length - 1;
}

/** 取快照中 acu/ 下的全部键值，用于断言用户数据逐字节不变。 */
function acuData(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).filter(([key]) => key.startsWith('acu/')));
}

function writeUserData(project) {
  project.write(
    'acu/config.yaml',
    'version: 1\nlanguage: zh-CN\nproject:\n  name: keep-me\n  summary: 用户配置必须保留\nchecks:\n  test: npm test\n',
  );
  project.write('acu/constitution.md', '# 项目原则\r\n\r\n保留用户写的原则。\r\n');
  project.write('acu/specs/auth/spec.md', '# 认证\r\n\r\n### REQ-AUTH-001 登录\r\n');
  project.write(
    'acu/changes/demo-change/proposal.md',
    '# 演示提案\n\n- 变更 ID：demo-change\n- 规模：中\n',
  );
  project.write('acu/changes/demo-change/tasks.md', '# 任务\n\n- [ ] **T1** 保留用户任务\n');
  project.write('acu/archive/old-change/proposal.md', '# 旧提案\n');
}

describe('acu update：刷新 ACU 管理内容并保留用户数据', () => {
  /** @type {ReturnType<typeof createTempProject>} */
  let project;

  beforeEach(() => {
    project = createTempProject();
  });

  afterEach(() => {
    project.cleanup();
  });

  it('没有任何已安装技能时用中文提示并退出 1，不写任何文件', () => {
    project.write('README.md', '# 用户项目\n');
    const before = project.snapshot();

    const result = project.run(['update']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /未找到|未安装/u);
    assert.match(result.stderr, /acu init/, '应提示如何安装');
    assert.deepEqual(project.snapshot(), before, '没有安装时不得创建目录或 AGENTS.md');
  });

  it('--global 找不到安装时同样退出 1 且不创建项目文件', () => {
    const result = project.run(['update', '--global'], { home: 'home' });

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.equal(project.exists('AGENTS.md'), false);
    assert.equal(project.exists('acu'), false);
    assert.equal(project.exists('home/.agents/skills'), false);
  });

  it('刷新被篡改的已安装技能与受管入口区块，配置、原则、规范、提案、任务和归档逐字节不变', () => {
    assert.equal(project.run(['init', '--agent', 'claude-code', '--yes']).status, 0);
    writeUserData(project);

    const installedSkill = '.claude/skills/acu-init/SKILL.md';
    const installedReference = '.claude/skills/acu-init/references/config-template.md';
    project.write(installedSkill, '---\nname: acu-init\ndescription: 旧版本\n---\n\n旧技能内容\n');
    project.write(installedReference, '旧参考文件\n');

    // 在受管区块内写入旧指引，并在区块之后追加用户正文。
    project.write(
      'AGENTS.md',
      `${START}\n旧 ACU 指引\n${END}\n\n## 用户自己的后记\n\n这段不能被改动。\n`,
    );
    project.write('CLAUDE.md', '# Claude 用户说明\n\n请保留。\n');
    const agentsBefore = project.read('AGENTS.md');
    const before = project.snapshot();

    const result = project.run(['update']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /acu-init/, '应报告更新的技能');
    assert.match(result.stdout, /AGENTS\.md/, '应报告更新的入口指引');
    assert.match(result.stdout, /CLAUDE\.md/, '已有 CLAUDE.md 也要刷新');
    assert.match(result.stdout, /\.claude\/skills/, '应报告所在目录');

    assert.equal(project.read(installedSkill), readFileSync(PACKAGE_SKILL, 'utf8'));
    assert.equal(
      project.read(installedReference),
      readFileSync(
        join(REPOSITORY_ROOT, 'skills', 'acu-init', 'references', 'config-template.md'),
        'utf8',
      ),
    );

    const agentsAfter = project.read('AGENTS.md');
    assert.equal(agentsAfter.includes('旧 ACU 指引'), false, '旧的受管内容应被替换');
    assert.equal(occurrences(agentsAfter, START), 1);
    assert.equal(occurrences(agentsAfter, END), 1);
    assert.ok(
      agentsAfter.endsWith('\n\n## 用户自己的后记\n\n这段不能被改动。\n'),
      '受管区块之后的用户正文逐字节保留',
    );
    assert.equal(agentsBefore.includes('## 用户自己的后记'), true);

    const agentsBlock = extractManagedBlock(agentsAfter, 'AGENTS.md');
    assertManagedBlockGuides(agentsBlock, 'update 刷新后的 AGENTS.md 受管区块');
    assert.equal(
      agentsBlock,
      expectedManagedBlock(PACKAGE_SKILLS),
      'update 应把旧区块原地刷新为共享模板的当前内容',
    );

    const claudeAfter = project.read('CLAUDE.md');
    assert.ok(claudeAfter.startsWith('# Claude 用户说明\n\n请保留。\n'), 'CLAUDE.md 原有正文保留');
    assert.equal(occurrences(claudeAfter, START), 1);
    assert.match(claudeAfter, /\/acu-init/);
    const claudeBlock = extractManagedBlock(claudeAfter, 'CLAUDE.md');
    assertManagedBlockGuides(claudeBlock, 'update 刷新后的 CLAUDE.md 受管区块');
    assert.equal(
      claudeBlock,
      expectedManagedBlock(PACKAGE_SKILLS),
      'update 也应把 CLAUDE.md 的区块刷新为共享模板的当前内容',
    );

    const after = project.snapshot();
    assert.deepEqual(acuData(after), acuData(before), 'acu/ 下用户数据必须逐字节不变');
    assert.equal(after['README.md'], before['README.md']);

    const afterFirstUpdate = project.snapshot();
    const second = project.run(['update']);
    assert.equal(second.status, 0, `stdout：${second.stdout}\nstderr：${second.stderr}`);
    assert.deepEqual(project.snapshot(), afterFirstUpdate, '重复 update 应幂等');
  });

  it('update 不创建缺失的 ACU 数据目录（只刷新技能与受管区块）', () => {
    assert.equal(project.run(['init', '--agent', 'dsh', '--yes']).status, 0);
    rmSync(project.path('acu'), { recursive: true, force: true });
    project.write('.agents/skills/acu-init/SKILL.md', '---\nname: acu-init\ndescription: 旧\n---\n旧\n');
    const before = project.snapshot();

    const result = project.run(['update']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.read('.agents/skills/acu-init/SKILL.md'), readFileSync(PACKAGE_SKILL, 'utf8'));
    assert.equal(project.exists('acu'), false, 'update 不得重建或写入 acu/ 数据目录');
    const after = project.snapshot();
    for (const key of Object.keys(before)) {
      if (key.startsWith('acu')) {
        assert.fail(`before 快照不应有 acu 数据：${key}`);
      }
    }
    assert.equal(after['acu/'], undefined);
  });

  it('update 遇到非 ACU 管理的同名技能目录时拒绝覆盖并退出 1，且不写任何文件', () => {
    assert.equal(project.run(['init', '--agent', 'dsh', '--yes']).status, 0);
    project.write(
      '.agents/skills/acu-init/SKILL.md',
      '---\nname: user-own-skill\ndescription: 用户自己的技能\n---\n\n用户内容\n',
    );
    project.write('.agents/skills/acu-init/notes.txt', '用户笔记\n');
    const before = project.snapshot();

    const result = project.run(['update']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /[\u4e00-\u9fff]/u);
    assert.match(result.stderr, /acu-init/);
    assert.match(result.stderr, /停止更新/);
    assert.deepEqual(project.snapshot(), before, '冲突时不得改写技能或受管区块');
  });

  it('--agent 只刷新所选平台的技能目录', () => {
    assert.equal(project.run(['init', '--agent', 'all', '--yes']).status, 0);
    const oldSkill = '---\nname: acu-init\ndescription: 旧\n---\n旧技能\n';
    const paths = {
      agents: '.agents/skills/acu-init/SKILL.md',
      claude: '.claude/skills/acu-init/SKILL.md',
      copilot: '.github/skills/acu-init/SKILL.md',
    };
    for (const path of Object.values(paths)) {
      project.write(path, oldSkill);
    }

    const result = project.run(['update', '--agent', 'claude-code']);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.read(paths.claude), readFileSync(PACKAGE_SKILL, 'utf8'));
    assert.equal(project.read(paths.agents), oldSkill, '未选择的共享目录不应被刷新');
    assert.equal(project.read(paths.copilot), oldSkill, '未选择的 Copilot 目录不应被刷新');
  });

  it('--global 刷新用户级已安装技能，且不在当前项目创建文件', () => {
    const home = { home: 'home' };
    assert.equal(
      project.run(['init', '--agent', 'all', '--global', '--yes'], home).status,
      0,
    );
    project.write(
      'home/.copilot/skills/acu-init/SKILL.md',
      '---\nname: acu-init\ndescription: 旧\n---\n旧技能\n',
    );
    project.write('home/.agents/skills/acu-init/SKILL.md', '---\nname: acu-init\ndescription: 旧\n---\n旧\n');
    const before = project.snapshot();

    const result = project.run(['update', '--global'], home);

    assert.equal(result.status, 0, `stdout：${result.stdout}\nstderr：${result.stderr}`);
    assert.equal(project.read('home/.copilot/skills/acu-init/SKILL.md'), readFileSync(PACKAGE_SKILL, 'utf8'));
    assert.equal(project.read('home/.agents/skills/acu-init/SKILL.md'), readFileSync(PACKAGE_SKILL, 'utf8'));
    assert.equal(project.exists('AGENTS.md'), false, '全局更新不得创建项目入口指引');
    assert.equal(project.exists('acu'), false, '全局更新不得创建项目数据目录');
    const after = project.snapshot();
    assert.equal(after['AGENTS.md'], before['AGENTS.md']);
    assert.equal(after['acu/'], before['acu/']);
    assert.equal(after['README.md'], before['README.md']);

    const second = project.run(['update', '--global'], home);
    assert.equal(second.status, 0, `stdout：${second.stdout}\nstderr：${second.stderr}`);
    assert.deepEqual(project.snapshot(), after, '全局 update 重复运行应幂等');
  });
});
