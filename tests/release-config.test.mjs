import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'yaml';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

/** 从仓库根目录读取 UTF-8 文本。 */
function read(relativePath) {
  return readFileSync(join(REPOSITORY_ROOT, relativePath), 'utf8');
}

/** 读取并解析一个 GitHub Actions 工作流。 */
function readWorkflow(name) {
  const relativePath = `.github/workflows/${name}`;
  assert.ok(existsSync(join(REPOSITORY_ROOT, relativePath)), `缺少工作流 ${relativePath}`);
  const workflow = parse(read(relativePath));
  assert.ok(workflow && typeof workflow === 'object', `${relativePath} 应是 YAML 映射`);
  return { workflow, source: read(relativePath) };
}

/** 收集一个或多个 job 的 steps；不是数组的 job（例如可复用工作流调用）返回空数组。 */
function stepsOf(workflow, jobNames) {
  return jobNames.flatMap((name) => {
    const job = workflow.jobs?.[name];
    assert.ok(job, `工作流应包含 job「${name}」`);
    return Array.isArray(job.steps) ? job.steps : [];
  });
}

/** 收集测试步骤的 run 文本。 */
function runScripts(steps) {
  return steps
    .map((step) => step.run)
    .filter((run) => typeof run === 'string')
    .join('\n');
}

/** 把 needs 统一成数组。 */
function needsList(job) {
  if (Array.isArray(job.needs)) return job.needs;
  return job.needs ? [job.needs] : [];
}

const manifest = JSON.parse(read('package.json'));

describe('发布配置：GitHub Actions CI', () => {
  it('只在 main 推送、pull_request 与可复用调用时运行，避免发布分支和标签重复跑 CI', () => {
    const { workflow } = readWorkflow('ci.yml');
    const triggers = workflow.on;
    assert.ok(triggers, 'ci.yml 应声明 on');
    for (const event of ['push', 'pull_request', 'workflow_call']) {
      assert.ok(event in triggers, `ci.yml 应响应 ${event}`);
    }
    assert.deepEqual(triggers.push.branches, ['main'], '分支 push 只应覆盖 main，避免 PR 与发布分支重复');
    assert.equal(triggers.push.tags, undefined, '发布标签由发布工作流调用 verify，不应再触发独立 CI');
  });

  it('覆盖 Ubuntu 与 Windows，以及 Node.js 20 与当前 LTS', () => {
    const { workflow } = readWorkflow('ci.yml');
    const matrix = workflow.jobs?.verify?.strategy?.matrix;
    assert.ok(matrix, 'ci.yml 应在 verify job 上使用矩阵');
    assert.deepEqual(
      [...matrix.os].sort(),
      ['ubuntu-latest', 'windows-latest'],
      '矩阵应同时覆盖 Ubuntu 与 Windows hosted runner',
    );
    const nodeVersions = matrix.node.map(Number);
    assert.ok(nodeVersions.includes(20), '矩阵应包含 Node.js 20');
    assert.ok(
      nodeVersions.some((version) => version >= 22),
      '矩阵应包含当前 LTS（22 或 24）',
    );
    assert.ok(
      nodeVersions.every((version) => version >= 20),
      '矩阵不应使用低于 20 的 Node.js',
    );
    assert.equal(workflow.jobs.verify.steps.find((step) => String(step.uses ?? '').startsWith('actions/setup-node@'))?.with?.['node-version'], '${{ matrix.node }}');
  });

  it('按顺序安装依赖并执行技能校验、类型检查、lint、全部测试、构建、文档构建、链接检查与打包检查', () => {
    const { workflow } = readWorkflow('ci.yml');
    const steps = stepsOf(workflow, ['verify']);
    const scripts = runScripts(steps);
    const expected = [
      'npm ci',
      'npm run check:skills',
      'npm run typecheck',
      'npm run lint',
      'npm test',
      'npm run build',
      'npm run docs:build',
      'npm run check:docs-links',
      'npm run check:pack',
    ];
    for (const command of expected) {
      assert.ok(scripts.includes(command), `CI 应执行「${command}」`);
    }
    const indexes = expected.map((command) => scripts.indexOf(command));
    assert.deepEqual([...indexes].sort((a, b) => a - b), indexes, 'CI 步骤顺序应与声明一致');
    assert.ok(expected.slice(0, 7).every((_, index) => indexes[index] < indexes[index + 1]));
    assert.equal(
      steps.some((step) => step['continue-on-error'] === true),
      false,
      '任何检查步骤都不允许 continue-on-error，否则失败不会阻断',
    );
    assert.ok(
      steps.some((step) => String(step.uses ?? '').startsWith('actions/checkout@')),
      'CI 应先检出仓库',
    );
    const setupNode = steps.find((step) => String(step.uses ?? '').startsWith('actions/setup-node@'));
    assert.equal(setupNode?.with?.cache, 'npm', 'setup-node 应启用 npm 缓存');
  });

  it('只授予读取仓库内容的权限，并有合理的并发配置', () => {
    const { workflow } = readWorkflow('ci.yml');
    assert.equal(workflow.permissions?.contents, 'read');
    assert.ok(workflow.concurrency, 'ci.yml 应声明 concurrency');
    assert.ok(workflow.concurrency.group, 'concurrency 应有 group');
  });

  it('新增的 npm 脚本串起整套 CI，任一失败都会中断', () => {
    const ci = String(manifest.scripts?.ci ?? '');
    for (const script of [
      'check:skills',
      'typecheck',
      'lint',
      'test',
      'build',
      'docs:build',
      'check:docs-links',
      'check:pack',
    ]) {
      const invocation = script === 'test' ? 'npm test' : `npm run ${script}`;
      assert.ok(ci.includes(invocation), `npm run ci 应包含 ${invocation}`);
    }
    assert.ok(ci.includes('&&'), 'npm run ci 应使用 && 串联，任一失败即中止');
    assert.equal(manifest.scripts?.['check:skills'], 'node tests/skills-contract.test.mjs');
    assert.equal(manifest.scripts?.['check:pack'], 'node scripts/check-pack.mjs');
    assert.match(String(manifest.scripts?.prepack ?? ''), /npm run build/, 'prepack 应先构建 dist 再打包');
  });
});

