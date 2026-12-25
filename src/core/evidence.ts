import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import type { ConfiguredCheck } from './checks.js';
import { readConfiguredChecks } from './config.js';
import { makeIssue, type ValidationIssue } from './issues.js';
import type { VerificationItem } from './verification.js';

/** 单份执行记录的结构版本；与只读验证状态的 version 相互独立。 */
export const EVIDENCE_RECORD_VERSION = 1 as const;
/** 输入指纹所用算法的版本；输入集合或算法变化时升版，使旧记录自然成为历史。 */
export const INPUT_FINGERPRINT_VERSION = 1 as const;

/** 用户显式添加的附件；记录只保存经 ACU 显式复制的副本引用。 */
export interface EvidenceAttachment {
  readonly name: string;
  /** 相对于变更目录的附件副本路径。 */
  readonly storedAs: string;
  readonly bytes: number;
  readonly sha256: string;
}

/**
 * 一次真实命令执行留下的验证证据。记录不含完整输出与环境变量值；
 * 成功和失败都如实保存，写入后不删除、不改写。
 */
export interface ExecutionRecord {
  readonly version: typeof EVIDENCE_RECORD_VERSION;
  readonly id: string;
  readonly kind: 'execution-record';
  readonly verificationItem: string;
  readonly command: string;
  readonly workingDirectory: string;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly outcome: 'passed' | 'failed';
  readonly startedAt: string;
  readonly endedAt: string;
  readonly inputFingerprint: string;
  readonly inputFingerprintVersion: number;
  readonly attachments: readonly EvidenceAttachment[];
  /** 未能启动、被信号终止等没有正常退出时的简短原因码；不含原始错误文本。 */
  readonly failureReason: string | null;
}

/** 观察证据的观察者：代理实际观察与用户观察必须明确区分。 */
export type ObservationObserver = 'agent' | 'user';

/**
 * 一次实际观察留下的验证证据。记录观察者、实际操作、结果与时间；
 * 主观体验或业务签收还要求 `userConfirmed` 为 true。记录不保存环境变量值。
 */
export interface ObservationRecord {
  readonly version: typeof EVIDENCE_RECORD_VERSION;
  readonly id: string;
  readonly kind: 'observation-evidence';
  readonly verificationItem: string;
  readonly observer: ObservationObserver;
  /** 观察者实际执行的操作、观察对象与可见结果。 */
  readonly operation: string;
  readonly outcome: 'passed' | 'failed';
  /** 实际观察发生的时间（ISO 8601）。 */
  readonly observedAt: string;
  /** 记入 ACU 证据目录的时间（ISO 8601）；用于按追加顺序选取当前证据。 */
  readonly recordedAt: string;
  /** 用户是否明确确认了这次观察/签收；只有用户确认的主观或业务签收才成立。 */
  readonly userConfirmed: boolean;
  readonly confirmedAt: string | null;
  readonly inputFingerprint: string;
  readonly inputFingerprintVersion: number;
  readonly attachments: readonly EvidenceAttachment[];
}

/** 任一可接受的验证证据记录；执行记录与观察证据由 `kind` 区分。 */
export type VerificationRecord = ExecutionRecord | ObservationRecord;

export interface EvidenceReadResult {
  readonly records: readonly ExecutionRecord[];
  readonly issues: readonly ValidationIssue[];
}

export interface ObservationReadResult {
  readonly records: readonly ObservationRecord[];
  readonly issues: readonly ValidationIssue[];
}

/** 变更的执行证据根目录（绝对路径）。 */
export function evidenceRootDirectory(cwd: string, changeId: string): string {
  return join(cwd, 'acu', 'changes', changeId, 'evidence');
}

/** 执行记录的存放目录（绝对路径）。 */
export function executionsDirectory(cwd: string, changeId: string): string {
  return join(evidenceRootDirectory(cwd, changeId), 'executions');
}

/** 观察证据的存放目录（绝对路径）。 */
export function observationsDirectory(cwd: string, changeId: string): string {
  return join(evidenceRootDirectory(cwd, changeId), 'observations');
}

