import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  collectConfigLinks,
  findBrokenLinks,
  linkResolves,
} from '../scripts/docs-links.mjs';
import { REPOSITORY_ROOT, createTempProject } from './support/temp-project.mjs';

const SKILLS = [
  'acu-init',
  'acu-discuss',
  'acu-spec',
  'acu-prototype',
  'acu-tasks',
  'acu-implement',
  'acu-bugfix',
  'acu-review',
  'acu-commit',
  'acu-push',
  'acu-help',
];

const SITE_DIRECTORY = join(REPOSITORY_ROOT, 'site');
const CONFIG_FILE = join(SITE_DIRECTORY, '.vitepress', 'config.mjs');
const EXAMPLE_DIRECTORY = join(SITE_DIRECTORY, 'examples', 'filter-bookmarks-by-tag');
const CHANGE_ID = 'filter-bookmarks-by-tag';

/** 读取仓库内相对路径的文本；找不到文件时给出清晰的断言信息。 */
function read(relativePath) {
  const absolutePath = join(REPOSITORY_ROOT, relativePath);
  assert.ok(existsSync(absolutePath), `缺少文件：${relativePath}`);
  return readFileSync(absolutePath, 'utf8');
}

/** 读取中文文档并确认它确实包含中文。 */
function readChinese(relativePath) {
  const text = read(relativePath);
  assert.match(text, /[\u4e00-\u9fff]/u, `${relativePath} 应为中文文档`);
  return text;
}

const README = read('README.md');
const QUICK_START = readChinese('site/guide/quick-start.md');
const INSTALLATION = readChinese('site/guide/installation.md');
const WORKFLOW = readChinese('site/guide/workflow.md');
const ARTIFACTS = readChinese('site/reference/artifacts.md');
const EXAMPLE = readChinese('site/guide/example.md');
const ACKNOWLEDGEMENTS = readChinese('site/guide/acknowledgements.md');
const SCOPE = readChinese('site/guide/scope.md');

describe('文档契约：README', () => {
  it('用中文说明 ACU 简介、核心概念、三档流程、缺陷修复路径与十一个入口技能', () => {
    assert.match(README, /[\u4e00-\u9fff]/u);
    for (const phrase of ['简介', '核心概念', '小改动', '中等变更', '大功能']) {
      assert.ok(README.includes(phrase), `README 应包含「${phrase}」`);
    }
    for (const skill of SKILLS) {
      assert.ok(
        README.includes(`/${skill}`),
        `README 应列出入口技能 /${skill}`,
      );
    }
  });

  it('给出可以照着执行的安装与快速开始命令，并与当前 CLI 一致', () => {
    for (const command of [
      'npx ai-coding-universe init --agent dsh --yes',
      'acu status',
      'acu validate',
      'acu status --json',
      'acu archive <change-id>',
    ]) {
      assert.ok(README.includes(command), `README 应包含命令「${command}」`);
    }
    for (const step of ['/acu-init', '/acu-discuss', '/acu-commit', '/acu-push']) {
      assert.ok(README.includes(step), `README 的起步步骤应包含 ${step}`);
    }
    assert.match(README, /--agent/, 'README 应说明 --agent 选项');
    assert.match(README, /文档站/, 'README 应说明文档站入口或本地构建方式');
    assert.ok(
      README.includes('site/guide/quick-start.md'),
      'README 应链接到本地文档站页面（尚未部署前不使用虚构线上地址）',
    );
  });

  it('说明状态 JSON 的稳定字段，以及提交、推送和归档的当前边界', () => {
    for (const field of ['version', 'ok', 'configured', 'changes']) {
      assert.ok(README.includes(field), `README 应说明 status JSON 字段 ${field}`);
    }
    for (const field of ['id', 'title', 'size', 'stage', 'tasks', 'next', 'reason']) {
      assert.ok(README.includes(field), `README 应说明每个变更的 ${field} 字段`);
    }
    for (const phrase of ['不自动推送', '不创建 PR/MR', 'issue tracker', 'acu archive']) {
      assert.ok(README.includes(phrase), `README 应说明边界「${phrase}」`);
    }
  });

  it('包含文档站入口、MIT 许可证与致谢章节', () => {
    for (const phrase of ['MIT', 'LICENSE', '致谢', '灵感来源']) {
      assert.ok(README.includes(phrase), `README 应包含「${phrase}」`);
    }
    for (const url of [
      'https://github.com/mattpocock/skills',
      'https://github.com/Fission-AI/OpenSpec',
      'https://github.com/github/spec-kit',
    ]) {
      assert.ok(README.includes(url), `README 应链接到 ${url}`);
    }
    assert.match(README, /原创中文重写|原创中文/, '致谢应说明是原创中文重写');
  });

  it('列出第一版不包含的全部范围', () => {
    for (const item of [
      '/acu-mvp',
      '/acu-pr',
      'issue tracker',
      '平台专属插件',
      'Web UI',
      '自动模式',
      '英文文档',
      '服务器',
    ]) {
      assert.ok(README.includes(item), `README 的第一版边界应包含「${item}」`);
    }
  });
});