describe('发布配置：GitHub Pages 部署', () => {
  it('在 main 推送或手动触发时构建文档站，并等待 CI 通过', () => {
    const { workflow } = readWorkflow('pages.yml');
    assert.ok('workflow_dispatch' in workflow.on, 'pages.yml 应支持手动触发');
    assert.ok(workflow.on.push, 'pages.yml 应在 main 推送时运行');
    assert.deepEqual(workflow.on.push.branches, ['main']);
    const verify = workflow.jobs.verify;
    assert.ok(verify, 'pages.yml 应有 verify job');
    assert.equal(verify.uses, './.github/workflows/ci.yml', '部署前应调用 CI 工作流');
    assert.ok(needsList(workflow.jobs.build).includes('verify'), 'build 应依赖 verify');
    assert.ok(needsList(workflow.jobs.deploy).includes('build'), 'deploy 应依赖 build');
  });

  it('按 /ai-coding-universe/ 的 base 构建，并使用标准 Pages actions 上传与部署', () => {
    const { workflow } = readWorkflow('pages.yml');
    const steps = stepsOf(workflow, ['build', 'deploy']);
    const uses = steps.map((step) => String(step.uses ?? ''));
    for (const action of ['actions/configure-pages@', 'actions/upload-pages-artifact@', 'actions/deploy-pages@']) {
      assert.ok(uses.some((value) => value.startsWith(action)), `应使用 ${action}`);
    }
    const buildSteps = stepsOf(workflow, ['build']);
    const docsBuild = buildSteps.find((step) => String(step.run ?? '').includes('npm run docs:build'));
    assert.ok(docsBuild, 'pages.yml 应运行 npm run docs:build');
    assert.equal(docsBuild.env?.DOCS_BASE, '/ai-coding-universe/', '部署构建应设置 DOCS_BASE=/ai-coding-universe/');
    const upload = buildSteps.find((step) => String(step.uses ?? '').startsWith('actions/upload-pages-artifact@'));
    assert.equal(upload?.with?.path, 'site/.vitepress/dist');
    assert.ok(
      buildSteps.some((step) => String(step.uses ?? '').startsWith('actions/configure-pages@')),
      '应调用 configure-pages',
    );
    const uploadIndex = buildSteps.findIndex((step) => String(step.uses ?? '').startsWith('actions/upload-pages-artifact@'));
    const configureIndex = buildSteps.findIndex((step) => String(step.uses ?? '').startsWith('actions/configure-pages@'));
    assert.ok(configureIndex >= 0 && configureIndex < uploadIndex, 'configure-pages 应在 upload-pages-artifact 之前');
  });

  it('声明 Pages 与 OIDC 权限、github-pages 环境和不可中断的并发部署', () => {
    const { workflow } = readWorkflow('pages.yml');
    assert.equal(workflow.permissions?.contents, 'read');
    assert.equal(workflow.permissions?.pages, 'write');
    assert.equal(workflow.permissions?.['id-token'], 'write');
    assert.equal(workflow.concurrency?.group, 'pages');
    assert.equal(workflow.concurrency?.['cancel-in-progress'], false);
    const deploy = workflow.jobs.deploy;
    assert.equal(deploy.environment?.name, 'github-pages');
    assert.match(String(deploy.environment?.url ?? ''), /steps\.deployment\.outputs\.page_url/);
    const deployStep = deploy.steps.find((step) => String(step.uses ?? '').startsWith('actions/deploy-pages@'));
    assert.ok(deployStep?.id, 'deploy-pages 步骤应有 id，供 environment.url 引用');
  });

  it('不在 pull_request 上部署', () => {
    const { workflow } = readWorkflow('pages.yml');
    assert.equal('pull_request' in workflow.on, false, 'pages.yml 不应在 pull_request 上运行');
  });
});

