import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BUILT_CLI, createTempProject } from './support/temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证审查修复的示例项目。',
  '',
].join('\n');

const PROPOSAL = [
  '# 变更提案：add-login',
  '',
  '- 变更 ID：add-login',
  '- 规模：中',
  '- 适用流程：需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交',
  '- 跳过阶段：无',
  '- 跳过原因：无',
  '- 基线提交：无',
  '',
  '## 背景与问题',
  '',
  '用户目前缺少统一的登录入口。',
  '',
  '## 目标',
  '',
  '提供邮箱密码登录。',
  '',
  '## 预期结果',
  '',
  '- 用户输入正确的邮箱与密码后可以进入工作台。',
  '',
  '## 范围',
  '',
  '### 包含',
  '',
  '- 登录表单与登录成功后的跳转。',
  '',
  '### 不包含',
  '',
  '- 用户注册与找回密码。',
  '',
  '## 约束',
  '',
  '- 不新增运行时依赖。',
  '',
].join('\n');

const DELTA = [
  '# 登录 规范增量',
  '',
  '## 新增需求',
  '',
  '### REQ-AUTH-001 登录入口',
  '',
  '登录页必须接受邮箱与密码。',
  '',
  '#### 验收场景',
  '',
  '- 假如用户输入正确的邮箱与密码，那么进入工作台。',
  '',
].join('\n');

const SUCCESS_COMMAND = 'node -e "process.exit(0)"';

function taskBlock({ id = 'T1', status = ' ', requirements = 'REQ-AUTH-001' } = {}) {
  return [
    `- [${status}] **${id}** 建立登录表单的校验规则`,
    `  - 对应需求：${requirements}`,
    '  - 依赖：无',
    '  - 验证：运行验证项的命令并核对结果。',
    '',
  ].join('\n');
}

function verificationItem({
  id = 'V1',
  title = '登录表单校验通过',
  command = SUCCESS_COMMAND,
  tasks = 'T1',
  requirements = 'REQ-AUTH-001',
} = {}) {
  return [
    `### ${id} ${title}`,
    '',
    '- 证据方式：工具执行',
    `- 命令：${command}`,
    '- 通过标准：运行声明命令，退出码为 0。',
    `- 关联任务：${tasks}`,
    `- 对应需求：${requirements}`,
    '',
  ].join('\n');
}

function tasksDocument({ tasks = taskBlock(), items = [verificationItem()] } = {}) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    tasks,
    '## 验证项',
    '',
    ...items,
  ].join('\n');
}

function createProject({ tasks = tasksDocument(), files = {} } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/specs/auth/spec.md', DELTA);
  project.write('acu/changes/add-login/tasks.md', tasks);
  for (const [path, content] of Object.entries(files)) {
    project.write(path, content);
  }
  return project;
}

function runVerify(project, item = 'V1', extraArgs = []) {
  return project.run(['verify', '--change', 'add-login', '--item', item, '--json', ...extraArgs]);
}

function stateOf(project) {
  const result = project.run(['verification', '--change', 'add-login', '--json']);
  assert.ok(result.stdout.trim().startsWith('{'), `状态应是 JSON：${result.stdout}${result.stderr}`);
  return { result, state: JSON.parse(result.stdout) };
}

function itemOf(state, id) {
  return state.verificationItems.find((item) => item.id === id);
}

function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

function runCliAsync(project, args) {
  return new Promise((resolve, reject) => {
    // 与同步夹具一样使用临时文件而不是管道收集 stdio，避免受限环境中的管道限制。
    const captureDir = mkdtempSync(join(tmpdir(), 'acu-review-fix-'));
    const stdoutPath = join(captureDir, 'stdout.txt');
    const stderrPath = join(captureDir, 'stderr.txt');
    const stdoutFd = openSync(stdoutPath, 'w');
    const stderrFd = openSync(stderrPath, 'w');
    const child = spawn(process.execPath, [BUILT_CLI, ...args], {
      cwd: project.root,
      windowsHide: true,
      stdio: ['ignore', stdoutFd, stderrFd],
      env: { ...process.env, NO_COLOR: '1' },
    });
    const finish = () => {
      closeSync(stdoutFd);
      closeSync(stderrFd);
    };
    child.on('error', (error) => {
      finish();
      rmSync(captureDir, { recursive: true, force: true });
      reject(error);
    });
    child.on('close', (status) => {
      finish();
      const stdout = readFileSync(stdoutPath, 'utf8');
      const stderr = readFileSync(stderrPath, 'utf8');
      rmSync(captureDir, { recursive: true, force: true });
      resolve({ status, stdout, stderr });
    });
  });
}

