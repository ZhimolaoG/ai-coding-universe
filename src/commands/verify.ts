import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  collectWorkspaceInputs,
  computeInputFingerprint,
  EVIDENCE_RECORD_VERSION,
  evidenceRootDirectory,
  INPUT_FINGERPRINT_VERSION,
  nextEvidenceId,
  readExecutionRecords,
  writeExecutionRecord,
  type EvidenceAttachment,
  type ExecutionRecord,
} from '../core/evidence.js';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import {
  EVIDENCE_METHOD_LABELS,
  VERIFICATION_ID_PATTERN,
} from '../core/verification.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseCommandArgs } from './options.js';
import { listActiveChangeIds, loadVerificationContext } from './verification-context.js';

const VERIFY_USAGE =
  'acu verify --change <change-id> --item <V#> [--attach <path>]... [--json]';

interface PendingAttachment {
  readonly name: string;
  readonly content: Buffer;
}

/** 只保留文件名作为附件名，避免附件路径跳出当前执行记录的附件目录。 */
function attachmentFileName(originalPath: string): string {
  const name = [...basename(originalPath)]
    .filter((character) => character.charCodeAt(0) >= 0x20)
    .join('')
    .trim();
  if (name.length === 0 || name === '.' || name === '..') {
    return 'attachment';
  }
  return name;
}