function compareEvidenceNames(a: string, b: string): number {
  const numberA = Number.parseInt(/^E([1-9]\d*)\.json$/u.exec(a)?.[1] ?? '', 10);
  const numberB = Number.parseInt(/^E([1-9]\d*)\.json$/u.exec(b)?.[1] ?? '', 10);
  const validA = Number.isFinite(numberA) && numberA > 0;
  const validB = Number.isFinite(numberB) && numberB > 0;
  if (validA && validB && numberA !== numberB) {
    return numberA - numberB;
  }
  if (validA !== validB) {
    return validA ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAttachment(value: unknown): value is EvidenceAttachment {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.storedAs === 'string' &&
    typeof value.bytes === 'number' &&
    Number.isInteger(value.bytes) &&
    value.bytes >= 0 &&
    typeof value.sha256 === 'string'
  );
}

/**
 * 校验从磁盘读回的执行记录。无效记录不会被当成任何验证项的证据，
 * 而是作为可定位问题返回，避免状态读取悄悄漏掉历史。
 */
function invalidReason(value: unknown, expectedId: string): string | null {
  if (!isRecord(value)) {
    return '顶层必须是对象';
  }
  if (value.version !== EVIDENCE_RECORD_VERSION) {
    return '不支持的记录版本';
  }
  if (value.kind !== 'execution-record') {
    return '未知的证据类型';
  }
  if (value.id !== expectedId) {
    return '记录 ID 与文件名不一致';
  }
  if (typeof value.verificationItem !== 'string' || value.verificationItem.length === 0) {
    return '缺少验证项引用';
  }
  if (typeof value.command !== 'string' || value.command.length === 0) {
    return '缺少实际命令';
  }
  if (typeof value.workingDirectory !== 'string' || value.workingDirectory.length === 0) {
    return '缺少工作目录';
  }
  if (
    !(
      value.exitCode === null ||
      (typeof value.exitCode === 'number' && Number.isInteger(value.exitCode))
    )
  ) {
    return '退出码必须是整数或 null';
  }
  if (!(value.signal === null || typeof value.signal === 'string')) {
    return '信号必须是字符串或 null';
  }
  if (value.outcome !== 'passed' && value.outcome !== 'failed') {
    return '结果必须是 passed 或 failed';
  }
  if (value.outcome === 'passed' && value.exitCode !== 0) {
    return '只有退出码为 0 的记录才能是通过';
  }
  if (value.outcome === 'failed' && value.exitCode === 0 && value.failureReason === null) {
    return '退出码为 0 且没有失败原因的记录不能记为失败';
  }
  if (!(
    typeof value.failureReason === 'string' || value.failureReason === null
  )) {
    return '失败原因必须是字符串或 null';
  }
  if (value.outcome === 'passed' && value.failureReason !== null) {
    return '通过记录不能带失败原因';
  }
  if (typeof value.startedAt !== 'string' || typeof value.endedAt !== 'string') {
    return '缺少起止时间';
  }
  const started = Date.parse(value.startedAt);
  const ended = Date.parse(value.endedAt);
  if (Number.isNaN(started) || Number.isNaN(ended) || ended < started) {
    return '起止时间不合法';
  }
  if (typeof value.inputFingerprint !== 'string' || value.inputFingerprint.length === 0) {
    return '缺少输入指纹';
  }
  if (
    typeof value.inputFingerprintVersion !== 'number' ||
    !Number.isInteger(value.inputFingerprintVersion)
  ) {
    return '缺少输入指纹版本';
  }
  if (!Array.isArray(value.attachments) || !value.attachments.every(isAttachment)) {
    return '附件列表不合法';
  }
  return null;
}

/**
 * 读取某个变更的全部执行记录（按记录编号顺序）。记录目录不存在时视为尚无记录。
 * 只读：不创建目录、不改写任何文件。
 */
export function readExecutionRecords(cwd: string, changeId: string): EvidenceReadResult {
  const directory = executionsDirectory(cwd, changeId);
  if (!existsSync(directory)) {
    return { records: [], issues: [] };
  }
  let names: string[];
  try {
    if (!statSync(directory).isDirectory()) {
      throw new Error('not a directory');
    }
    names = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort(compareEvidenceNames);
  } catch {
    return {
      records: [],
      issues: [
        makeIssue({
          code: 'evidence.unreadable',
          file: `acu/changes/${changeId}/evidence/executions`,
          changeId,
          message: `无法读取变更 ${changeId} 的执行记录目录；验证证据必须保存在普通目录中。`,
        }),
      ],
    };
  }

  const records: ExecutionRecord[] = [];
  const issues: ValidationIssue[] = [];
  for (const name of names) {
    const file = `acu/changes/${changeId}/evidence/executions/${name}`;
    const expectedId = name.slice(0, -'.json'.length);
    if (!/^E[1-9]\d*$/u.test(expectedId)) {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `执行记录文件名「${name}」不合法；执行记录必须命名为 E<N>.json（E 后接不带前导零的正整数）。`,
        }),
      );
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    } catch {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `执行记录 ${name} 不是可读取的 JSON；不能安全地把它当作验证证据。`,
        }),
      );
      continue;
    }
    const reason = invalidReason(parsed, expectedId);
    if (reason !== null) {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `执行记录 ${name} 结构不合法（${reason}）；不能安全地把它当作验证证据。`,
        }),
      );
      continue;
    }
    records.push(parsed as ExecutionRecord);
  }
  return { records, issues };
}