describe('审查修复 A：附件名大小写不敏感唯一且不被覆盖', () => {
  it('同名与恰好等于生成前缀名的附件都保存为唯一副本，字节与记录一致', () => {
    const project = createProject();
    try {
      project.write('a.txt', 'first');
      project.write('3-a.txt', 'second');
      const result = runVerify(project, 'V1', [
        '--attach',
        'a.txt',
        '--attach',
        '3-a.txt',
        '--attach',
        'a.txt',
      ]);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      const record = JSON.parse(result.stdout).evidence;
      assert.equal(record.attachments.length, 3);
      assert.deepEqual(
        record.attachments.map((attachment) => attachment.name),
        ['a.txt', '3-a.txt', 'a.txt'],
      );
      const stored = record.attachments.map((attachment) => attachment.storedAs);
      assert.equal(new Set(stored.map((path) => path.toLowerCase())).size, 3, '存储名必须不区分大小写唯一');
      const expected = [Buffer.from('first'), Buffer.from('second'), Buffer.from('first')];
      for (const [index, attachment] of record.attachments.entries()) {
        const content = project.read(`acu/changes/add-login/${attachment.storedAs}`);
        assert.equal(content, expected[index].toString('utf8'), `附件 ${index} 的磁盘字节应等于输入`);
        assert.equal(attachment.bytes, expected[index].length);
        assert.equal(attachment.sha256, sha256(expected[index]));
      }
    } finally {
      project.cleanup();
    }
  });

  it('已存在的历史附件目录不会被复用或覆盖', () => {
    const project = createProject();
    try {
      project.write('a.txt', 'new');
      project.write('acu/changes/add-login/evidence/attachments/E1/a.txt', 'old');
      const result = runVerify(project, 'V1', ['--attach', 'a.txt']);
      assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
      const record = JSON.parse(result.stdout).evidence;
      assert.notEqual(record.id, 'E1', '已有附件目录的编号不得复用');
      assert.notEqual(
        record.attachments[0].storedAs,
        'evidence/attachments/E1/a.txt',
        '不得指向或覆盖已有历史附件',
      );
      assert.equal(
        project.read('acu/changes/add-login/evidence/attachments/E1/a.txt'),
        'old',
        '历史附件字节必须保持不变',
      );
      assert.equal(
        project.read(`acu/changes/add-login/${record.attachments[0].storedAs}`),
        'new',
      );
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 B：并发取证与失败清理', () => {
  it('两个并发 verify 取得不同证据编号，各自附件目录完整', async () => {
    const delayedCommand = 'node -e "setTimeout(() => process.exit(0), 600)"';
    const project = createProject({
      tasks: tasksDocument({ items: [verificationItem({ command: delayedCommand })] }),
    });
    try {
      project.write('attach.txt', 'shared attach');
      const args = [
        'verify',
        '--change',
        'add-login',
        '--item',
        'V1',
        '--json',
        '--attach',
        'attach.txt',
      ];
      const [first, second] = await Promise.all([
        runCliAsync(project, args),
        runCliAsync(project, args),
      ]);
      assert.equal(first.status, 0, `${first.stdout}${first.stderr}`);
      assert.equal(second.status, 0, `${second.stdout}${second.stderr}`);
      const firstRecord = JSON.parse(first.stdout).evidence;
      const secondRecord = JSON.parse(second.stdout).evidence;
      assert.notEqual(firstRecord.id, secondRecord.id, '并发取证不得取得同一编号');
      assert.deepEqual(
        [firstRecord.id, secondRecord.id].sort(),
        ['E1', 'E2'],
        '编号应连续且唯一',
      );
      for (const record of [firstRecord, secondRecord]) {
        const stored = `acu/changes/add-login/${record.attachments[0].storedAs}`;
        assert.equal(project.read(stored), 'shared attach');
        const onDisk = JSON.parse(
          project.read(`acu/changes/add-login/evidence/executions/${record.id}.json`),
        );
        assert.deepEqual(onDisk, record);
      }
      const { state } = stateOf(project);
      assert.equal(state.evidence.length, 2);
      assert.deepEqual(state.evidence.map((entry) => entry.id).sort(), ['E1', 'E2']);
    } finally {
      project.cleanup();
    }
  });

  it('记录写入失败只清理本次新建的附件，历史记录、历史附件与孤儿附件保持不动', () => {
    const sabotageCommand = `node -e "const fs=require('fs');const d=fs.readdirSync('acu/changes/add-login/evidence/attachments').sort().at(-1);fs.writeFileSync('acu/changes/add-login/evidence/executions/'+d+'.json','{}')"`;
    const project = createProject({
      tasks: tasksDocument({
        items: [verificationItem({ id: 'V1' }), verificationItem({ id: 'V2', command: sabotageCommand })],
      }),
    });
    try {
      project.write('history.txt', 'history attachment');
      const first = runVerify(project, 'V1', ['--attach', 'history.txt']);
      assert.equal(first.status, 0, `${first.stdout}${first.stderr}`);
      const historyRecord = JSON.parse(first.stdout).evidence;
      assert.equal(historyRecord.id, 'E1');

      // 一个编号 E2 的孤儿附件目录：没有记录引用它，但也不是本次调用创建的。
      project.write('acu/changes/add-login/evidence/attachments/E2/keep.txt', 'keep me');
      project.write('new.txt', 'new attachment');
      const beforeHistory = project.read(
        `acu/changes/add-login/evidence/executions/${historyRecord.id}.json`,
      );
      const beforeHistoryAttachment = project.read(
        `acu/changes/add-login/${historyRecord.attachments[0].storedAs}`,
      );

      const failed = runVerify(project, 'V2', ['--attach', 'new.txt']);
      assert.equal(failed.status, 1, `记录写入应失败：${failed.stdout}${failed.stderr}`);
      const payload = JSON.parse(failed.stdout);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, 'evidence.write-failed');

      assert.equal(
        project.read(`acu/changes/add-login/evidence/executions/${historyRecord.id}.json`),
        beforeHistory,
        '历史执行记录不得被改写',
      );
      assert.equal(
        project.read(`acu/changes/add-login/${historyRecord.attachments[0].storedAs}`),
        beforeHistoryAttachment,
        '历史附件不得被删除或改写',
      );
      assert.equal(
        project.read('acu/changes/add-login/evidence/attachments/E2/keep.txt'),
        'keep me',
        '不属于本次调用的附件不得被清理',
      );
      const remainingAttachments = Object.keys(project.snapshot()).filter(
        (path) =>
          path.startsWith('acu/changes/add-login/evidence/attachments/') &&
          !path.endsWith('/') &&
          path !== 'acu/changes/add-login/evidence/attachments/E1/history.txt' &&
          path !== 'acu/changes/add-login/evidence/attachments/E2/keep.txt',
      );
      assert.deepEqual(remainingAttachments, [], '本次调用写入的附件必须被清理');
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 C：只排除仓库根的 acu 记账目录', () => {
  it('嵌套 acu 目录中的实现变化会让证据过期，根 acu 记账变化不会', () => {
    const project = createProject({
      files: { 'packages/acu/src/impl.js': 'export const version = 1;\n' },
    });
    try {
      const verified = runVerify(project);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      assert.equal(itemOf(stateOf(project).state, 'V1').status, 'passed');

      project.write('acu/changes/add-login/notes.md', '记账笔记变化');
      assert.equal(
        itemOf(stateOf(project).state, 'V1').status,
        'passed',
        '仓库根 acu 记账文件不应让证据过期',
      );

      project.write('packages/acu/src/impl.js', 'export const version = 2;\n');
      const { state } = stateOf(project);
      assert.equal(itemOf(state, 'V1').status, 'stale');
      assert.equal(state.currentlyVerified, false);
      assert.ok(state.verificationBlocks.some((block) => block.code === 'verification.stale'));
    } finally {
      project.cleanup();
    }
  });
});

describe('审查修复 H：执行证据绑定命令开始前的输入', () => {
  it('命令运行中改写实现文件后，记录不算当前通过而应过期阻断', () => {
    const mutatingCommand =
      'node -e "require(\'node:fs\').writeFileSync(\'src/app.js\', \'after\\n\'); process.exit(0)"';
    const project = createProject({
      files: { 'src/app.js': 'before\n' },
      tasks: tasksDocument({ items: [verificationItem({ command: mutatingCommand })] }),
    });
    try {
      const result = runVerify(project);
      assert.equal(result.status, 0, `命令本身成功：${result.stdout}${result.stderr}`);
      const record = JSON.parse(result.stdout).evidence;
      assert.equal(record.outcome, 'passed');
      assert.equal(record.exitCode, 0);
      assert.equal(project.read('src/app.js'), 'after\n', '命令确实在运行期间改写了实现文件');

      const { result: stateResult, state } = stateOf(project);
      assert.equal(stateResult.status, 1, '存在验证阻断时 verification 应以 1 退出');
      const item = itemOf(state, 'V1');
      assert.equal(item.status, 'stale', '证据必须绑定开始前输入，运行后变化应为过期');
      assert.equal(state.currentlyVerified, false);
      assert.ok(
        state.verificationBlocks.some(
          (block) => block.code === 'verification.stale' && block.verificationItem === 'V1',
        ),
      );
    } finally {
      project.cleanup();
    }
  });
});
