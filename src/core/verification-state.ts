import {
  INPUT_FINGERPRINT_VERSION,
  type EvidenceAttachment,
  type ExecutionRecord,
} from './evidence.js';
import type { CheckRegistrationState } from './check-registration.js';
import type {
  RequiredEvidence,
  VerificationEnvironment,
  VerificationItem,
} from './verification.js';

/** 只读验证状态的对外版本；后续工单只能以新增字段或升版的方式扩展。 */
export const VERIFICATION_STATE_VERSION = 1 as const;

export type TaskCompletionState = 'not-declared' | 'incomplete' | 'complete';
/** 验证项当前状态：未运行、当前通过、失败或证据过期。 */
export type VerificationItemStatus = 'not-run' | 'passed' | 'failed' | 'stale';
export type VerificationBlockCode =
  | 'verification.missing'
  | 'verification.not-run'
  | 'verification.failed'
  | 'verification.stale'
  | 'verification.registration-gap';

export interface VerificationTaskInput {
  readonly id: string;
  readonly done: boolean;
  readonly requirements: readonly string[];
}

export interface VerificationTaskState {
  readonly id: string;
  /** 任务复选框记录的任务完成事实；不等于当前验证通过。 */
  readonly completed: boolean;
  /** 关联到该任务的验证项编号，按验证项声明顺序排列。 */
  readonly verificationItems: readonly string[];
}

export interface TaskCompletionStateValue {
  readonly state: TaskCompletionState;
  readonly completed: number;
  readonly total: number;
  readonly tasks: readonly VerificationTaskState[];
}

export interface VerificationItemState {
  readonly id: string;
  readonly title: string;
  readonly requiredEvidence: readonly RequiredEvidence[];
  readonly passCriteria: string;
  readonly command: string | null;
  readonly tasks: readonly string[];
  readonly requirements: readonly string[];
  readonly environment: VerificationEnvironment;
  readonly environmentPrerequisites: readonly string[];
  readonly observationMethod: string | null;
  readonly status: VerificationItemStatus;
  /** 当前适用于本验证项的最新执行记录编号；没有时为 null。 */
  readonly currentEvidence: string | null;
  /** 该验证项全部执行记录的编号（含当前与过期），按时间顺序排列。 */
  readonly evidenceHistory: readonly string[];
}

/** 一份执行记录的只读摘要；记录内容来自不可变的执行记录文件。 */
export interface VerificationEvidenceState {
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
  readonly failureReason: string | null;
  /** 输入指纹是否仍与当前工作状态一致；已移除验证项的旧记录恒为 false。 */
  readonly applicable: boolean;
  /** 是否是所属验证项当前的证据。 */
  readonly current: boolean;
}

/** 一个尚未关闭的验证阻断；它不是审核报告里的阻塞项。 */
export interface VerificationBlock {
  readonly code: VerificationBlockCode;
  readonly verificationItem: string | null;
  readonly tasks: readonly string[];
  readonly requirements: readonly string[];
  readonly message: string;
  /** 与未决检查登记缺口对应的候选标识；其它验证阻断没有这个字段。 */
  readonly registrationCandidate?: string;
}

export interface VerificationState {
  readonly version: typeof VERIFICATION_STATE_VERSION;
  readonly changeId: string;
  readonly taskCompletion: TaskCompletionStateValue;
  /** 必需验证项当前是否都有适用的、满足标准的验证证据；不能从复选框推断。 */
  readonly currentlyVerified: boolean;
  readonly verificationItems: readonly VerificationItemState[];
  /** 全部执行记录（含当前证据与历史）；每项带当前是否适用的标记。 */
  readonly evidence: readonly VerificationEvidenceState[];
  readonly verificationBlocks: readonly VerificationBlock[];
  /** 只对已声明工具执行验证发现的脚本候选、未决登记缺口与用户决定。 */
  readonly checkRegistration: CheckRegistrationState;
}

