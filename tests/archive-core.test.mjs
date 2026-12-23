import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { REPOSITORY_ROOT } from './support/temp-project.mjs';

const require = createRequire(import.meta.url);
const esbuildCli = join(dirname(dirname(require.resolve('esbuild'))), 'bin', 'esbuild');

/** 通过 esbuild 加载 TypeScript 核心模块，验证可复用的纯函数接缝。 */
async function importCoreModule(relativePath) {
  const directory = mkdtempSync(join(tmpdir(), 'acu-core-module-'));
  const outfile = join(directory, 'module.mjs');
  try {
    const result = spawnSync(
      process.execPath,
      [
        esbuildCli,
        join(REPOSITORY_ROOT, relativePath),
        '--bundle',
        '--platform=node',
        '--format=esm',
        '--target=node20',
        '--log-level=warning',
        `--outfile=${outfile}`,
      ],
      { cwd: REPOSITORY_ROOT, stdio: 'inherit', windowsHide: true },
    );
    if (result.error !== undefined) {
      throw result.error;
    }
    assert.equal(result.status, 0, `加载核心模块 ${relativePath} 失败`);
    return await import(pathToFileURL(outfile).href);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function requirementBlock(id, title, prose, scenarios = ['假如满足前提，那么观察到结果。']) {
  return [`### ${id} ${title}`, '', prose, '', '#### 验收场景', '', ...scenarios.map((s) => `- ${s}`), ''].join('\n');
}

function deltaText({ heading = '# 登录 规范增量', added = [], modified = [], removed = [] }) {
  const lines = [heading, ''];
  for (const [name, blocks] of [
    ['新增需求', added],
    ['修改需求', modified],
    ['删除需求', removed],
  ]) {
    if (blocks.length === 0) {
      continue;
    }
    lines.push(`## ${name}`, '', ...blocks.flatMap((block) => [block, '']));
  }
  return lines.join('\n');
}

describe('归档合并核心 API（纯函数接缝）', () => {
  it('planSpecMerge 在内存中计算合并结果：修改原位、删除移除、新增追加，并保留原顺序', async () => {
    const { planSpecMerge } = await importCoreModule('src/core/main-spec.ts');
    const first = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const second = requirementBlock('REQ-AUTH-002', '退出登录', '用户必须可以主动退出登录。');
    const third = requirementBlock('REQ-AUTH-003', '旧版验证码', '登录必须使用旧版图形验证码。');
    const modifiedSecond = requirementBlock('REQ-AUTH-002', '退出登录', '用户必须可以主动退出登录，并应该清除本地会话。');
    const added = requirementBlock('REQ-AUTH-004', '记住登录', '用户应该可以记住登录状态。');
    const plan = planSpecMerge({
      changeId: 'add-login',
      mainSpecs: [{ capability: 'auth', file: 'acu/specs/auth/spec.md', text: ['# 登录', '', first, second, third, ''].join('\n') }],
      deltas: [
        {
          capability: 'auth',
          file: 'acu/changes/add-login/specs/auth/spec.md',
          text: deltaText({ modified: [modifiedSecond], removed: ['### REQ-AUTH-003 旧版验证码\n'], added: [added] }),
        },
      ],
    });
    assert.deepEqual(plan.issues, []);
    assert.equal(plan.writes.length, 1);
    const write = plan.writes[0];
    assert.equal(write.file, 'acu/specs/auth/spec.md');
    assert.equal(write.capability, 'auth');
    assert.ok(write.originalText.includes('REQ-AUTH-003'));
    assert.equal(write.text.split(/\r?\n/u)[0], '# 登录');
    assert.ok(write.text.includes(modifiedSecond));
    assert.ok(write.text.includes(added));
    assert.ok(write.text.includes(first));
    assert.equal(write.text.includes('REQ-AUTH-003'), false);
    assert.ok(write.text.indexOf('REQ-AUTH-001') < write.text.indexOf('REQ-AUTH-002'));
    assert.ok(write.text.indexOf('REQ-AUTH-002') < write.text.indexOf('REQ-AUTH-004'));
    assert.equal((write.text.match(/^# /gmu) ?? []).length, 1);
    assert.equal((write.text.match(/^## /gmu) ?? []).length, 0);
  });

  it('planSpecMerge 校验目标存在性：失败时返回中文问题且不产生任何写入', async () => {
    const { planSpecMerge } = await importCoreModule('src/core/main-spec.ts');
    const existing = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const plan = planSpecMerge({
      changeId: 'add-login',
      mainSpecs: [{ capability: 'auth', file: 'acu/specs/auth/spec.md', text: ['# 登录', '', existing, ''].join('\n') }],
      deltas: [
        {
          capability: 'auth',
          file: 'acu/changes/add-login/specs/auth/spec.md',
          text: deltaText({
            modified: [requirementBlock('REQ-AUTH-009', '不存在', '不存在的需求必须被修改。')],
            added: [requirementBlock('REQ-AUTH-002', '新需求', '系统必须记录登录结果。')],
          }),
        },
      ],
    });
    assert.deepEqual(plan.writes, []);
    assert.ok(plan.issues.length > 0);
    assert.ok(plan.issues.some((issue) => issue.code === 'spec.modified-target-missing'));
    assert.ok(plan.issues.every((issue) => /[\u4e00-\u9fff]/u.test(issue.message)));
  });

  it('planSpecMerge 为新能力生成标题并去掉「 规范增量」，对空增量不凭空创建主规格', async () => {
    const { planSpecMerge } = await importCoreModule('src/core/main-spec.ts');
    const added = requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。');
    const created = planSpecMerge({
      mainSpecs: [],
      deltas: [{ capability: 'auth', file: 'acu/changes/add-login/specs/auth/spec.md', text: deltaText({ added: [added] }) }],
    });
    assert.deepEqual(created.issues, []);
    assert.equal(created.writes[0].file, 'acu/specs/auth/spec.md');
    assert.equal(created.writes[0].originalText, null);
    assert.equal(created.writes[0].text.split(/\r?\n/u)[0], '# 登录');
    assert.equal(created.writes[0].text.includes('规范增量'), false);
    assert.ok(created.writes[0].text.includes(added));

    const empty = planSpecMerge({
      mainSpecs: [],
      deltas: [{ capability: 'auth', file: 'acu/changes/add-login/specs/auth/spec.md', text: '# 登录 规范增量\n\n## 新增需求\n' }],
    });
    assert.deepEqual(empty.issues, []);
    assert.deepEqual(empty.writes, []);
  });
});

describe('规范目录快照纯函数（core 接缝）', () => {
  it('inspectMainSpecTree / inspectDeltaSpecTree 只凭目录项与已读文本给出文档，共享校验在 core 完成', async () => {
    const {
      analyzeDeltaDocuments,
      inspectDeltaSpecTree,
      inspectMainSpecTree,
      validateMainSpecDocuments,
    } = await importCoreModule('src/core/spec-files.ts');

    const mainText = ['# 登录', '', requirementBlock('REQ-AUTH-001', '登录入口', '登录页必须接受邮箱与密码。'), ''].join('\n');
    const okMain = inspectMainSpecTree({
      state: 'directory',
      entries: [
        { name: '.gitkeep', kind: 'file', text: '' },
        { name: 'auth', kind: 'directory', children: [{ name: 'spec.md', kind: 'file', text: mainText }] },
      ],
    });
    assert.deepEqual(okMain.issues, []);
    assert.deepEqual(okMain.documents, [
      { capability: 'auth', file: 'acu/specs/auth/spec.md', text: mainText },
    ]);
    const mainValidation = validateMainSpecDocuments(okMain.documents);
    assert.deepEqual(mainValidation.issues, []);
    assert.deepEqual(mainValidation.summaries, [
      { capability: 'auth', file: 'acu/specs/auth/spec.md', ids: ['REQ-AUTH-001'] },
    ]);

    const badMain = inspectMainSpecTree({
      state: 'directory',
      entries: [
        { name: 'Auth', kind: 'directory', children: [{ name: 'spec.md', kind: 'file', text: mainText }] },
        { name: 'extra.md', kind: 'file', text: '' },
        { name: 'billing', kind: 'directory', children: [{ name: 'notes.md', kind: 'file', text: '' }] },
        { name: 'broken', kind: 'directory', children: null },
      ],
    });
    assert.deepEqual(badMain.documents, []);
    const mainCodes = badMain.issues.map((issue) => `${issue.code}:${issue.file}`);
    assert.ok(mainCodes.includes('spec.invalid-capability:acu/specs/Auth'));
    assert.ok(mainCodes.includes('spec.invalid-main-path:acu/specs/extra.md'));
    assert.ok(mainCodes.includes('spec.missing-main-file:acu/specs/billing/spec.md'));
    assert.ok(mainCodes.includes('spec.unreadable:acu/specs/broken/spec.md'));

    const onlyDelta = deltaText({
      added: [requirementBlock('REQ-AUTH-002', '新需求', '系统必须记录登录结果。')],
    });
    const okDelta = inspectDeltaSpecTree('add-login', {
      state: 'directory',
      entries: [{ name: 'auth', kind: 'directory', children: [{ name: 'spec.md', kind: 'file', text: onlyDelta }] }],
    });
    assert.deepEqual(okDelta.issues, []);
    assert.equal(okDelta.documents[0].changeId, 'add-login');
    const analysis = analyzeDeltaDocuments(okDelta.documents, {
      mainSpecs: mainValidation.summaries,
      archivedIds: ['REQ-AUTH-002'],
    });
    assert.ok(analysis.issues.some((issue) => issue.code === 'spec.reused-requirement-id'));
    assert.deepEqual(inspectDeltaSpecTree('add-login', { state: 'missing' }).documents, []);
    assert.equal(inspectMainSpecTree({ state: 'unreadable' }).issues[0].code, 'spec.unreadable');
  });
});
