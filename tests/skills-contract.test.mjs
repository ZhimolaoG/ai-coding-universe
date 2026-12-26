import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const SKILLS_DIRECTORY = join(REPOSITORY_ROOT, 'skills');

/** 列出包内 skills/ 下的 acu-* 技能目录（技能契约只约束这些目录）。 */
function listSkillDirectories() {
  if (!existsSync(SKILLS_DIRECTORY)) {
    return [];
  }
  return readdirSync(SKILLS_DIRECTORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('acu-'))
    .map((entry) => entry.name)
    .sort();
}

function listMarkdownFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listMarkdownFiles(absolutePath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(absolutePath);
    }
  }
  return files;
}

/** 解析 SKILL.md 开头的 YAML frontmatter；解析失败时断言给出可读信息。 */
function readFrontmatter(skill, source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  assert.ok(match, `${skill}/SKILL.md 必须以 --- 包围的 YAML frontmatter 开头`);
  const data = parse(match[1]);
  assert.ok(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    `${skill}/SKILL.md 的 frontmatter 必须是 YAML 映射`,
  );
  return data;
}

describe('包内 acu-* 技能契约', () => {
  it('skills/ 下已经加入 acu-init，且每个技能目录都有 SKILL.md', () => {
    const skills = listSkillDirectories();
    assert.ok(skills.includes('acu-init'), '包内 skills/ 应包含 acu-init 技能目录');
    for (const skill of skills) {
      const skillFile = join(SKILLS_DIRECTORY, skill, 'SKILL.md');
      assert.ok(existsSync(skillFile), `${skill} 技能目录缺少 SKILL.md`);
      assert.ok(statSync(skillFile).isFile(), `${skill}/SKILL.md 必须是文件`);
    }
  });

  it('frontmatter 的 name 与目录一致，description 为中文，仅用户显式调用，并声明 license', () => {
    for (const skill of listSkillDirectories()) {
      const source = readFileSync(join(SKILLS_DIRECTORY, skill, 'SKILL.md'), 'utf8');
      const frontmatter = readFrontmatter(skill, source);

      assert.equal(frontmatter.name, skill, `${skill} 的 name 必须与目录名一致`);
      assert.match(skill, /^acu-[a-z0-9]+(?:-[a-z0-9]+)*$/, '技能名应为 acu- 前缀的小写 kebab-case');
      assert.ok(skill.length <= 64, '技能名不得超过 64 个字符');

      assert.equal(typeof frontmatter.description, 'string', `${skill} 必须有 description`);
      const description = frontmatter.description.trim();
      assert.ok(description.length > 0, `${skill} 的 description 不能为空`);
      assert.ok(description.length <= 1024, `${skill} 的 description 不得超过 1024 个字符`);
      assert.match(description, /[\u4e00-\u9fff]/u, `${skill} 的 description 必须是中文`);
      assert.ok(
        description.includes(`/acu-${skill.slice('acu-'.length)}`),
        `${skill} 的 description 应写明用户显式调用的 /${skill}`,
      );

      assert.equal(
        frontmatter['disable-model-invocation'],
        true,
        `${skill} 必须设置 disable-model-invocation: true`,
      );
      assert.equal(typeof frontmatter.license, 'string', `${skill} 必须声明 license`);
      assert.ok(frontmatter.license.trim().length > 0, `${skill} 的 license 不能为空`);
    }
  });

  it('正文简短（不超过 500 行），只引用本技能目录内存在的支持文件', () => {
    for (const skill of listSkillDirectories()) {
      const skillDirectory = join(SKILLS_DIRECTORY, skill);
      const source = readFileSync(join(skillDirectory, 'SKILL.md'), 'utf8');
      const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

      const lineCount = body.trimEnd().split(/\r?\n/).length;
      assert.ok(lineCount <= 500, `${skill}/SKILL.md 正文有 ${lineCount} 行，应不超过 500 行`);

      const referencedFiles = new Set(
        [...source.matchAll(/references\/[A-Za-z0-9._/-]+/g)].map((match) => match[0]),
      );
      for (const reference of referencedFiles) {
        assert.ok(
          existsSync(join(skillDirectory, reference)),
          `${skill}/SKILL.md 引用的 ${reference} 必须位于本技能目录内且存在`,
        );
      }

      assert.doesNotMatch(
        source,
        /\.\.\/(?:\.\.\/)*skills\/acu-/,
        `${skill}/SKILL.md 不得引用其他技能目录`,
      );
    }
  });

  it('acu-init 覆盖仓库事实、确认、非 Git 询问、更新模式与不生成业务脚手架', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-init', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-init',
      'git init',
      '更新模式',
      'acu/config.yaml',
      'acu/constitution.md',
      '等待用户确认',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-init 技能应明确包含“${phrase}”`);
    }
    assert.match(source, /业务/, 'acu-init 应明确不生成业务脚手架或修改业务代码');
    assert.match(source, /确认/, 'acu-init 应在写入前向用户确认');
  });

  it('acu-init 在 acu/ 自有目录下建立约定层、受管入口区块与目录骨架', () => {
    const skillDirectory = join(SKILLS_DIRECTORY, 'acu-init');
    const source = readFileSync(join(skillDirectory, 'SKILL.md'), 'utf8');
    for (const phrase of [
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'AGENTS.md',
      'CLAUDE.md',
      '<!-- acu-workflow:start -->',
      '<!-- acu-workflow:end -->',
      'acu/specs/',
      'acu/changes/',
      'acu/archive/',
      '`.gitkeep`',
      'references/work-items-template.md',
      'references/domain-template.md',
      'references/entry-block-template.md',
    ]) {
      assert.ok(source.includes(phrase), `acu-init 技能应明确包含“${phrase}”`);
    }
    assert.match(source, /不写 `docs\/agents\/`/, 'ACU 不应写入其它工作流的 docs/agents/');
    assert.match(source, /不写 `## Agent skills` 区块/, 'ACU 不应写 setup-matt-pocock-skills 的区块');
    assert.match(source, /不创建 `acu\/GLOSSARY\.md`、`acu\/adr\/`/, 'acu-init 不应创建按需产生的领域文档');
    assert.match(source, /triage-labels\.md/, 'acu-init 应明确不生成 triage 标签表');
    for (const removed of ['issue-tracker-template.md', 'agent-skills-block.md']) {
      assert.equal(
        existsSync(join(skillDirectory, 'references', removed)),
        false,
        `acu-init 不应再带旧的 ${removed} 模板`,
      );
    }

    const workItems = readFileSync(
      join(skillDirectory, 'references', 'work-items-template.md'),
      'utf8',
    );
    for (const phrase of [
      'acu/agents/work-items.md',
      '工作项约定',
      'acu/changes/<change-id>/',
      'acu/specs/<capability>/spec.md',
      'acu/archive/<change-id>/',
      'proposal.md',
      'tasks.md',
      '状态怎么读',
      'acu status',
      'acu validate',
      '不使用 GitHub / GitLab Issues',
    ]) {
      assert.ok(workItems.includes(phrase), `work-items 模板应包含“${phrase}”`);
    }

    const domain = readFileSync(join(skillDirectory, 'references', 'domain-template.md'), 'utf8');
    for (const phrase of [
      'acu/agents/domain.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      '静默',
      'ADR',
    ]) {
      assert.ok(domain.includes(phrase), `domain 模板应包含“${phrase}”`);
    }
    assert.ok(domain.includes('属于其它工作流'), 'domain 模板应说明根目录的领域文档属于其它工作流');

    const block = readFileSync(
      join(skillDirectory, 'references', 'entry-block-template.md'),
      'utf8',
    );
    for (const phrase of [
      '<!-- acu-workflow:start -->',
      '<!-- acu-workflow:end -->',
      '## ACU 工作流',
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'AGENTS.md',
      'CLAUDE.md',
      '标记外正文逐字节保持不变',
    ]) {
      assert.ok(block.includes(phrase), `ACU 受管区块模板应包含“${phrase}”`);
    }

    assert.ok(
      block.includes('{{ENTRY_SKILLS}}'),
      '受管区块模板应以 {{ENTRY_SKILLS}} 占位符表示当前已安装的入口技能清单',
    );
    assert.equal(
      block.includes('本包提供的入口技能：`/acu-init`'),
      false,
      '受管区块模板不应写死技能及其顺序；由渲染方按已安装技能填充占位符',
    );

    // 正文只存一份：CLI 不再内嵌受管区块文字，而是读取上面的共享模板。
    const entryBlockSource = readFileSync(
      join(REPOSITORY_ROOT, 'src', 'core', 'entry-block.ts'),
      'utf8',
    );
    for (const phrase of [
      '本项目使用 AI Coding Universe',
      '本包提供的入口技能',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'acu/agents/work-items.md',
      'acu/agents/domain.md',
    ]) {
      assert.equal(
        entryBlockSource.includes(phrase),
        false,
        `CLI 不应另存一份受管区块正文（发现“${phrase}”），应从共享模板渲染`,
      );
    }
    assert.ok(
      entryBlockSource.includes('entry-block-template.md'),
      'CLI 应读取 acu-init 的 entry-block-template.md 渲染受管区块',
    );
  });

  it('acu-init 的受管区块先解析本地 CLI，再回退 npx', () => {
    const skillDirectory = join(SKILLS_DIRECTORY, 'acu-init');
    const block = readFileSync(join(skillDirectory, 'references', 'entry-block-template.md'), 'utf8');
    for (const phrase of [
      '不要只检查 `acu` 是否在 PATH 中',
      '`package.json` 的 `bin` 字段中名为 `acu` 的入口',
      '`node ./dist/cli.js <子命令>`',
      '`node_modules/.bin/acu`',
      '`npx --yes ai-coding-universe <子命令>`',
      '入口是构建产物但当前不存在时，先按项目说明构建，不要改用 npx',
    ]) {
      assert.ok(block.includes(phrase), `ACU 受管区块应包含本地 CLI 优先规则“${phrase}”`);
    }
    assert.ok(
      block.indexOf('`package.json` 的 `bin` 字段中名为 `acu` 的入口') <
        block.indexOf('`npx --yes ai-coding-universe <子命令>`'),
      '受管区块应先给出本地入口解析规则，再给出 npx 回退',
    );

    const workItems = readFileSync(join(skillDirectory, 'references', 'work-items-template.md'), 'utf8');
    assert.ok(
      workItems.includes('不要把 `acu` 不在 PATH 中当成没有本地 CLI'),
      'work-items 模板应沿用 AGENTS.md 的本地 CLI 解析规则',
    );
    const skill = readFileSync(join(skillDirectory, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes('先解析本地 CLI'), 'acu-init 自身的校验步骤也应先解析本地 CLI');
  });

  it('acu-init 的项目原则模板只写长期原则，不把当前没有脚本或检查未配置写成项目约定', () => {
    const source = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-init', 'references', 'constitution-template.md'),
      'utf8',
    );
    const template = /```markdown\r?\n([\s\S]*?)```/u.exec(source)?.[1];
    assert.ok(template, 'constitution 模板应给出候选 acu/constitution.md 的 markdown 代码块');
    assert.doesNotMatch(
      template,
      /未配置|没有配置|尚未配置|没有\s*`?package\.json|没有[^\n]*脚本/u,
      '生成到 acu/constitution.md 的模板不应包含会随实现过期的当前负事实',
    );
    assert.match(template, /验证|检查/, '项目原则应保留长期适用的验证要求');
    assert.match(template, /不得|不能|真实/, '项目原则应要求验证基于真实执行，而非当前缺失状态');

    for (const phrase of [
      '长期适用',
      '不写进本文件',
      '当前是否存在 `package.json`、脚本或检查命令',
      '每次从真实项目重新读取',
    ]) {
      assert.ok(source.includes(phrase), `constitution 模板填写提示应说明「${phrase}」`);
    }
  });

  it('acu-init 的配置模板只把检查命令作为当前配置事实，最小示例的摘要不写尚未配置', () => {
    const source = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-init', 'references', 'config-template.md'),
      'utf8',
    );
    const minimalSection = source.slice(
      source.indexOf('## 最小合法示例'),
      source.indexOf('## 生成时注意'),
    );
    const minimalBlock = /```yaml\r?\n([\s\S]*?)```/u.exec(minimalSection)?.[1];
    assert.ok(minimalBlock, 'config 模板应给出最小合法示例');
    const minimal = parse(minimalBlock);
    assert.equal(typeof minimal.project?.summary, 'string', '最小示例应有项目摘要');
    assert.ok(minimal.project.summary.trim().length > 0, '最小示例的摘要不能为空');
    assert.doesNotMatch(
      minimal.project.summary,
      /未配置|没有配置|尚未配置|没有[^\n]*(?:脚本|检查|package)/u,
      '项目摘要不应写入会随实现过期的当前负事实',
    );
    assert.equal(minimal.checks, undefined, '没有已确认命令时直接省略 checks，而不是写入不存在的命令');

    const fullBlock = /```yaml\r?\n([\s\S]*?)```/u.exec(source)?.[1];
    assert.ok(fullBlock, 'config 模板应给出完整示例');
    const full = parse(fullBlock);
    assert.deepEqual(
      full.checks,
      {
        test: 'npm test',
        typecheck: 'npm run typecheck',
        lint: 'npm run lint',
        build: 'npm run build',
      },
      '已有的检查命令仍按原规则逐项记录',
    );

    for (const phrase of [
      '只记录当前经用户确认',
      '后续阶段每次从真实项目',
      '重新读取',
      '已有并经确认的命令仍按原规则',
    ]) {
      assert.ok(source.includes(phrase), `config 模板生成提示应说明「${phrase}」`);
    }
  });

  it('acu-init 技能只把未配置的检查当作当前配置事实，不向长期原则或项目约定写入负事实', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-init', 'SKILL.md'), 'utf8');
    for (const phrase of [
      '不写进长期原则或项目约定',
      '当前配置事实',
      '后续阶段每次从真实项目重新读取',
      '已有并经确认的检查命令仍记录在 `acu/config.yaml`',
    ]) {
      assert.ok(source.includes(phrase), `acu-init 技能应说明「${phrase}」`);
    }
    assert.doesNotMatch(
      source,
      /没有配置时的如实说明规则/u,
      '技能不应要求把“没有配置”写成长期原则',
    );
  });

  it('所有使用 npx 回退的阶段技能都先解析本地 CLI', () => {
    let checkedFiles = 0;
    for (const skill of listSkillDirectories()) {
      for (const file of listMarkdownFiles(join(SKILLS_DIRECTORY, skill))) {
        const source = readFileSync(file, 'utf8');
        if (!source.includes('npx --yes ai-coding-universe')) {
          continue;
        }
        checkedFiles += 1;
        const relativePath = file.slice(REPOSITORY_ROOT.length + 1).split('\\').join('/');
        const localIndex = source.indexOf('本地 CLI');
        const npxIndex = source.indexOf('npx --yes ai-coding-universe');
        assert.notEqual(localIndex, -1, `${relativePath} 应说明先解析本地 CLI`);
        assert.ok(
          localIndex < npxIndex,
          `${relativePath} 应把本地 CLI 规则写在 npx 回退之前`,
        );
        for (const oldWording of [
          '`acu` 不在 PATH 时',
          '`acu` 不可用时',
          '没有本地 `acu` 时',
          '未安装 `acu` 时',
        ]) {
          assert.equal(
            source.includes(oldWording),
            false,
            `${relativePath} 不应保留旧回退措辞“${oldWording}”`,
          );
        }
      }
    }
    assert.ok(checkedFiles >= 16, `应扫描全部技能文档，实际只检查了 ${checkedFiles} 个文件`);
  });

  it('acu-init 的首次初始化与更新模式使用同一组产物定义', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-init', 'SKILL.md'), 'utf8');
    const firstInitLine = source.split(/\r?\n/u).find((line) => line.startsWith('- 首次初始化：'));
    assert.ok(firstInitLine, 'acu-init 应写明首次初始化的条件');
    for (const artifact of ['acu/config.yaml', 'acu/constitution.md', 'acu/agents/']) {
      assert.ok(firstInitLine.includes(artifact), `首次初始化条件应提到 ${artifact}`);
    }
    assert.match(firstInitLine, /都不存在/u, '三处 ACU 产物都不存在才算首次初始化');
    assert.doesNotMatch(firstInitLine, /或/u, '首次初始化不应写成“任一不存在”');

    const updateLine = source.split(/\r?\n/u).find((line) => line.startsWith('- 更新模式：'));
    assert.ok(updateLine, 'acu-init 应写明更新模式的条件');
    for (const artifact of ['acu/config.yaml', 'acu/constitution.md', 'acu/agents/']) {
      assert.ok(updateLine.includes(artifact), `更新模式条件应提到 ${artifact}`);
    }
  });

  it('work-items 模板不提供改写工作项位置与边界的口子', () => {
    const workItems = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-init', 'references', 'work-items-template.md'),
      'utf8',
    );
    assert.equal(
      workItems.includes('其它工作项管理方式'),
      false,
      '不得允许用户选“其它工作项管理方式”后改写工作项位置',
    );
    assert.equal(
      workItems.includes('改写“工作项在哪里”'),
      false,
      '不得提供改写“工作项在哪里”与“边界”的口子',
    );
    for (const phrase of ['不对接外部 issue tracker', '`.scratch/`', '不要写入具体变更的 ID', '更新模式']) {
      assert.ok(workItems.includes(phrase), `work-items 模板应保留“${phrase}”`);
    }
  });

  it('除 acu-init 外的阶段技能在领域文档缺失时静默继续、不主动创建', () => {
    for (const skill of [
      'acu-discuss',
      'acu-spec',
      'acu-prototype',
      'acu-tasks',
      'acu-implement',
      'acu-bugfix',
      'acu-review',
    ]) {
      const source = readFileSync(join(SKILLS_DIRECTORY, skill, 'SKILL.md'), 'utf8');
      assert.ok(source.includes('静默继续'), `${skill} 应写明领域文档缺失时静默继续`);
      assert.ok(source.includes('不要主动创建'), `${skill} 应写明不要主动创建领域文档`);
      assert.ok(
        source.includes('acu/agents/domain.md'),
        `${skill} 应指向 acu/agents/domain.md 的领域文档读取规则`,
      );
    }
  });

  it('acu-discuss 覆盖设计树逐轮提问、规模与流程确认、跳过同意、提案与阶段闸门', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-discuss', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-discuss',
      '设计树',
      'frontier',
      '当前可回答',
      '编号',
      '推荐答案',
      '等待用户回答',
      '小改动',
      '中等变更',
      '大功能',
      '适用流程',
      '跳过阶段',
      '跳过原因',
      '明确同意',
      '不得擅自跳过',
      '基线提交',
      'git rev-parse HEAD',
      'git status --porcelain',
      'proposal.md',
      'acu/changes/',
      '多个活跃变更',
      '不写代码',
      '不写规范',
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '/acu-spec',
      '/acu-implement',
      '/acu-prototype',
      '未运行 acu validate',
      'references/proposal-template.md',
      'references/question-round-guidance.md',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-discuss 技能应明确包含“${phrase}”`);
    }

    for (const reference of ['references/proposal-template.md', 'references/question-round-guidance.md']) {
      const referencePath = join(SKILLS_DIRECTORY, 'acu-discuss', reference);
      assert.ok(existsSync(referencePath), `acu-discuss 应包含 ${reference}`);
      assert.ok(readFileSync(referencePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const template = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-discuss', 'references', 'proposal-template.md'),
      'utf8',
    );
    for (const phrase of [
      '- 变更 ID：',
      '- 规模：',
      '- 适用流程：',
      '- 跳过阶段：',
      '- 跳过原因：',
      '- 基线提交：',
      '## 背景与问题',
      '## 目标',
      '## 预期结果',
      '## 范围',
      '## 约束',
      '不包含',
    ]) {
      assert.ok(template.includes(phrase), `提案模板应包含“${phrase}”`);
    }

    const guidance = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-discuss', 'references', 'question-round-guidance.md'),
      'utf8',
    );
    for (const phrase of ['frontier', '推荐答案', '等待用户回答', '设计树']) {
      assert.ok(guidance.includes(phrase), `提问指南应说明“${phrase}”`);
    }
  });

  it('acu-spec 覆盖必读上下文、未决问题、按能力的规范增量、独立设计与阶段闸门', () => {
    const source = readFileSync(join(SKILLS_DIRECTORY, 'acu-spec', 'SKILL.md'), 'utf8');
    const requiredPhrases = [
      '/acu-spec',
      'acu/config.yaml',
      'acu/constitution.md',
      'proposal.md',
      'acu/GLOSSARY.md',
      'acu/adr/',
      'acu/specs/',
      'acu/changes/',
      '多个活跃变更',
      '规范增量',
      'design.md',
      'REQ-<AREA>-<NNN>',
      '必须',
      '应该',
      '可以',
      '#### 验收场景',
      '假如',
      '当',
      '那么',
      '新增需求',
      '修改需求',
      '删除需求',
      '外部可观察行为',
      '不写实现方式',
      '按能力',
      '未决问题',
      '等待用户回答',
      '不得猜测',
      '模块边界',
      '接口',
      '数据流',
      '测试接缝',
      '备选方案',
      '风险',
      'acu validate',
      'npx --yes ai-coding-universe validate',
      '未运行 acu validate',
      '阶段闸门摘要',
      '等待用户确认',
      '不要自动调用',
      '/acu-tasks',
      '/acu-prototype',
      '/acu-discuss',
      'references/spec-delta-template.md',
      'references/design-template.md',
    ];
    for (const phrase of requiredPhrases) {
      assert.ok(source.includes(phrase), `acu-spec 技能应明确包含“${phrase}”`);
    }

    for (const reference of ['references/spec-delta-template.md', 'references/design-template.md']) {
      const referencePath = join(SKILLS_DIRECTORY, 'acu-spec', reference);
      assert.ok(existsSync(referencePath), `acu-spec 应包含 ${reference}`);
      assert.ok(readFileSync(referencePath, 'utf8').trim().length > 0, `${reference} 不能为空`);
    }

    const deltaTemplate = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-spec', 'references', 'spec-delta-template.md'),
      'utf8',
    );
    for (const phrase of [
      '# <能力中文名> 规范增量',
      '## 新增需求',
      '## 修改需求',
      '## 删除需求',
      '### REQ-<AREA>-001',
      '#### 验收场景',
      'REQ-<AREA>-<NNN>',
      '假如',
      '那么',
      '必须',
      '完整',
      '同一编号',
      'kebab-case',
      'acu/specs/<capability>/spec.md',
      'acu validate',
    ]) {
      assert.ok(deltaTemplate.includes(phrase), `规范增量模板应包含“${phrase}”`);
    }

    const designTemplate = readFileSync(
      join(SKILLS_DIRECTORY, 'acu-spec', 'references', 'design-template.md'),
      'utf8',
    );
    for (const phrase of [
      '# 设计：',
      'design.md',
      '规范增量',
      '## 模块边界',
      '## 接口',
      '## 数据流',
      '## 测试接缝',
      '## 备选方案',
      '## 风险',
    ]) {
      assert.ok(designTemplate.includes(phrase), `设计模板应包含“${phrase}”`);
    }
  });
});
