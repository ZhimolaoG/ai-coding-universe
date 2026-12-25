import { isValidChangeId } from '../core/proposal.js';
import type { ValidationIssue } from '../core/issues.js';
import { readConfiguredChecks } from '../core/config.js';
import {
  evaluateCheckRegistration,
  readCheckDecisions,
  readPackageScripts,
} from '../core/check-registration.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  collectWorkspaceInputs,
  computeInputFingerprint,
  readExecutionRecords,
} from '../core/evidence.js';
import {
  deriveVerificationState,
  type VerificationItemState,
  type VerificationItemStatus,
  type VerificationState,
} from '../core/verification-state.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseJsonChangeArgs } from './options.js';
import { listActiveChangeIds, loadVerificationContext } from './verification-context.js';

const VERIFICATION_USAGE = 'acu verification --change <change-id> [--json]';

const ITEM_STATUS_LABELS: Readonly<Record<VerificationItemStatus, string>> = {
  'not-run': '未运行',
  passed: '当前通过',
  failed: '失败',
  stale: '证据过期',
};

function renderItemLine(item: VerificationItemState): string {
  const details: string[] = [];
  if (item.currentEvidence !== null) {
    details.push(`当前证据 ${item.currentEvidence}`);
  }
  if (item.evidenceHistory.length > 0) {
    details.push(`历史 ${item.evidenceHistory.join('、')}`);
  }
  const suffix = details.length === 0 ? '' : `（${details.join('；')}）`;
  return `  ${item.id} ${item.title}：${ITEM_STATUS_LABELS[item.status]}${suffix}`;
}

export function renderHumanState(state: VerificationState): string {
  const delivery =
    state.taskCompletion.state === 'complete'
      ? `已完成（${state.taskCompletion.completed}/${state.taskCompletion.total}）`
      : state.taskCompletion.state === 'incomplete'
        ? `未完成（${state.taskCompletion.completed}/${state.taskCompletion.total}）`
        : '未声明';
  const lines = [
    `变更：${state.changeId}`,
    `任务完成：${delivery}`,
    `当前验证通过：${state.currentlyVerified ? '是' : '否'}`,
  ];
  if (state.verificationItems.length === 0) {
    lines.push('验证项：未声明');
  } else {
    lines.push(`验证项（${state.verificationItems.length}）：`);
    for (const item of state.verificationItems) {
      lines.push(renderItemLine(item));
    }
  }
  if (state.evidence.length > 0) {
    lines.push(`证据记录（${state.evidence.length}）：`);
    for (const record of state.evidence) {
      const mark = record.current
        ? '当前证据'
        : record.applicable
          ? '当前输入适用'
          : '历史记录（已过期或不适用）';
      lines.push(
        `  ${record.id} ${record.verificationItem} ${record.outcome === 'passed' ? '通过' : '失败'}，退出码 ${
          record.exitCode === null ? '无' : record.exitCode
        }；${mark}`,
      );
    }
  }
  if (state.checkRegistration.candidates.length > 0) {
    const statusLabels = {
      pending: '未决',
      registered: '已登记',
      'not-applicable': '不适用',
    } as const;
    lines.push(`检查登记候选（${state.checkRegistration.candidates.length}）：`);
    for (const candidate of state.checkRegistration.candidates) {
      const current = candidate.currentCommand === null ? '未登记' : candidate.currentCommand;
      lines.push(
        `  [${statusLabels[candidate.status]}] ${candidate.id}（检查键 ${candidate.checkKey}）：当前命令「${current}」，候选命令「${candidate.candidateCommand}」，适用验证项 ${candidate.applicableVerificationItems.join('、')}；差异：${current} → ${candidate.candidateCommand}`,
      );
    }
  }
  if (state.checkRegistration.decisions.length > 0) {
    const decisionLabels = {
      register: '登记',
      'not-applicable': '明确不适用',
    } as const;
    lines.push(`配置决定（${state.checkRegistration.decisions.length}）：`);
    for (const decision of state.checkRegistration.decisions) {
      const before = decision.beforeCommand === null ? '未登记' : decision.beforeCommand;
      const after = decision.afterCommand === null ? '未登记' : decision.afterCommand;
      lines.push(
        `  ${decision.id} ${decisionLabels[decision.decision]}：候选 ${decision.candidateId}（检查键 ${decision.checkKey}）；适用验证项 ${decision.applicableVerificationItems.join('、')}；命令 ${before} → ${after}；${
          decision.current ? '当前适用' : '范围已变，不再适用'
        }；时间 ${decision.decidedAt}`,
      );
    }
  }
  if (state.verificationBlocks.length > 0) {
    lines.push('验证阻断：');
    for (const block of state.verificationBlocks) {
      lines.push(`  [${block.code}] ${block.message}`);
    }
  }
  return lines.join('\n');
}

