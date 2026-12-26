import { readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { readConfiguredChecks, type ConfiguredCheck } from '../core/config.js';
import { inspectDiagnosisText, type DiagnosisStatus } from '../core/diagnosis.js';
import {
  assessMigration,
  hasVerificationItemsSection,
  type MigrationState,
} from '../core/migration.js';
import { isValidChangeId, parseProposalText } from '../core/proposal.js';
import { inspectReviewText, type ReviewVerdict } from '../core/review.js';
import {
  inferChangeStatus,
  type StatusSkill,
  type StatusStage,
  type StatusTaskProgress,
} from '../core/status.js';
import { parseTasks } from '../core/tasks.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { parseJsonChangeArgs } from './options.js';
import { readReviewHistory } from './review-history.js';
import { loadVerificationState } from './verification-context.js';

/** 一个活跃变更在 `acu status` 中的稳定字段（`--json` 直接输出这些字段）。 */
export interface ChangeStatus {
  readonly id: string;
  readonly title: string;
  /** 提案声明的规模；未声明或不是小/中/大时为 null。 */
  readonly size: string | null;
  readonly stage: StatusStage;
  /** 无 tasks.md 时为 null；否则为已完成数与任务总数。 */
  readonly tasks: StatusTaskProgress | null;
  readonly next: StatusSkill;
  readonly reason: string;
  /** 旧活跃变更的迁移需求；新格式变更或尚未出现旧格式产物时为 null。 */
  readonly migration: MigrationState | null;
}

/** 读取普通文本文件；不存在、不是普通文件或读取失败时返回 null。 */
function readRegularText(path: string): string | null {
  try {
    if (!statSync(path).isFile()) {
      return null;
    }
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** 列出 acu/changes/ 下的直接子目录名（活跃变更 ID），按名称排序。 */
function listChangeIds(directory: string): string[] {
  let names: string[];
  try {
    names = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** 提案标题去掉模板前缀「变更提案：」或「变更：」，其余原样保留。 */
function displayTitle(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  const withoutPrefix = trimmed
    .replace(/^变更提案\s*[：:]\s*/u, '')
    .replace(/^变更\s*[：:]\s*/u, '')
    .trim();
  return withoutPrefix.length > 0 ? withoutPrefix : trimmed;
}

/** 读取提案声明的规模；去掉末尾括号注记后只接受小、中、大。 */
function documentedSize(raw: string | undefined): string | null {
  if (raw === undefined) {
    return null;
  }
  const value = raw
    .trim()
    .replace(/\s*[（(][^（）()]*[）)]\s*$/u, '')
    .trim();
  return value === '小' || value === '中' || value === '大' ? value : null;
}

interface ProposalInfo {
  readonly hasProposal: boolean;
  readonly title: string | null;
  readonly size: string | null;
  readonly flow: string;
}

function readProposal(changeDirectory: string): ProposalInfo {
  const text = readRegularText(join(changeDirectory, 'proposal.md'));
  if (text === null) {
    return { hasProposal: false, title: null, size: null, flow: '' };
  }
  const parsed = parseProposalText(text);
  return {
    hasProposal: true,
    title: displayTitle(parsed.title),
    size: documentedSize(parsed.fields['规模']),
    flow: (parsed.fields['适用流程'] ?? '').trim(),
  };
}

/** acu/changes/<id>/specs/<capability>/spec.md 中存在可读增量文件即视为有规范增量。 */
function hasSpecDelta(changeDirectory: string): boolean {
  const specsDirectory = join(changeDirectory, 'specs');
  let entries: Dirent[];
  try {
    entries = readdirSync(specsDirectory, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    if (readRegularText(join(specsDirectory, entry.name, 'spec.md')) !== null) {
      return true;
    }
  }
  return false;
}

function readTaskProgress(changeDirectory: string): StatusTaskProgress | null {
  const text = readRegularText(join(changeDirectory, 'tasks.md'));
  if (text === null) {
    return null;
  }
  const tasks = parseTasks(text);
  return {
    done: tasks.filter((task) => task.done).length,
    total: tasks.length,
  };
}

interface ReviewInfo {
  readonly exists: boolean;
  readonly verdict: ReviewVerdict | null;
  readonly valid: boolean;
  readonly legacyFormat: boolean;
}

interface DiagnosisInfo {
  readonly exists: boolean;
  readonly status: DiagnosisStatus | null;
  readonly valid: boolean;
}

function readReview(
  cwd: string,
  changeDirectory: string,
  changeId: string,
  checks: readonly ConfiguredCheck[],
): ReviewInfo {
  const text = readRegularText(join(changeDirectory, 'review.md'));
  if (text === null) {
    return { exists: false, verdict: null, valid: false, legacyFormat: false };
  }
  try {
    const history = readReviewHistory(cwd, changeId);
    const inspection = inspectReviewText(text, {
      file: `acu/changes/${changeId}/review.md`,
      changeId,
      checks,
      history: history.entries,
    });
    return {
      exists: true,
      verdict: inspection.report.verdict,
      valid: history.issues.length === 0 && inspection.issues.length === 0,
      legacyFormat: !inspection.report.historyFormat,
    };
  } catch {
    return { exists: true, verdict: null, valid: false, legacyFormat: false };
  }
}

function readDiagnosis(changeDirectory: string, changeId: string): DiagnosisInfo {
  const text = readRegularText(join(changeDirectory, 'diagnosis.md'));
  if (text === null) {
    return { exists: false, status: null, valid: false };
  }
  try {
    const inspection = inspectDiagnosisText(text, {
      file: `acu/changes/${changeId}/diagnosis.md`,
      changeId,
    });
    return {
      exists: true,
      status: inspection.report.status,
      valid: inspection.issues.length === 0,
    };
  } catch {
    return { exists: true, status: null, valid: false };
  }
}

function readConfigured(cwd: string): boolean {
  return readRegularText(join(cwd, 'acu', 'config.yaml')) !== null;
}

function readConfigChecks(cwd: string): readonly ConfiguredCheck[] {
  const text = readRegularText(join(cwd, 'acu', 'config.yaml'));
  return text === null ? [] : readConfiguredChecks(text);
}

function inspectChange(
  cwd: string,
  changeId: string,
  configured: boolean,
  checks: readonly ConfiguredCheck[],
): ChangeStatus {
  const changeDirectory = join(cwd, 'acu', 'changes', changeId);
  const proposal = readProposal(changeDirectory);
  const loadedVerification = loadVerificationState(cwd, changeId);
  const verificationState = loadedVerification.state;
  const structuralReview = readReview(cwd, changeDirectory, changeId, checks);
  const review: ReviewInfo =
    verificationState === null
      ? structuralReview
      : {
          exists: verificationState.review.exists,
          verdict: verificationState.review.verdict,
          valid: verificationState.review.valid,
          legacyFormat: verificationState.review.legacyFormat,
        };
  const diagnosis = readDiagnosis(changeDirectory, changeId);
  const tasksText = readRegularText(join(changeDirectory, 'tasks.md'));
  const tasks = tasksText === null ? null : readTaskProgress(changeDirectory);
  const legacyTasks = tasksText !== null && !hasVerificationItemsSection(tasksText);
  let migration: MigrationState | null =
    verificationState?.migration.required === true ? verificationState.migration : null;
  if (migration === null && (legacyTasks || review.legacyFormat)) {
    const assessed = assessMigration({ tasksText, legacyReview: review.legacyFormat });
    migration = assessed.required ? assessed : null;
  }
  const verification =
    verificationState === null
      ? {
          currentlyVerified: false,
          blocks: [
            {
              code: 'verification.invalid-state',
              message:
                loadedVerification.issues.map((issue) => issue.code).join('、') ||
                '无法计算当前验证状态',
            },
          ],
        }
      : {
          currentlyVerified: verificationState.currentlyVerified,
          blocks: verificationState.verificationBlocks.map((block) => ({
            code: block.code,
            message: block.message,
          })),
        };
  const inference = inferChangeStatus({
    configured,
    hasProposal: proposal.hasProposal,
    flow: proposal.flow,
    hasSpecDelta: hasSpecDelta(changeDirectory),
    tasks,
    reviewExists: review.exists,
    reviewVerdict: review.verdict,
    reviewValid: review.valid,
    diagnosis,
    ...(migration === null ? {} : { migration }),
    verification,
  });
  return {
    id: changeId,
    title: proposal.title ?? changeId,
    size: proposal.size,
    stage: inference.stage,
    tasks,
    next: inference.next,
    reason: inference.reason,
    migration,
  };
}

function renderChange(change: ChangeStatus): string {
  const lines = [
    `变更：${change.id}`,
    `  标题：${change.title}`,
    `  规模：${change.size ?? '未知'}`,
    `  任务：${change.tasks === null ? '无任务清单' : `${change.tasks.done}/${change.tasks.total}`}`,
    `  阶段：${change.stage}`,
    `  下一步：${change.next}`,
    `  理由：${change.reason}`,
  ];
  return lines.join('\n');
}

export function runStatus(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseJsonChangeArgs('status', argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const cwd = runtime.cwd;
  const configured = readConfigured(cwd);
  const checks = readConfigChecks(cwd);
  const activeIds = listChangeIds(join(cwd, 'acu', 'changes'));

  const reject = (code: string, message: string): number => {
    if (options.json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, code, message }, null, 2)}\n`);
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };

  let targetIds = activeIds;
  if (options.changeId !== undefined) {
    if (!isValidChangeId(options.changeId)) {
      return reject(
        'change.invalid-id',
        `无效的变更 ID「${options.changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      );
    }
    if (!activeIds.includes(options.changeId)) {
      return reject(
        'change.not-found',
        `未找到活跃变更「${options.changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
      );
    }
    targetIds = [options.changeId];
  }

  const changes = targetIds.map((id) => inspectChange(cwd, id, configured, checks));

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: true, configured, changes }, null, 2)}\n`);
    return 0;
  }

  if (changes.length === 0) {
    if (!configured) {
      io.out(
        '尚未配置 ACU：未找到可读取的 acu/config.yaml。\n建议先运行 npx ai-coding-universe init 安装技能，再在 Agent 中运行 /acu-init 初始化项目配置与原则。\n',
      );
    } else {
      io.out(
        '未发现活跃变更。\n下一步建议：有新需求时运行 /acu-discuss 讨论并创建变更提案；有异常日志或现象描述时运行 /acu-bugfix 定位并修复缺陷。\n',
      );
    }
    return 0;
  }

  const sections: string[] = [`ACU 状态：共 ${changes.length} 个活跃变更。`];
  if (!configured) {
    sections.push('尚未找到 acu/config.yaml；建议先运行 /acu-init 初始化项目配置与原则。');
  }
  for (const change of changes) {
    sections.push('', renderChange(change));
  }
  io.out(`${sections.join('\n')}\n`);
  return 0;
}