/** 下一份执行记录编号；只查看既有文件名，不创建任何东西。 */
export function nextEvidenceId(cwd: string, changeId: string): string {
  let maximum = 0;
  try {
    for (const entry of readdirSync(executionsDirectory(cwd, changeId), {
      withFileTypes: true,
    })) {
      if (!entry.isFile()) {
        continue;
      }
      const number = Number.parseInt(/^E([1-9]\d*)\.json$/u.exec(entry.name)?.[1] ?? '', 10);
      if (Number.isFinite(number) && number > maximum) {
        maximum = number;
      }
    }
  } catch {
    // 目录尚不存在或不可读：从 E1 开始；写入时会再次报告真实错误。
  }
  return `E${maximum + 1}`;
}

/**
 * 写入一份新的执行记录。使用独占创建：已有记录永远不会被覆盖或改写。
 * 返回记录文件的绝对路径。
 */
export function writeExecutionRecord(
  cwd: string,
  changeId: string,
  record: ExecutionRecord,
): string {
  const directory = executionsDirectory(cwd, changeId);
  mkdirSync(directory, { recursive: true });
  const target = join(directory, `${record.id}.json`);
  writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return target;
}

/** 只保留文件名作为附件名，避免附件路径跳出当前证据记录的附件目录。 */
export function attachmentFileName(originalPath: string): string {
  const name = [...basename(originalPath)]
    .filter((character) => character.charCodeAt(0) >= 0x20)
    .join('')
    .trim();
  if (name.length === 0 || name === '.' || name === '..') {
    return 'attachment';
  }
  return name;
}

/** 已读入内存、等待显式保存的附件。 */
export interface PendingAttachment {
  readonly name: string;
  readonly content: Buffer;
}

/**
 * 把显式传入的附件复制到证据目录。只有调用者通过 `--attach` 传入的文件才会被保存；
 * 返回记录所需的附件元数据。写入失败由调用者清理本次新建的附件目录。
 */
export function storeEvidenceAttachments(
  cwd: string,
  changeId: string,
  evidenceId: string,
  attachments: readonly PendingAttachment[],
): EvidenceAttachment[] {
  const stored: EvidenceAttachment[] = [];
  const usedNames = new Set<string>();
  const attachmentDirectory = join(evidenceRootDirectory(cwd, changeId), 'attachments', evidenceId);
  for (const [index, attachment] of attachments.entries()) {
    let storedName = attachment.name;
    if (usedNames.has(storedName)) {
      storedName = `${index + 1}-${storedName}`;
    }
    usedNames.add(storedName);
    mkdirSync(attachmentDirectory, { recursive: true });
    writeFileSync(join(attachmentDirectory, storedName), attachment.content);
    stored.push({
      name: attachment.name,
      storedAs: `evidence/attachments/${evidenceId}/${storedName}`,
      bytes: attachment.content.length,
      sha256: createHash('sha256').update(attachment.content).digest('hex'),
    });
  }
  return stored;
}

/** 校验从磁盘读回的观察记录；无效记录作为可定位问题返回，绝不当作证据。 */
function invalidObservationReason(value: unknown, expectedId: string): string | null {
  if (!isRecord(value)) {
    return '顶层必须是对象';
  }
  if (value.version !== EVIDENCE_RECORD_VERSION) {
    return '不支持的记录版本';
  }
  if (value.kind !== 'observation-evidence') {
    return '未知的证据类型';
  }
  if (value.id !== expectedId) {
    return '记录 ID 与文件名不一致';
  }
  if (typeof value.verificationItem !== 'string' || value.verificationItem.length === 0) {
    return '缺少验证项引用';
  }
  if (value.observer !== 'agent' && value.observer !== 'user') {
    return '观察者必须是 agent 或 user';
  }
  if (typeof value.operation !== 'string' || value.operation.trim().length === 0) {
    return '缺少实际操作';
  }
  if (value.outcome !== 'passed' && value.outcome !== 'failed') {
    return '结果必须是 passed 或 failed';
  }
  if (
    typeof value.observedAt !== 'string' ||
    typeof value.recordedAt !== 'string' ||
    Number.isNaN(Date.parse(value.observedAt)) ||
    Number.isNaN(Date.parse(value.recordedAt))
  ) {
    return '缺少合法的观察或记录时间';
  }
  if (typeof value.userConfirmed !== 'boolean') {
    return '必须说明是否经用户确认';
  }
  if (value.userConfirmed) {
    if (typeof value.confirmedAt !== 'string' || Number.isNaN(Date.parse(value.confirmedAt))) {
      return '用户确认缺少确认时间';
    }
  } else if (value.confirmedAt !== null) {
    return '未经用户确认时不能记录确认时间';
  }
  if (typeof value.inputFingerprint !== 'string' || value.inputFingerprint.length === 0) {
    return '缺少输入指纹';
  }
  if (
    typeof value.inputFingerprintVersion !== 'number' ||
    !Number.isInteger(value.inputFingerprintVersion)
  ) {
    return '缺少输入指纹版本';
  }
  if (!Array.isArray(value.attachments) || !value.attachments.every(isAttachment)) {
    return '附件列表不合法';
  }
  return null;
}