export interface VerificationStateInput {
  readonly changeId: string;
  readonly tasks: readonly VerificationTaskInput[];
  readonly items: readonly VerificationItem[];
  /** 变更目录下已有的执行记录；省略时全部验证项按未运行处理。 */
  readonly evidence?: readonly ExecutionRecord[];
  /** 按验证项编号计算的当前输入指纹；缺失的验证项没有可用证据。 */
  readonly inputFingerprints?: Readonly<Record<string, string>>;
  /** 已由 ACU 计算的检查登记状态；省略时没有候选、缺口或决定。 */
  readonly checkRegistration?: CheckRegistrationState;
}

function uniqueInOrder(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function evidenceNumber(id: string): number {
  const number = Number.parseInt(/^E([1-9]\d*)$/u.exec(id)?.[1] ?? '', 10);
  return Number.isFinite(number) ? number : 0;
}

function sortEvidence(records: readonly ExecutionRecord[]): ExecutionRecord[] {
  return [...records].sort(
    (left, right) =>
      evidenceNumber(left.id) - evidenceNumber(right.id) || left.id.localeCompare(right.id),
  );
}

/**
 * 从任务清单的交付事实与已有执行记录推导当前工单的只读验证状态。
 * 状态只在这里计算一次：执行记录在其输入指纹仍与当前工作状态一致时才算当前证据，
 * 指纹不一致的旧记录成为历史，不改写任务勾选或历史记录本身。
 */
export function deriveVerificationState(input: VerificationStateInput): VerificationState {
  const completed = input.tasks.filter((task) => task.done).length;
  const total = input.tasks.length;
  const taskState: TaskCompletionState =
    total === 0 ? 'not-declared' : completed === total ? 'complete' : 'incomplete';
  const records = sortEvidence(input.evidence ?? []);
  const fingerprints = input.inputFingerprints ?? {};

  const itemRecordsById = new Map<string, ExecutionRecord[]>();
  for (const record of records) {
    if (record.kind !== 'execution-record') {
      continue;
    }
    const existing = itemRecordsById.get(record.verificationItem) ?? [];
    existing.push(record);
    itemRecordsById.set(record.verificationItem, existing);
  }

  const currentEvidenceByItem = new Map<string, ExecutionRecord>();
  const verificationItems: VerificationItemState[] = input.items.map((item) => {
    const itemRecords = itemRecordsById.get(item.id) ?? [];
    const currentFingerprint = fingerprints[item.id];
    const applicable =
      currentFingerprint === undefined
        ? []
        : itemRecords.filter(
            (record) =>
              record.inputFingerprintVersion === INPUT_FINGERPRINT_VERSION &&
              record.inputFingerprint === currentFingerprint,
          );
    const acceptsExecution = item.requiredEvidence.includes('execution-record');
    const current = acceptsExecution
      ? (applicable[applicable.length - 1] ?? null)
      : null;
    if (current !== null) {
      currentEvidenceByItem.set(item.id, current);
    }

    let status: VerificationItemStatus;
    if (itemRecords.length === 0) {
      status = 'not-run';
    } else if (applicable.length === 0) {
      status = 'stale';
    } else if (current === null) {
      // 只接受观察证据的验证项不能被执行记录满足；观察证据入口属于后续工单。
      status = 'not-run';
    } else {
      status = current.outcome === 'passed' ? 'passed' : 'failed';
    }

    return {
      id: item.id,
      title: item.title,
      requiredEvidence: [...item.requiredEvidence],
      passCriteria: item.passCriteria,
      command: item.command,
      tasks: [...item.tasks],
      requirements: [...item.requirements],
      environment: item.environment,
      environmentPrerequisites: [...item.environmentPrerequisites],
      observationMethod: item.observationMethod,
      status,
      currentEvidence: current?.id ?? null,
      evidenceHistory: itemRecords.map((record) => record.id),
    };
  });

  const itemById = new Map(input.items.map((item) => [item.id, item]));
  const evidence: VerificationEvidenceState[] = records.map((record) => {
    const item = itemById.get(record.verificationItem);
    const expectedFingerprint = item === undefined ? undefined : fingerprints[item.id];
    const applicable =
      expectedFingerprint !== undefined &&
      record.inputFingerprintVersion === INPUT_FINGERPRINT_VERSION &&
      record.inputFingerprint === expectedFingerprint;
    return {
      id: record.id,
      kind: record.kind,
      verificationItem: record.verificationItem,
      command: record.command,
      workingDirectory: record.workingDirectory,
      exitCode: record.exitCode,
      signal: record.signal,
      outcome: record.outcome,
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      inputFingerprint: record.inputFingerprint,
      inputFingerprintVersion: record.inputFingerprintVersion,
      attachments: record.attachments.map((attachment) => ({ ...attachment })),
      failureReason: record.failureReason,
      applicable,
      current: currentEvidenceByItem.get(record.verificationItem)?.id === record.id,
    };
  });

  const itemBlocks: VerificationBlock[] =
    verificationItems.length > 0
      ? verificationItems.flatMap((item): VerificationBlock[] => {
          if (item.status === 'passed') {
            return [];
          }
          const base = {
            verificationItem: item.id,
            tasks: [...item.tasks],
            requirements: [...item.requirements],
          };
          if (item.status === 'failed') {
            const record = item.currentEvidence === null
              ? undefined
              : records.find((candidate) => candidate.id === item.currentEvidence);
            const exit = record?.exitCode === null || record?.exitCode === undefined
              ? '无退出码'
              : `退出码 ${record.exitCode}`;
            return [
              {
                ...base,
                code: 'verification.failed',
                message: `验证项 ${item.id} 最近一次执行失败（${exit}），尚未取得通过证据。`,
              },
            ];
          }
          if (item.status === 'stale') {
            return [
              {
                ...base,
                code: 'verification.stale',
                message: `验证项 ${item.id} 的证据已过期：相关输入在取证后发生变化，需要重新运行。`,
              },
            ];
          }
          return [
            {
              ...base,
              code: 'verification.not-run',
              message: `验证项 ${item.id} 未运行，尚未取得验证证据。`,
            },
          ];
        })
      : [
          {
            code: 'verification.missing',
            verificationItem: null,
            tasks: input.tasks.map((task) => task.id),
            requirements: uniqueInOrder(input.tasks.flatMap((task) => task.requirements)),
            message:
              '任务清单没有声明任何验证项；不能从任务复选框推断当前验证通过，也没有可证明当前验证通过的证据。',
          },
        ];
  const checkRegistration = input.checkRegistration ?? {
    candidates: [],
    gaps: [],
    decisions: [],
  };
  const gapBlocks: VerificationBlock[] = checkRegistration.gaps.flatMap((gap) => {
    const applicableItems = verificationItems.filter((item) =>
      gap.applicableVerificationItems.includes(item.id),
    );
    return [
      {
        code: 'verification.registration-gap' as const,
        verificationItem: null,
        registrationCandidate: gap.id,
        tasks: uniqueInOrder(applicableItems.flatMap((item) => item.tasks)),
        requirements: uniqueInOrder(applicableItems.flatMap((item) => item.requirements)),
        message: `检查登记缺口 ${gap.id}（检查键 ${gap.checkKey}）：当前命令 ${
          gap.currentCommand === null ? '未登记' : `「${gap.currentCommand}」`
        } 与候选命令「${gap.candidateCommand}」不一致；适用验证项 ${gap.applicableVerificationItems.join(
          '、',
        )}。需要用户明确决定是否登记；未决时任务不能完成。`,
      },
    ];
  });
  const blocks = [...itemBlocks, ...gapBlocks];

  return {
    version: VERIFICATION_STATE_VERSION,
    changeId: input.changeId,
    taskCompletion: {
      state: taskState,
      completed,
      total,
      tasks: input.tasks.map((task) => ({
        id: task.id,
        completed: task.done,
        verificationItems: input.items
          .filter((item) => item.tasks.includes(task.id))
          .map((item) => item.id),
      })),
    },
    currentlyVerified:
      verificationItems.length > 0 && verificationItems.every((item) => item.status === 'passed'),
    verificationItems,
    evidence,
    verificationBlocks: blocks,
    checkRegistration,
  };
}