describe('文档契约：VitePress 文档站', () => {
  it('六个部分页面与首页都存在且为中文', () => {
    for (const relativePath of [
      'site/index.md',
      'site/guide/quick-start.md',
      'site/guide/workflow.md',
      'site/guide/installation.md',
      'site/guide/example.md',
      'site/reference/artifacts.md',
      'site/reference/skills/index.md',
      'site/guide/cli.md',
      'site/guide/scope.md',
      'site/guide/acknowledgements.md',
    ]) {
      const text = readChinese(relativePath);
      assert.ok(text.trim().length > 0, `${relativePath} 不能为空`);
    }
    assert.ok(existsSync(CONFIG_FILE), '缺少 VitePress 配置 site/.vitepress/config.mjs');
  });

  it('package.json 提供 docs:build 脚本并声明 VitePress devDependency', () => {
    const manifest = JSON.parse(read('package.json'));
    assert.match(
      String(manifest.scripts?.['docs:build'] ?? ''),
      /build-docs\.mjs/,
      'docs:build 应通过 scripts/build-docs.mjs 调用 VitePress 构建',
    );
    assert.ok(
      existsSync(join(REPOSITORY_ROOT, 'scripts', 'build-docs.mjs')),
      '应存在文档站构建脚本 scripts/build-docs.mjs',
    );
    assert.ok(
      manifest.devDependencies?.vitepress,
      'VitePress 应声明在 devDependencies 中',
    );
    assert.match(
      String(manifest.scripts?.['check:docs-links'] ?? ''),
      /check-docs-links/,
      '应提供独立的站内链接检查脚本入口',
    );
    for (const required of ['dist', 'skills', 'README.md', 'LICENSE']) {
      assert.ok(
        manifest.files?.includes(required),
        `files 应显式包含 ${required}，发布包由白名单决定`,
      );
    }
  });

  it('配置声明中文语言、合理的 base 与覆盖六个部分的导航', async () => {
    const configSource = read('site/.vitepress/config.mjs');
    assert.match(configSource, /zh-CN/, 'VitePress 配置应声明中文语言');
    assert.match(configSource, /base:/, 'VitePress 配置应声明 base 以适配后续 GitHub Pages');
    for (const link of [
      '/guide/quick-start',
      '/guide/workflow',
      '/guide/installation',
      '/guide/example',
      '/reference/artifacts',
      '/reference/skills/',
    ]) {
      assert.ok(configSource.includes(link), `导航或侧边栏应包含 ${link}`);
    }
    const links = await collectConfigLinks(CONFIG_FILE);
    assert.ok(links.length > 0, '配置中应能收集到导航或侧边栏链接');
    for (const link of links) {
      assert.ok(
        linkResolves(SITE_DIRECTORY, link),
        `配置中的链接应指向存在的页面：${link}`,
      );
    }
    for (const skill of SKILLS) {
      assert.ok(
        links.some((link) => link.includes(`/reference/skills/${skill}`)),
        `侧边栏应包含 ${skill} 参考页`,
      );
    }
  });

  it('所有站内 Markdown 相对链接都指向存在的页面或资源', () => {
    const broken = findBrokenLinks(SITE_DIRECTORY);
    assert.deepEqual(
      broken,
      [],
      `存在失效的站内链接：\n${broken.map((link) => `${link.file}:${link.line} -> ${link.target}`).join('\n')}`,
    );
  });

  it('快速开始覆盖安装、/acu-init、/acu-discuss 与状态校验命令', () => {
    const quickStart = readChinese('site/guide/quick-start.md');
    for (const phrase of [
      'npx ai-coding-universe init',
      '/acu-init',
      '/acu-discuss',
      'acu status',
      'acu validate',
      'docs:build',
    ]) {
      assert.ok(quickStart.includes(phrase), `快速开始应包含「${phrase}」`);
    }
  });

  it('说明 /acu-init 的 acu/ 自有约定层、ACU 受管区块与领域文档边界', () => {
    for (const phrase of [
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'ACU 受管区块',
    ]) {
      assert.ok(README.includes(phrase), `README 应说明 /acu-init 的约定层「${phrase}」`);
    }
    const initPage = readChinese('site/reference/skills/acu-init.md');
    for (const phrase of [
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
      '<!-- acu-workflow:start -->',
      'AGENTS.md',
      'CLAUDE.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'triage-labels.md',
      '只应用你确认的修改',
      '先解析本地 CLI',
      '`node_modules/.bin/acu`',
    ]) {
      assert.ok(initPage.includes(phrase), `/acu-init 参考页应包含「${phrase}」`);
    }
    const quickStart = readChinese('site/guide/quick-start.md');
    for (const phrase of [
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
      '<!-- acu-workflow:start -->',
      'CLAUDE.md',
      'acu/specs/',
      'acu/GLOSSARY.md',
    ]) {
      assert.ok(quickStart.includes(phrase), `快速开始应说明「${phrase}」`);
    }
    for (const phrase of ['acu/agents/', 'acu/GLOSSARY.md', 'acu/adr/', 'ACU 受管区块']) {
      assert.ok(WORKFLOW.includes(phrase), `工作流总览应说明「${phrase}」`);
    }
    for (const phrase of [
      'acu/agents/',
      'entry-block-template.md',
      'triage-labels.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      '<!-- acu-workflow:start -->',
    ]) {
      assert.ok(ARTIFACTS.includes(phrase), `产物格式页应说明「${phrase}」`);
    }
    const index = readChinese('site/reference/skills/index.md');
    for (const phrase of ['acu/agents/', 'ACU 受管区块']) {
      assert.ok(index.includes(phrase), `命令总览应说明「${phrase}」`);
    }
  });

  it('说明初始化只记录长期原则，检查配置作为当前事实由后续阶段重新读取', () => {
    for (const phrase of ['长期适用', '当前配置事实', '后续阶段每次从真实项目重新读取']) {
      assert.ok(README.includes(phrase), `README 应说明「${phrase}」`);
    }

    const initPage = readChinese('site/reference/skills/acu-init.md');
    for (const phrase of [
      '只记录长期适用的原则与约定',
      '当前配置事实',
      '后续阶段每次从真实项目重新读取',
      '已有并经确认的检查命令仍按原规则',
    ]) {
      assert.ok(initPage.includes(phrase), `/acu-init 参考页应说明「${phrase}」`);
    }

    for (const phrase of [
      '只记录长期适用的原则与约定',
      '当前配置事实',
      '后续阶段每次从真实项目重新读取',
      '已有',
    ]) {
      assert.ok(QUICK_START.includes(phrase), `快速开始应说明「${phrase}」`);
    }

    for (const phrase of ['只记录长期适用', '当前配置事实', '后续阶段每次从真实项目重新读取']) {
      assert.ok(ARTIFACTS.includes(phrase), `产物格式页应说明「${phrase}」`);
    }
  });

  it('文档站各阶段技能页都先解析本地 CLI，再回退 npx', () => {
    for (const skill of SKILLS) {
      const page = readChinese(`site/reference/skills/${skill}.md`);
      const npxIndex = page.indexOf('npx --yes ai-coding-universe');
      if (npxIndex === -1) {
        continue;
      }
      const localIndex = page.indexOf('本地 CLI');
      assert.notEqual(localIndex, -1, `${skill} 页面应说明先解析本地 CLI`);
      assert.ok(localIndex < npxIndex, `${skill} 页面应把本地 CLI 规则写在 npx 回退之前`);
    }
    const cliGuide = readChinese('site/guide/cli.md');
    assert.ok(
      cliGuide.indexOf('本地 CLI') < cliGuide.indexOf('npx --yes ai-coding-universe'),
      'CLI 参考页应说明本地 CLI 优先于 npx 回退',
    );
    assert.ok(
      readChinese('site/reference/skills/index.md').includes('本地 CLI'),
      '技能总览应统一说明本地 CLI 优先规则',
    );
  });

  it('没有留下 TODO、TBD 等未完成项或示例占位 URL', () => {
    const pages = [
      'README.md',
      'site/index.md',
      'site/guide/quick-start.md',
      'site/guide/workflow.md',
      'site/guide/installation.md',
      'site/guide/example.md',
      'site/guide/cli.md',
      'site/guide/scope.md',
      'site/guide/acknowledgements.md',
      'site/reference/artifacts.md',
      'site/reference/skills/index.md',
      ...SKILLS.map((skill) => `site/reference/skills/${skill}.md`),
    ];
    for (const page of pages) {
      const text = read(page);
      assert.doesNotMatch(text, /\bTODO\b|\bTBD\b|待补充|待完善|https?:\/\/example\.(?:com|org)/u, `${page} 不应包含未完成标记`);
    }
  });
});

