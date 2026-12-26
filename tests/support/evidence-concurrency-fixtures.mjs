import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { BUILT_CLI, createTempProject } from './temp-project.mjs';

const VALID_CONFIG = [
  'version: 1',
  'language: zh-CN',
  'project:',
  '  name: demo-project',
  '  summary: 用于验证并发取证的示例项目。',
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

export const SUCCESS_COMMAND = 'node -e "process.exit(0)"';

export function verificationItem({
  id = 'V1',
  title = '登录表单校验通过',
  evidence = '工具执行',
  command = SUCCESS_COMMAND,
  tasks = 'T1',
  requirements = 'REQ-AUTH-001',
} = {}) {
  const fields = [
    ['证据方式', evidence],
    ...(evidence.includes('工具执行') && command !== null ? [['命令', command]] : []),
    ['通过标准', '运行声明的检查并核对结果。'],
    ['关联任务', tasks],
    ['对应需求', requirements],
    ...(evidence.includes('观察证据')
      ? [['观察方式', '打开登录页并核对可见结果。']]
      : []),
  ].map(([label, value]) => `- ${label}：${value}`);
  return [
    `### ${id} ${title}`,
    '',
    ...fields,
    '',
  ].join('\n');
}

export function tasksDocument({ items = [verificationItem()] } = {}) {
  return [
    '# 任务清单：add-login',
    '',
    '## 任务',
    '',
    '- [ ] **T1** 建立登录表单的校验规则',
    '  - 对应需求：REQ-AUTH-001',
    '  - 依赖：无',
    '  - 验证：运行验证项的命令并核对结果。',
    '',
    '## 验证项',
    '',
    ...items,
  ].join('\n');
}

export function createProject({ items, files = {} } = {}) {
  const project = createTempProject();
  project.write('acu/config.yaml', VALID_CONFIG);
  project.write('acu/changes/add-login/proposal.md', PROPOSAL);
  project.write('acu/changes/add-login/specs/auth/spec.md', DELTA);
  project.write('acu/changes/add-login/tasks.md', tasksDocument({ items }));
  for (const [path, content] of Object.entries(files)) {
    project.write(path, content);
  }
  return project;
}

export function verifyArgs(extraArgs = []) {
  return ['verify', '--change', 'add-login', '--item', 'V1', '--json', ...extraArgs];
}

export function observeArgs(item = 'V2', extraArgs = []) {
  return [
    'observe',
    '--change',
    'add-login',
    '--item',
    item,
    '--observer',
    'agent',
    '--operation',
    '打开登录页并核对可见结果。',
    '--result',
    'passed',
    '--json',
    ...extraArgs,
  ];
}

/** 启动 CLI 并捕获 stdout/stderr；返回可终止的子进程句柄与完成 Promise。 */
export function startCli(project, args) {
  const captureDir = mkdtempSync(join(tmpdir(), 'acu-concurrency-'));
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
  let closed = false;
  const closeOnce = () => {
    if (closed) {
      return;
    }
    closed = true;
    closeSync(stdoutFd);
    closeSync(stderrFd);
  };
  const done = new Promise((resolve, reject) => {
    child.on('error', (error) => {
      closeOnce();
      rmSync(captureDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
      reject(error);
    });
    child.on('close', (status) => {
      closeOnce();
      const stdout = readFileSync(stdoutPath, 'utf8');
      const stderr = readFileSync(stderrPath, 'utf8');
      rmSync(captureDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
      resolve({ status, stdout, stderr });
    });
  });
  return { child, done };
}

export function runCliAsync(project, args) {
  return startCli(project, args).done;
}

export function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function addJunkDirectories(directory, count, prefix) {
  mkdirSync(directory, { recursive: true });
  for (let index = 0; index < count; index += 1) {
    mkdirSync(join(directory, `${prefix}${String(index).padStart(5, '0')}`));
  }
}

/** observe 在预留后还要计算输入指纹；增加输入文件会把这段窗口拉长到可稳定交错。 */
export function addSourceFiles(project, count) {
  const directory = project.path('src');
  mkdirSync(directory, { recursive: true });
  const payload = `export const value = ${'1'.repeat(400)};\n`;
  for (let index = 0; index < count; index += 1) {
    writeFileSync(join(directory, `file-${String(index).padStart(5, '0')}.js`), payload);
  }
}

/**
 * 放大竞态窗口：无人为延迟的并发实测很少撞上，交错启动才会让扫描与
 * 预留之间出现可重复的间隙。先固定重复最易命中的间隔，再覆盖两侧。
 */
export const RACE_DELAYS = [
  ...Array.from({ length: 24 }, () => 75),
  ...Array.from({ length: 7 }, () => 70),
  ...Array.from({ length: 7 }, () => 80),
  60,
  65,
  85,
  90,
];

export const OBSERVE_RACE_DELAYS = Array.from({ length: 12 }, () => [
  170, 175, 180, 185, 190,
]).flat();
