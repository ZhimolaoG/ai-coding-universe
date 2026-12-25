import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  attachmentFileName,
  collectWorkspaceInputs,
  computeInputFingerprint,
  EVIDENCE_RECORD_VERSION,
  evidenceRootDirectory,
  INPUT_FINGERPRINT_VERSION,
  nextObservationId,
  readObservationRecords,
  storeEvidenceAttachments,
  writeObservationRecord,
  type ObservationObserver,
  type ObservationRecord,
  type PendingAttachment,
} from '../core/evidence.js';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import { VERIFICATION_ID_PATTERN } from '../core/verification.js';
import { evaluateEnvironmentPrerequisites } from '../core/verification-state.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseCommandArgs } from './options.js';
import { listActiveChangeIds, loadVerificationContext } from './verification-context.js';

const OBSERVE_USAGE =
  'acu observe --change <change-id> --item <V#> --observer <agent|user> --operation <text> --result <passed|failed> [--at <ISO 8601>] [--attach <path>]... [--confirm] [--json]';

function isObserver(value: string): value is ObservationObserver {
  return value === 'agent' || value === 'user';
}

export function runObserve(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseCommandArgs(argv, {
    command: 'observe',
    flags: ['json', 'confirm'],
    values: [
      {
        name: 'change',
        missingValue: '--change 需要一个变更 ID，例如 --change add-login。',
        duplicateMessage: '--change 只能指定一次。',
      },
      {
        name: 'item',
        missingValue: '--item 需要一个验证项编号，例如 --item V2。',
        duplicateMessage: '--item 只能指定一次。',
      },
      {
        name: 'observer',
        missingValue: '--observer 需要 agent 或 user，明确谁实际完成了观察。',
        duplicateMessage: '--observer 只能指定一次。',
      },
      {
        name: 'operation',
        missingValue: '--operation 需要写出实际观察的操作、对象与可见结果。',
        duplicateMessage: '--operation 只能指定一次。',
      },
      {
        name: 'result',
        missingValue: '--result 需要 passed 或 failed，如实记录观察结果。',
        duplicateMessage: '--result 只能指定一次。',
      },
      {
        name: 'at',
        missingValue: '--at 需要一个 ISO 8601 观察时间，例如 --at 2026-12-25T10:00:00Z。',
        duplicateMessage: '--at 只能指定一次。',
      },
      {
        name: 'attach',
        multiple: true,
        missingValue: '--attach 需要一个可读取的附件文件路径。',
      },
    ],
  });
  if (!parsed.ok) {
    return usageError(io, parsed.message, `用法：${OBSERVE_USAGE}。`);
  }
  const json = parsed.value.flags.includes('json');
  const confirm = parsed.value.flags.includes('confirm');
  const changeId = parsed.value.values.get('change')?.[0];
  const itemId = parsed.value.values.get('item')?.[0];
  const observerValue = parsed.value.values.get('observer')?.[0];
  const operation = parsed.value.values.get('operation')?.[0];
  const result = parsed.value.values.get('result')?.[0];
  const atValue = parsed.value.values.get('at')?.[0];

  if (changeId === undefined) {
    return usageError(
      io,
      'observe 需要 --change <change-id>，用于指定要记录观察证据的活跃变更。',
      `用法：${OBSERVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (itemId === undefined) {
    return usageError(
      io,
      'observe 需要 --item <V#>，用于指定要记录观察证据的验证项。',
      `用法：${OBSERVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (observerValue === undefined) {
    return usageError(
      io,
      'observe 需要 --observer <agent|user>，明确是代理实际观察还是用户实际观察。',
      `用法：${OBSERVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (!isObserver(observerValue)) {
    return usageError(
      io,
      `无效的观察者「${observerValue}」：只能是 agent（代理实际观察）或 user（用户实际观察）。`,
      `用法：${OBSERVE_USAGE}。`,
    );
  }
  if (operation === undefined) {
    return usageError(
      io,
      'observe 需要 --operation <text>，写出实际观察的操作、对象与可见结果。',
      `用法：${OBSERVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (result === undefined) {
    return usageError(
      io,
      'observe 需要 --result <passed|failed>，如实记录观察结果。',
      `用法：${OBSERVE_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  if (result !== 'passed' && result !== 'failed') {
    return usageError(
      io,
      `无效的观察结果「${result}」：只能是 passed 或 failed。`,
      `用法：${OBSERVE_USAGE}。`,
    );
  }
  const observer = observerValue;
  const outcome: 'passed' | 'failed' = result;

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
      io.err(`记录观察证据失败：发现 ${issues.length} 个问题。\n`);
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
  let observedAt: string;
  try {
    const date = atValue === undefined ? new Date() : new Date(atValue);
    if (Number.isNaN(date.getTime())) {
      throw new Error('invalid date');
    }
    observedAt = date.toISOString();
  } catch {
    return reject(
      'observation.invalid-time',
      `无效的观察时间「${atValue ?? ''}」：--at 必须是可解析的 ISO 8601 时间。`,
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
      `验证项 ${itemId} 不存在于变更 ${changeId} 的任务清单中；请先声明验证项再记录观察证据。`,
    );
  }
  if (!item.requiredEvidence.includes('observation-evidence')) {
    return reject(
      'verification.item-not-observable',
      `验证项 ${item.id} 不接受「观察证据」；它只接受「工具执行」，需要用 acu verify 产生真实执行记录。`,
    );
  }
  const missingPrerequisites = evaluateEnvironmentPrerequisites(item)
    .flatMap((entry) => entry.missing);
  if (missingPrerequisites.length > 0) {
    return reject(
      'verification.prerequisites-missing',
      `验证项 ${item.id} 的外部前提缺失：环境变量 ${missingPrerequisites.join('、')} 未设置；尚未实际验收，保持未运行。只报告环境变量名，不记录变量值。`,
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
        `无法读取附件「${attachPath}」：--attach 只能指向已存在的普通文件；本次未写入观察记录。`,
      );
    }
  }

  const existing = readObservationRecords(cwd, changeId);
  if (existing.issues.length > 0) {
    return rejectIssues(existing.issues);
  }
  const observationId = nextObservationId(cwd, changeId);
  const recordedAt = new Date().toISOString();
  const attachmentDirectory = join(
    evidenceRootDirectory(cwd, changeId),
    'attachments',
    observationId,
  );
  let recordWritten = false;
  try {
    const recordAttachments = storeEvidenceAttachments(
      cwd,
      changeId,
      observationId,
      attachments,
    );
    const record: ObservationRecord = {
      version: EVIDENCE_RECORD_VERSION,
      id: observationId,
      kind: 'observation-evidence',
      verificationItem: item.id,
      observer,
      operation,
      outcome,
      observedAt,
      recordedAt,
      userConfirmed: confirm,
      confirmedAt: confirm ? recordedAt : null,
      inputFingerprint: computeInputFingerprint(item, collectWorkspaceInputs(cwd)),
      inputFingerprintVersion: INPUT_FINGERPRINT_VERSION,
      attachments: recordAttachments,
    };
    writeObservationRecord(cwd, changeId, record);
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
            evidence: record,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      const lines = [
        `验证项 ${item.id}：${outcome === 'passed' ? '通过' : '失败'}（${observer === 'agent' ? '代理观察' : '用户观察'}）`,
        `实际操作：${operation}`,
        `观察时间：${observedAt}`,
        `用户确认：${confirm ? `已确认（${recordedAt}）` : '未经用户确认'}`,
        `证据记录：${observationId}（acu/changes/${changeId}/evidence/observations/${observationId}.json）`,
      ];
      io.out(`${lines.join('\n')}\n`);
    }
    return outcome === 'passed' ? 0 : 1;
  } catch {
    if (!recordWritten) {
      try {
        rmSync(attachmentDirectory, { recursive: true, force: true });
      } catch {
        // 清理失败不影响错误报告；观察记录尚未写入。
      }
    }
    return reject(
      'evidence.write-failed',
      `无法保存验证项 ${item.id} 的观察记录；证据没有落盘。`,
    );
  }
}