describe('文档契约：命令参考与安装指南', () => {
  for (const skill of SKILLS) {
    it(`${skill} 参考页含用途、典型输入、典型输出、前置条件与下一步`, () => {
      const text = readChinese(`site/reference/skills/${skill}.md`);
      assert.ok(text.includes(`/${skill}`), `${skill} 参考页应说明调用入口 /${skill}`);
      assert.match(text, /仅由用户显式调用|仅用户显式调用/, `${skill} 参考页应说明仅由用户显式调用`);
      for (const heading of ['## 用途', '## 典型输入', '## 典型输出', '## 前置条件', '## 下一步']) {
        assert.ok(text.includes(heading), `${skill} 参考页缺少「${heading}」`);
      }
    });
  }

  it('命令总览列出全部十一个入口技能', () => {
    const index = readChinese('site/reference/skills/index.md');
    for (const skill of SKILLS) {
      assert.ok(index.includes(`/${skill}`), `命令总览应包含 /${skill}`);
    }
  });

  it('安装指南给出七个平台的平台标识与项目级、用户级目录映射', () => {
    const expected = [
      ['dsh', '.agents/skills', '~/.agents/skills'],
      ['claude-code', '.claude/skills', '~/.claude/skills'],
      ['codex', '.agents/skills', '~/.agents/skills'],
      ['cursor', '.agents/skills', '~/.agents/skills'],
      ['github-copilot', '.github/skills', '~/.copilot/skills'],
      ['gemini-cli', '.agents/skills', '~/.agents/skills'],
      ['opencode', '.agents/skills', '~/.agents/skills'],
    ];
    const lines = INSTALLATION.split(/\r?\n/u);
    for (const [id, projectDir, globalDir] of expected) {
      const row = lines.find((line) => line.startsWith(`| \`${id}\` |`));
      assert.ok(row, `安装指南的目录映射表应包含平台 ${id} 的独立表格行`);
      assert.ok(row.includes(projectDir), `平台 ${id} 的项目级目录应为 ${projectDir}`);
      assert.ok(row.includes(globalDir), `平台 ${id} 的用户级目录应为 ${globalDir}`);
    }
  });

  it('安装指南覆盖所有安装选项、替代安装、手动复制与平台兼容边界', () => {
    for (const phrase of [
      '--agent',
      '--global',
      '--copy',
      '--link',
      '--yes',
      '--agent all',
      'npx skills add',
      '手动复制',
      'AGENTS.md',
      'CLAUDE.md',
      'disable-model-invocation',
      'acu update',
      '~/.copilot/skills',
    ]) {
      assert.ok(INSTALLATION.includes(phrase), `安装指南应包含「${phrase}」`);
    }
    for (const url of [
      'https://agentskills.io',
      'https://code.claude.com/docs/en/skills',
      'https://developers.openai.com/codex/skills',
      'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills',
      'https://geminicli.com/docs/cli/skills/',
      'https://opencode.ai/docs/skills/',
      'https://cursor.com/docs/skills',
    ]) {
      assert.ok(INSTALLATION.includes(url), `安装指南应提供官方资料链接 ${url}`);
    }
  });

  it('安装指南把 --global 不写项目文件与之后运行 /acu-init 补齐产物连起来', () => {
    const lines = INSTALLATION.split(/\r?\n/u);
    const globalRow = lines.find((line) => line.startsWith('| `--global` |'));
    const step5 = lines.find((line) => /^5\. /u.test(line));
    assert.ok(globalRow, '安装选项表应有 --global 行');
    assert.ok(step5, '安装副作用应保留步骤 5');

    for (const [label, text] of [
      ['--global 选项说明', globalRow],
      ['步骤 5', step5],
    ]) {
      for (const phrase of [
        '--global',
        '不写当前项目的任何文件',
        '/acu-init',
        '目录骨架',
        'acu/agents/',
        'ACU 受管区块',
      ]) {
        assert.ok(text.includes(phrase), `${label}应写明「${phrase}」`);
      }
    }
  });
});