describe('发布配置：npm 发布工作流', () => {
  it('手动或版本标签触发，先运行 CI，再使用 NPM_TOKEN 发布公开包', () => {
    const { workflow } = readWorkflow('publish-npm.yml');
    assert.ok('workflow_dispatch' in workflow.on, 'publish-npm.yml 应支持手动触发');
    assert.ok(workflow.on.push?.tags?.some((tag) => tag.startsWith('v')), 'publish-npm.yml 应在 v* 标签上运行');
    assert.equal(workflow.jobs.verify?.uses, './.github/workflows/ci.yml');
    const publish = workflow.jobs.publish;
    assert.ok(publish, 'publish-npm.yml 应有 publish job');
    assert.ok(needsList(publish).includes('verify'), 'publish 应依赖 verify');
    assert.equal(workflow.permissions?.contents, 'read');
    const steps = stepsOf(workflow, ['publish']);
    const scripts = runScripts(steps);
    assert.match(scripts, /npm publish\b/, '发布步骤应执行 npm publish');
    assert.match(scripts, /--access public/, '首次发布公开包应显式指定 public');
    assert.match(scripts, /require\('\.\/package\.json'\)|package\.json/, '发布前应校验标签与包版本一致');
    const publishStep = steps.find((step) => String(step.run ?? '').includes('npm publish'));
    assert.match(String(publishStep?.env?.NODE_AUTH_TOKEN ?? ''), /secrets\.NPM_TOKEN/);
    const setupNode = steps.find((step) => String(step.uses ?? '').startsWith('actions/setup-node@'));
    assert.equal(setupNode?.with?.['registry-url'], 'https://registry.npmjs.org');
    assert.equal(needsList(workflow.jobs.verify).length, 0);
  });
});