export function runVerify(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseCommandArgs(argv, {
    command: 'verify',
    flags: ['json'],
    values: [
      {
        name: 'change',
        missingValue: '--change 需要一个变更 ID，例如 --change add-login。',
        duplicateMessage: '--change 只能指定一次。',
      },
      {
        name: 'item',
        missingValue: '--item 需要一个验证项编号，例如 --item V1。',
        duplicateMessage: '--item 只能指定一次。',
      },
      {
        name: 'attach',
        multiple: true,
        missingValue: '--attach 需要一个可读取的附件文件路径。',
      },
    ],
  });
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const json = parsed.value.flags.includes('json');
  const changeId = parsed.value.values.get('change')?.[0];
  const itemId = parsed.value.values.get('item')?.[0];
  if (changeId === undefined) {
    return usageError(
      io,
      'verify 需要 --change <change-id>，用于指定要执行验证项的活跃变更。',
      `用法：${VERIFY_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (itemId === undefined) {
    return usageError(
      io,
      'verify 需要 --item <V#>，用于指定要真实执行的验证项。',
      `用法：${VERIFY_USAGE}。运行 acu --help 查看用法。`,
    );
  }

  const reject = (code: string, message: string): number => {
    if (json) {
      io.out(
        `${JSON.stringify({ version: 1, ok: false, code, message, changeId }, null, 2)}\n`,
      );
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };
  const rejectIssues = (issues: readonly ValidationIssue[]): number => {
    if (json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, issues }, null, 2)}\n`);
    } else {
      io.err(`验证执行失败：发现 ${issues.length} 个问题。\n`);
      io.err(formatIssues(issues));
    }
    return 1;
  };

  const cwd = runtime.cwd;
  if (!isValidChangeId(changeId)) {
    return reject(
      'change.invalid-id',
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
  }
  if (!listActiveChangeIds(cwd).includes(changeId)) {
    return reject(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
    );
  }
  if (!VERIFICATION_ID_PATTERN.test(itemId)) {
    return reject(
      'verification.invalid-item-id',
      `无效的验证项编号「${itemId}」：验证项编号必须是 V 后接正整数（V1、V2……），不能有前导零或其它字符。`,
    );
  }

  const context = loadVerificationContext(cwd, changeId);
  if (context.issues.length > 0) {
    return rejectIssues(context.issues);
  }
  const item = context.items.find((candidate) => candidate.id === itemId);
  if (item === undefined) {
    return reject(
      'verification.item-not-found',
      `验证项 ${itemId} 不存在于变更 ${changeId} 的任务清单中；请先声明验证项再执行。`,
    );
  }
  if (!item.requiredEvidence.includes('execution-record')) {
    const accepted = Object.entries(EVIDENCE_METHOD_LABELS)
      .filter(([, method]) => item.requiredEvidence.includes(method))
      .map(([label]) => label)
      .join('、');
    return reject(
      'verification.item-not-executable',
      `验证项 ${item.id} 不接受「工具执行」证据，不能用真实命令的执行记录满足；它只接受「${accepted}」，需要按可接受的方式取得证据。`,
    );
  }
  if (item.command === null || item.command.length === 0) {
    return reject(
      'verification.missing-command',
      `验证项 ${item.id} 没有声明可运行的命令；请在任务清单的验证项中写「- 命令：<命令>」。`,
    );
  }

  const attachments: PendingAttachment[] = [];
  for (const attachPath of parsed.value.values.get('attach') ?? []) {
    const absolutePath = resolve(cwd, attachPath);
    try {
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        throw new Error('not a file');
      }
      attachments.push({
        name: attachmentFileName(absolutePath),
        content: readFileSync(absolutePath),
      });
    } catch {
      return reject(
        'evidence.attachment-unreadable',
        `无法读取附件「${attachPath}」：--attach 只能指向已存在的普通文件；本次未执行命令。`,
      );
    }
  }

  const existingEvidence = readExecutionRecords(cwd, changeId);
  if (existingEvidence.issues.length > 0) {
    return rejectIssues(existingEvidence.issues);
  }
  const evidenceId = nextEvidenceId(cwd, changeId);

  // 真实启动子进程。JSON 模式下丢弃子进程输出，保证 stdout 只有一个 JSON 文档；
  // 非 JSON 模式继承终端输出。两种模式都不把完整输出或环境变量值写入记录。
  const startedAt = new Date().toISOString();
  const child = spawnSync(item.command, {
    cwd,
    shell: true,
    stdio: ['ignore', json ? 'ignore' : 'inherit', json ? 'ignore' : 'inherit'],
    windowsHide: true,
  });
  const endedAt = new Date().toISOString();
  const exitCode = typeof child.status === 'number' ? child.status : null;
  const signal = typeof child.signal === 'string' ? child.signal : null;
  const failureCode =
    child.error === undefined
      ? null
      : ((child.error as NodeJS.ErrnoException).code ?? 'spawn-error');
  const outcome: 'passed' | 'failed' =
    exitCode === 0 && failureCode === null ? 'passed' : 'failed';

  // 在真实执行完成后读取当前工作输入：记录适用于运行结束后的工作状态。
  const inputs = collectWorkspaceInputs(cwd);
  const recordAttachments: EvidenceAttachment[] = [];
  const attachmentDirectory = join(evidenceRootDirectory(cwd, changeId), 'attachments', evidenceId);
  let recordWritten = false;
  try {
    const usedNames = new Set<string>();
    for (const [index, attachment] of attachments.entries()) {
      let storedName = attachment.name;
      if (usedNames.has(storedName)) {
        storedName = `${index + 1}-${storedName}`;
      }
      usedNames.add(storedName);
      mkdirSync(attachmentDirectory, { recursive: true });
      writeFileSync(join(attachmentDirectory, storedName), attachment.content);
      recordAttachments.push({
        name: attachment.name,
        storedAs: `evidence/attachments/${evidenceId}/${storedName}`,
        bytes: attachment.content.length,
        sha256: createHash('sha256').update(attachment.content).digest('hex'),
      });
    }

    const record: ExecutionRecord = {
      version: EVIDENCE_RECORD_VERSION,
      id: evidenceId,
      kind: 'execution-record',
      verificationItem: item.id,
      command: item.command,
      workingDirectory: cwd,
      exitCode,
      signal,
      outcome,
      startedAt,
      endedAt,
      inputFingerprint: computeInputFingerprint(item, inputs),
      inputFingerprintVersion: INPUT_FINGERPRINT_VERSION,
      attachments: recordAttachments,
      failureReason: failureCode,
    };
    writeExecutionRecord(cwd, changeId, record);
    recordWritten = true;

    if (json) {
      io.out(
        `${JSON.stringify(
          {
            version: 1,
            ok: outcome === 'passed',
            changeId,
            verificationItem: item.id,
            outcome,
            exitCode,
            evidence: record,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      const lines = [
        `验证项 ${item.id}：${outcome === 'passed' ? '通过' : '失败'}`,
        `命令：${item.command}`,
        `工作目录：${cwd}`,
        `退出码：${exitCode === null ? '无' : exitCode}`,
      ];
      if (signal !== null) {
        lines.push(`终止信号：${signal}`);
      }
      if (failureCode !== null) {
        lines.push(`失败原因：${failureCode}`);
      }
      lines.push(
        `证据记录：${record.id}（acu/changes/${changeId}/evidence/executions/${record.id}.json）`,
      );
      io.out(`${lines.join('\n')}\n`);
    }
    return outcome === 'passed' ? 0 : 1;
  } catch {
    if (!recordWritten) {
      try {
        rmSync(attachmentDirectory, { recursive: true, force: true });
      } catch {
        // 清理失败不影响错误报告；执行记录尚未写入。
      }
    }
    return reject(
      'evidence.write-failed',
      `无法保存验证项 ${item.id} 的执行记录；本次真实命令已运行（退出码 ${
        exitCode === null ? '无' : exitCode
      }），但证据没有落盘。`,
    );
  }
}