describe('文档契约：工作流、产物与示例', () => {
  it('工作流总览覆盖三档流程、阶段闸门、提交与推送边界', () => {
    for (const phrase of [
      '小改动',
      '中等变更',
      '大功能',
      '/acu-prototype',
      '阶段闸门',
      '跳过',
      '不自动推送',
      '/acu-push',
      '不创建 PR/MR',
      '主规格',
      '规范增量',
    ]) {
      assert.ok(WORKFLOW.includes(phrase), `工作流总览应包含「${phrase}」`);
    }
  });

  it('文档说明症状驱动的缺陷修复路径、诊断记录与先红后改边界', () => {
    for (const phrase of [
      '缺陷修复',
      '/acu-bugfix',
      '反馈回路',
      '诊断记录',
      '先红后改',
      '根因',
      '回归保护',
      '受阻',
      '已修复',
      '不经过常规需求讨论、规范设计或任务清单',
    ]) {
      assert.ok(WORKFLOW.includes(phrase), `工作流总览应包含缺陷修复说明「${phrase}」`);
    }
    for (const phrase of [
      'diagnosis.md',
      '# 缺陷诊断：<change-id>',
      '- 状态：已修复',
      '## 症状与期望',
      '## 反馈回路',
      '## 复现与最小化',
      '## 假设与证据',
      '## 根因',
      '## 修复与回归保护',
      '## 验证',
      '## 清理',
      '已定位',
      '受阻',
      '缺陷修复 → 审核 → 提交',
    ]) {
      assert.ok(ARTIFACTS.includes(phrase), `产物格式页应包含诊断记录规则「${phrase}」`);
    }
    assert.ok(QUICK_START.includes('/acu-bugfix'), '快速开始应说明缺陷修复入口');
  });

  it('产物格式页覆盖 proposal、规范增量、design、tasks、review、config 与主规格', () => {
    for (const phrase of [
      'proposal.md',
      'design.md',
      'tasks.md',
      'review.md',
      'config.yaml',
      '## 新增需求',
      '## 修改需求',
      '## 删除需求',
      '#### 验收场景',
      '- [ ] **T1**',
      '- [x] **T1**',
      '- 结论：通过',
      '- 结论：阻塞',
      '对应需求',
      '依赖',
      '验证',
      'REQ-<AREA>-<NNN>',
      '主规格',
      '归档',
      '基线提交',
      '未配置',
    ]) {
      assert.ok(ARTIFACTS.includes(phrase), `产物格式页应包含「${phrase}」`);
    }
  });

  it('完整示例走查嵌入示例产物并标明每个阶段的用户确认点', () => {
    for (const phrase of [
      'filter-bookmarks-by-tag',
      '中等变更',
      '用户确认',
      'proposal.md',
      'design.md',
      'tasks.md',
      'review.md',
      '修改需求',
      '新增需求',
      '归档',
      '主规格',
      '/acu-discuss',
      '/acu-spec',
      '/acu-tasks',
      '/acu-implement',
      '/acu-review',
      '/acu-commit',
      '/acu-push',
      'acu archive filter-bookmarks-by-tag',
    ]) {
      assert.ok(EXAMPLE.includes(phrase), `示例走查应包含「${phrase}」`);
    }
    for (const snippet of [
      '@/examples/filter-bookmarks-by-tag/before/acu/specs/bookmarks/spec.md',
      '@/examples/filter-bookmarks-by-tag/change/proposal.md',
      '@/examples/filter-bookmarks-by-tag/change/specs/bookmarks/spec.md',
      '@/examples/filter-bookmarks-by-tag/change/design.md',
      '@/examples/filter-bookmarks-by-tag/change/tasks.md',
      '@/examples/filter-bookmarks-by-tag/change/review.md',
      '@/examples/filter-bookmarks-by-tag/after/acu/specs/bookmarks/spec.md',
    ]) {
      assert.ok(EXAMPLE.includes(snippet), `示例走查应通过代码片段引用 ${snippet}`);
    }
  });

  it('完整示例走查是 Git 示例：提案与审核报告使用同一基线提交，不再声称示例项目不是 Git 仓库', () => {
    const proposal = readChinese(`site/examples/${CHANGE_ID}/change/proposal.md`);
    const review = readChinese(`site/examples/${CHANGE_ID}/change/review.md`);
    const baseline = /^- 基线提交：([0-9a-f]{7,40})$/mu.exec(proposal)?.[1];
    assert.ok(baseline, '示例提案应记录 Git 基线 SHA');
    assert.ok(
      review.includes(`比较基线：Git 提交 \`${baseline}\``),
      '示例审核报告的比较基线应与提案的基线提交一致',
    );
    assert.ok(EXAMPLE.includes(`\`${baseline}\``), '走查正文应说明示例的基线提交');
    assert.match(EXAMPLE, /git init/, '走查应说明非 Git 项目如何满足提交前置条件');
    for (const text of [proposal, review, EXAMPLE]) {
      assert.equal(
        /不使用 Git|未使用 Git|未初始化 Git/.test(text),
        false,
        '示例不应再声称不使用 Git',
      );
    }
  });

  it('示例产物能被当前 CLI 校验、推断状态并归档，归档后主规格与示例一致', () => {
    const project = createTempProject();
    try {
      cpSync(join(EXAMPLE_DIRECTORY, 'before'), project.root, { recursive: true });
      cpSync(
        join(EXAMPLE_DIRECTORY, 'change'),
        join(project.root, 'acu', 'changes', CHANGE_ID),
        { recursive: true },
      );

      const validation = project.run(['validate']);
      assert.equal(validation.status, 0, validation.stderr);

      const statusResult = project.run(['status', '--json']);
      assert.equal(statusResult.status, 0, statusResult.stderr);
      const status = JSON.parse(statusResult.stdout);
      assert.deepEqual(Object.keys(status).sort(), ['changes', 'configured', 'ok', 'version']);
      assert.equal(status.ok, true);
      assert.equal(status.configured, true);
      const change = status.changes[0];
      assert.deepEqual(Object.keys(change).sort(), [
        'id',
        'migration',
        'next',
        'reason',
        'size',
        'stage',
        'tasks',
        'title',
      ]);
      assert.equal(change.id, CHANGE_ID);
      assert.equal(change.size, '中');
      assert.equal(change.next, '/acu-commit');
      assert.deepEqual(change.tasks, { done: 3, total: 3 });

      const archive = project.run(['archive', CHANGE_ID, '--json']);
      assert.equal(archive.status, 0, archive.stderr);
      const result = JSON.parse(archive.stdout);
      assert.deepEqual(Object.keys(result).sort(), [
        'archivedTo',
        'capabilities',
        'changeId',
        'mainSpecs',
        'ok',
        'version',
      ]);
      assert.equal(result.archivedTo, `acu/archive/${CHANGE_ID}`);
      assert.deepEqual(result.capabilities, ['bookmarks']);
      assert.deepEqual(result.mainSpecs, ['acu/specs/bookmarks/spec.md']);

      assert.equal(
        project.read('acu/specs/bookmarks/spec.md').replace(/\r\n/g, '\n'),
        readFileSync(
          join(EXAMPLE_DIRECTORY, 'after', 'acu', 'specs', 'bookmarks', 'spec.md'),
          'utf8',
        ).replace(/\r\n/g, '\n'),
      );
      assert.equal(project.exists(`acu/changes/${CHANGE_ID}`), false);
      assert.equal(
        project.read(`acu/archive/${CHANGE_ID}/specs/bookmarks/spec.md`).replace(/\r\n/g, '\n'),
        readFileSync(
          join(EXAMPLE_DIRECTORY, 'change', 'specs', 'bookmarks', 'spec.md'),
          'utf8',
        ).replace(/\r\n/g, '\n'),
      );
    } finally {
      project.cleanup();
    }
  });
});