/**
 * 读取某个变更的全部观察记录（按记录编号顺序）。记录目录不存在时视为尚无记录。
 * 只读：不创建目录、不改写任何文件。
 */
export function readObservationRecords(cwd: string, changeId: string): ObservationReadResult {
  const directory = observationsDirectory(cwd, changeId);
  if (!existsSync(directory)) {
    return { records: [], issues: [] };
  }
  let names: string[];
  try {
    if (!statSync(directory).isDirectory()) {
      throw new Error('not a directory');
    }
    names = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort(compareEvidenceNames);
  } catch {
    return {
      records: [],
      issues: [
        makeIssue({
          code: 'evidence.unreadable',
          file: `acu/changes/${changeId}/evidence/observations`,
          changeId,
          message: `无法读取变更 ${changeId} 的观察记录目录；验证证据必须保存在普通目录中。`,
        }),
      ],
    };
  }

  const records: ObservationRecord[] = [];
  const issues: ValidationIssue[] = [];
  for (const name of names) {
    const file = `acu/changes/${changeId}/evidence/observations/${name}`;
    const expectedId = name.slice(0, -'.json'.length);
    if (!/^O[1-9]\d*$/u.test(expectedId)) {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `观察记录文件名「${name}」不合法；观察记录必须命名为 O<N>.json（O 后接不带前导零的正整数）。`,
        }),
      );
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    } catch {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `观察记录 ${name} 不是可读取的 JSON；不能安全地把它当作验证证据。`,
        }),
      );
      continue;
    }
    const reason = invalidObservationReason(parsed, expectedId);
    if (reason !== null) {
      issues.push(
        makeIssue({
          code: 'evidence.invalid-record',
          file,
          changeId,
          message: `观察记录 ${name} 结构不合法（${reason}）；不能安全地把它当作验证证据。`,
        }),
      );
      continue;
    }
    records.push(parsed as ObservationRecord);
  }
  return { records, issues };
}

/** 下一份观察记录编号；只查看既有文件名，不创建任何东西。 */
export function nextObservationId(cwd: string, changeId: string): string {
  let maximum = 0;
  try {
    for (const entry of readdirSync(observationsDirectory(cwd, changeId), {
      withFileTypes: true,
    })) {
      if (!entry.isFile()) {
        continue;
      }
      const number = Number.parseInt(/^O([1-9]\d*)\.json$/u.exec(entry.name)?.[1] ?? '', 10);
      if (Number.isFinite(number) && number > maximum) {
        maximum = number;
      }
    }
  } catch {
    // 目录尚不存在或不可读：从 O1 开始；写入时会再次报告真实错误。
  }
  return `O${maximum + 1}`;
}

/**
 * 写入一份新的观察记录。使用独占创建：已有记录永远不会被覆盖或改写。
 * 返回记录文件的绝对路径。
 */
export function writeObservationRecord(
  cwd: string,
  changeId: string,
  record: ObservationRecord,
): string {
  const directory = observationsDirectory(cwd, changeId);
  mkdirSync(directory, { recursive: true });
  const target = join(directory, `${record.id}.json`);
  writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return target;
}

export interface WorkspaceFileDigest {
  readonly path: string;
  readonly sha256: string;
}

/** 计算输入指纹时共享的工作区事实：相关文件摘要与当前已登记的检查命令。 */
export interface WorkspaceInputs {
  readonly files: readonly WorkspaceFileDigest[];
  readonly configuredChecks: readonly ConfiguredCheck[];
}