describe('发布配置：npm 包清单与发布说明', () => {
  it('files 显式包含 dist、skills、README.md 与 LICENSE，且没有第三方运行时依赖或虚构 homepage', () => {
    assert.deepEqual(manifest.files, ['dist', 'skills', 'README.md', 'LICENSE']);
    assert.deepEqual(manifest.dependencies ?? {}, {});
    assert.equal(manifest.name, 'ai-coding-universe');
    assert.equal(manifest.version, '0.1.3');
    assert.equal(manifest.bin?.acu, 'dist/cli.js');
    assert.equal(manifest.engines?.node, '>=20');
    assert.equal(manifest.homepage, undefined, '当前没有真实 homepage，不应虚构');
  });

  it('发布说明覆盖本地检查、npm pack 安装验证、NPM_TOKEN 与 Pages 配置，并如实说明发布状态', () => {
    assert.ok(existsSync(join(REPOSITORY_ROOT, 'docs', 'releasing.md')), '应有 docs/releasing.md 发布说明');
    const releasing = read('docs/releasing.md');
    assert.match(releasing, /[\u4e00-\u9fff]/u);
    for (const phrase of [
      'npm run ci',
      'npm run check:pack',
      'npm pack',
      'npm publish',
      'NPM_TOKEN',
      'GitHub Pages',
      'workflow_dispatch',
      '已发布',
      'Staged Packages',
    ]) {
      assert.ok(releasing.includes(phrase), `发布说明应包含「${phrase}」`);
    }
    for (const phrase of ['Settings → Pages', 'GitHub Actions', 'DOCS_BASE', 'v0.1.3']) {
      assert.ok(releasing.includes(phrase), `发布说明应包含「${phrase}」`);
    }
  });

  it('README 指向已部署的 GitHub Pages 文档站与已发布的 npm 包页面', () => {
    const readme = read('README.md');
    assert.ok(
      readme.includes('https://zhimolaog.github.io/ai-coding-universe/'),
      'README 应指向实际部署的文档站 URL',
    );
    assert.ok(!readme.includes('尚未部署'), '文档站已部署，README 不应再说尚未部署');
    assert.ok(
      readme.includes('https://www.npmjs.com/package/ai-coding-universe'),
      'README 应指向已发布的 npm 包页面',
    );
    assert.ok(!readme.includes('尚未发布'), 'npm 已发布，README 不应再说尚未发布');
    assert.ok(readme.includes('npm run ci'), 'README 的开发章节应提到 npm run ci');
    assert.ok(readme.includes('npm run check:pack'), 'README 的开发章节应提到 npm run check:pack');
    assert.ok(readme.includes('docs/releasing.md'), 'README 应链接发布说明');
    assert.match(readme, /npmjs\.com\/package\/ai-coding-universe/, 'README 应包含 npm 包页面 URL');
  });
});

describe('发布配置：十二个入口技能契约覆盖', () => {
  const contracts = {
    'acu-init': 'init-install.test.mjs',
    'acu-discuss': 'skills-contract.test.mjs',
    'acu-spec': 'skills-contract.test.mjs',
    'acu-prototype': 'prototype-skill.test.mjs',
    'acu-tasks': 'tasks-skill.test.mjs',
    'acu-implement': 'implement-skill.test.mjs',
    'acu-implement-with-test': 'implement-with-test-skill.test.mjs',
    'acu-bugfix': 'bugfix-skill.test.mjs',
    'acu-review': 'review-skill.test.mjs',
    'acu-commit': 'commit-skill.test.mjs',
    'acu-push': 'push-skill.test.mjs',
    'acu-help': 'help-skill.test.mjs',
  };

  it('每个入口技能都有契约测试，README 与文档站命令总览都列出全部十二个入口', () => {
    const readme = read('README.md');
    const commandIndex = read('site/reference/skills/index.md');
    for (const [skill, testFile] of Object.entries(contracts)) {
      const testSource = read(`tests/${testFile}`);
      assert.ok(testSource.includes(`/${skill}`), `${testFile} 应覆盖 /${skill}`);
      assert.ok(readme.includes(`/${skill}`), `README 应列出 /${skill}`);
      assert.ok(commandIndex.includes(`/${skill}`), `文档站命令总览应列出 /${skill}`);
      assert.ok(existsSync(join(REPOSITORY_ROOT, 'skills', skill, 'SKILL.md')));
    }
  });
});