function writeJsonState(io: CliIo, state: VerificationState): void {
  const { version, ...details } = state;
  io.out(`${JSON.stringify({ version, ok: true, ...details }, null, 2)}\n`);
}

function writeIssues(io: CliIo, json: boolean, issues: readonly ValidationIssue[], action: string): number {
  if (json) {
    io.out(`${JSON.stringify({ version: 1, ok: false, issues }, null, 2)}\n`);
  } else {
    io.err(`${action}失败：发现 ${issues.length} 个问题。\n`);
    io.err(formatIssues(issues));
  }
  return 1;
}

function readConfiguredChecksFromProject(cwd: string) {
  try {
    const path = join(cwd, 'acu', 'config.yaml');
    if (!existsSync(path) || !statSync(path).isFile()) {
      return [];
    }
    return readConfiguredChecks(readFileSync(path, 'utf8'));
  } catch {
    return [];
  }
}

export function runVerification(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): number {
  const parsed = parseJsonChangeArgs('verification', argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  if (options.changeId === undefined) {
    return usageError(
      io,
      'verification 需要 --change <change-id>，用于指定要读取的活跃变更。',
      `用法：${VERIFICATION_USAGE}。运行 acu --help 查看用法。`,
    );
  }
  const changeId = options.changeId;
  const changeIdIssue = (code: string, message: string): number => {
    if (options.json) {
      io.out(
        `${JSON.stringify({ version: 1, ok: false, code, message, changeId }, null, 2)}\n`,
      );
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };

  const cwd = runtime.cwd;
  const activeIds = listActiveChangeIds(cwd);
  if (!isValidChangeId(changeId)) {
    return changeIdIssue(
      'change.invalid-id',
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
  }
  if (!activeIds.includes(changeId)) {
    return changeIdIssue(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
    );
  }

  const context = loadVerificationContext(cwd, changeId);
  if (context.issues.length > 0) {
    return writeIssues(io, options.json, context.issues, '验证');
  }

  const evidence = readExecutionRecords(cwd, changeId);
  if (evidence.issues.length > 0) {
    return writeIssues(io, options.json, evidence.issues, '验证');
  }
  const decisions = readCheckDecisions(cwd, changeId);
  if (decisions.issues.length > 0) {
    return writeIssues(io, options.json, decisions.issues, '验证');
  }

  const inputFingerprints: Record<string, string> = {};
  if (context.items.length > 0) {
    const inputs = collectWorkspaceInputs(cwd);
    for (const item of context.items) {
      inputFingerprints[item.id] = computeInputFingerprint(item, inputs);
    }
  }

  const checkRegistration = evaluateCheckRegistration({
    items: context.items,
    configuredChecks: readConfiguredChecksFromProject(cwd),
    packageScripts: readPackageScripts(cwd),
    decisions: decisions.decisions,
  });
  const state = deriveVerificationState({
    changeId,
    tasks: context.tasks.map((task) => ({
      id: task.id,
      done: task.done,
      requirements: task.requirements,
    })),
    items: context.items,
    evidence: evidence.records,
    inputFingerprints,
    checkRegistration,
  });
  if (options.json) {
    writeJsonState(io, state);
  } else {
    io.out(`${renderHumanState(state)}\n`);
  }
  // 退出结果直接告诉调用阶段是否存在验证阻断；状态本身仍然在 stdout 中完整输出。
  return state.verificationBlocks.length > 0 ? 1 : 0;
}