const ALWAYS_EXCLUDED_DIRECTORIES = new Set(['.git', '.hg', '.svn', 'node_modules', 'acu']);
const FALLBACK_EXCLUDED_DIRECTORIES = new Set([
  '.next',
  '.nuxt',
  '.output',
  '.cache',
  '.turbo',
  '.vite',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  'out',
  'coverage',
  'dist',
  'build',
]);

function isRelevantProjectPath(path: string): boolean {
  const normalized = path.split('\\').join('/');
  if (normalized.length === 0 || normalized.startsWith('/')) {
    return false;
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.' || segment.length === 0)) {
    return false;
  }
  if (segments.some((segment) => ALWAYS_EXCLUDED_DIRECTORIES.has(segment))) {
    return false;
  }
  return true;
}

/** 优先用 Git 的已跟踪与未被忽略文件清单；不在 Git 仓库或 Git 不可用时退回目录遍历。 */
function listProjectFiles(cwd: string): string[] {
  const listed = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 128 * 1024 * 1024,
    },
  );
  if (listed.error === undefined && listed.status === 0 && typeof listed.stdout === 'string') {
    return listed.stdout.split('\0').filter((path) => path.length > 0);
  }

  const files: string[] = [];
  const walk = (directory: string, prefix: string): void => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
    } catch {
      return;
    }
    for (const entry of entries) {
      const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (
          ALWAYS_EXCLUDED_DIRECTORIES.has(entry.name) ||
          FALLBACK_EXCLUDED_DIRECTORIES.has(entry.name)
        ) {
          continue;
        }
        walk(join(directory, entry.name), relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  };
  walk(cwd, '');
  return files;
}

function readConfigChecks(cwd: string): ConfiguredCheck[] {
  const configPath = join(cwd, 'acu', 'config.yaml');
  try {
    if (!statSync(configPath).isFile()) {
      return [];
    }
    return readConfiguredChecks(readFileSync(configPath, 'utf8'));
  } catch {
    return [];
  }
}

/**
 * 收集当前工作状态的共享输入：除 ACU 目录外、未被项目忽略的相关项目文件内容摘要，
 * 以及 acu/config.yaml 中已登记的检查命令。ACU 记账、审核报告、旧证据、任务勾选与
 * 规范文档都不在这个集合里，因此它们变化不会让证据过期。
 */
export function collectWorkspaceInputs(cwd: string): WorkspaceInputs {
  const seen = new Set<string>();
  const files: WorkspaceFileDigest[] = [];
  const candidates = listProjectFiles(cwd)
    .map((path) => path.split('\\').join('/'))
    .filter((path) => isRelevantProjectPath(path))
    .sort();
  for (const path of candidates) {
    if (seen.has(path)) {
      continue;
    }
    seen.add(path);
    try {
      const absolutePath = join(cwd, path);
      if (!statSync(absolutePath).isFile()) {
        continue;
      }
      const content = readFileSync(absolutePath);
      files.push({ path, sha256: createHash('sha256').update(content).digest('hex') });
    } catch {
      // 无法读取或运行期间被删除的文件不进入摘要；下一次计算会看到真实状态。
    }
  }
  return { files, configuredChecks: readConfigChecks(cwd) };
}

/**
 * 计算一个验证项当前定义与当前工作输入的指纹。验证项定义包含实际命令、
 * 通过标准、证据方式、关联任务与需求、环境与观察方式；行号不进入指纹，
 * 因此移动条目或改任务勾选不会让它过期。
 */
export function computeInputFingerprint(item: VerificationItem, inputs: WorkspaceInputs): string {
  const payload = {
    inputFingerprintVersion: INPUT_FINGERPRINT_VERSION,
    verificationItem: {
      id: item.id,
      title: item.title,
      requiredEvidence: [...item.requiredEvidence],
      passCriteria: item.passCriteria,
      tasks: [...item.tasks],
      requirements: [...item.requirements],
      environment: item.environment,
      environmentPrerequisites: [...item.environmentPrerequisites],
      observationMethod: item.observationMethod,
      // 只对需要用户确认的验证项加入该字段，保持既有不需要确认的验证项指纹不变。
      ...(item.requiresUserConfirmation ? { requiresUserConfirmation: true } : {}),
      command: item.command,
    },
    command: item.command,
    configuredChecks: inputs.configuredChecks.map((check) => ({
      key: check.key,
      command: check.command,
    })),
    files: inputs.files.map((file) => ({ path: file.path, sha256: file.sha256 })),
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