describe('文档契约：许可证、致谢与第一版边界', () => {
  it('LICENSE 为 MIT，版权人为 ZhimolaoG', () => {
    const license = read('LICENSE');
    assert.match(license, /^MIT License\r?\n/u);
    assert.match(license, /Copyright \(c\) 2026 ZhimolaoG/u);
    assert.match(license, /Permission is hereby granted, free of charge/u);
    assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/u);
  });

  it('致谢页链接三个灵感来源并说明启发了什么，声明是原创中文重写', () => {
    for (const url of [
      'https://github.com/mattpocock/skills',
      'https://github.com/Fission-AI/OpenSpec',
      'https://github.com/github/spec-kit',
    ]) {
      assert.ok(ACKNOWLEDGEMENTS.includes(url), `致谢页应链接到 ${url}`);
    }
    for (const phrase of ['Matt Pocock', 'OpenSpec', 'Spec-Kit', '原创中文重写', '启发']) {
      assert.ok(ACKNOWLEDGEMENTS.includes(phrase), `致谢页应说明「${phrase}」`);
    }
  });

  it('第一版范围页列出全部不包含项', () => {
    for (const item of [
      '/acu-mvp',
      '/acu-pr',
      '/acu-archive',
      'issue tracker',
      '平台专属插件',
      '服务器',
      'Web UI',
      '自动模式',
      '英文文档',
    ]) {
      assert.ok(SCOPE.includes(item), `第一版范围页应包含「${item}」`);
    }
  });
});
