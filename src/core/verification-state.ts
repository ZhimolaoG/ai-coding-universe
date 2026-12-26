import {
  INPUT_FINGERPRINT_VERSION,
  type EvidenceAttachment,
  type ObservationObserver,
  type VerificationRecord,
} from './evidence.js';
import type { CheckRegistrationState } from './check-registration.js';
import { MIGRATION_STATE_VERSION, type MigrationState } from './migration.js';
import {
  environmentVariableNames,
  type RequiredEvidence,
  type VerificationEnvironment,
  type VerificationItem,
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
  | 'verification.registration-gap'
  | 'verification.prerequisites-missing'
  | 'verification.confirmation-required';

/** 一条环境前提在当前环境中的核对结果。 */
export type PrerequisiteStatus = 'satisfied' | 'missing' | 'unknown';

/**
 * 一条环境前提的只读状态。只包含声明的文字与环境变量名，
 * 绝不包含环境变量的值。`missing` 只列出缺失的环境变量名。
 */
export interface EnvironmentPrerequisiteState {
  readonly text: string;
  /** 该前提声明的环境变量名；未声明时为空数组。 */
  readonly envVariables: readonly string[];
  readonly status: PrerequisiteStatus;
  readonly missing: readonly string[];
}

/** 验证项全部环境前提的汇总状态；项目内验证项没有环境前提时为 none。 */
export type PrerequisiteSummaryStatus = 'none' | 'satisfied' | 'missing' | 'unknown';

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
  readonly requiresUserConfirmation: boolean;
  /** 逐条环境前提的满足、缺失或未知状态与缺少的环境变量名。 */
  readonly prerequisites: readonly EnvironmentPrerequisiteState[];
  readonly prerequisiteStatus: PrerequisiteSummaryStatus;
  readonly status: VerificationItemStatus;
  /** 当前适用于本验证项的最新证据记录编号（执行 E# 或观察 O#）；没有时为 null。 */
  readonly currentEvidence: string | null;
  /** 该验证项全部证据记录的编号（含当前与历史），按时间顺序排列。 */
  readonly evidenceHistory: readonly string[];
  /**
   * 是否曾经取得过可接受的通过证据（不看当前输入是否仍适用）。
   * 任务完成校验使用：从未成功过不足以支撑已完成任务；过期仍保留完成历史。
   */
  readonly hasAcceptedSuccess: boolean;
}

/** 一份执行记录的只读摘要；记录内容来自不可变的执行记录文件。 */
export interface ExecutionEvidenceState {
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
  /** 输入指纹是否仍与当前工作状态一致，且外部环境前提未缺失。 */
  readonly applicable: boolean;
  /** 是否是所属验证项当前的证据。 */
  readonly current: boolean;
}

/** 一份观察证据的只读摘要；观察者、操作、结果与用户确认状态均可核对。 */
export interface ObservationEvidenceState {
  readonly id: string;
  readonly kind: 'observation-evidence';
  readonly verificationItem: string;
  readonly observer: ObservationObserver;
  readonly operation: string;
  readonly outcome: 'passed' | 'failed';
  readonly observedAt: string;
  readonly recordedAt: string;
  readonly userConfirmed: boolean;
  readonly confirmedAt: string | null;
  readonly inputFingerprint: string;
  readonly inputFingerprintVersion: number;
  readonly attachments: readonly EvidenceAttachment[];
  readonly applicable: boolean;
  readonly current: boolean;
}

export type VerificationEvidenceState = ExecutionEvidenceState | ObservationEvidenceState;

/** 只读状态里的审核历史引用：轮次与保留当时完整原文的文件。 */
export interface ReviewHistoryReferenceState {
  readonly round: number;
  readonly file: string;
}

/**
 * 当前审核结论、轮次与历史引用的统一摘要。由 ACU 与验证状态一起计算一次，
 * 工作台直接消费这里的事实，不再自行解析 review.md。
 */
export interface ReviewSummaryState {
  readonly exists: boolean;
  readonly valid: boolean;
  readonly verdict: '通过' | '阻塞' | null;
  readonly round: number | null;
  readonly legacyFormat: boolean;
  readonly history: readonly ReviewHistoryReferenceState[];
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
  /** 旧活跃变更进入新验证模型前缺少的产物；新格式变更不需要迁移。 */
  readonly migration: MigrationState;
  readonly taskCompletion: TaskCompletionStateValue;
  /** 必需验证项当前是否都有适用的、满足标准的验证证据；不能从复选框推断。 */
  readonly currentlyVerified: boolean;
  readonly verificationItems: readonly VerificationItemState[];
  /** 全部证据记录（含当前证据与历史）；每项带当前是否适用的标记。 */
  readonly evidence: readonly VerificationEvidenceState[];
  readonly verificationBlocks: readonly VerificationBlock[];
  /** 只对已声明工具执行验证发现的脚本候选、未决登记缺口与用户决定。 */
  readonly checkRegistration: CheckRegistrationState;
  /** 当前审核的结论、轮次、历史轮次引用与整体合法性。 */
  readonly review: ReviewSummaryState;
}

export interface VerificationStateInput {
  readonly changeId: string;
  readonly tasks: readonly VerificationTaskInput[];
  readonly items: readonly VerificationItem[];
  /** 变更目录下已有的执行记录与观察记录；省略时全部验证项按未运行处理。 */
  readonly evidence?: readonly VerificationRecord[];
  /** 按验证项编号计算的当前输入指纹；缺失的验证项没有可用证据。 */
  readonly inputFingerprints?: Readonly<Record<string, string>>;
  /** 当前进程环境，只用于判断声明的环境变量是否存在；省略时使用 process.env。 */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** 已由 ACU 计算的检查登记状态；省略时没有候选、缺口或决定。 */
  readonly checkRegistration?: CheckRegistrationState;
  /** 由命令层读取旧格式痕迹后计算的迁移状态；省略表示没有迁移需求。 */
  readonly migration?: MigrationState;
  /** 由命令层读取 review.md 与历史轮次后计算的审核摘要。 */
  readonly review?: ReviewSummaryState;
}

function uniqueInOrder(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function recordNumber(id: string): number {
  const number = Number.parseInt(/^[EO]([1-9]\d*)$/u.exec(id)?.[1] ?? '', 10);
  return Number.isFinite(number) ? number : 0;
}

function recordTime(record: VerificationRecord): string {
  return record.kind === 'execution-record' ? record.endedAt : record.recordedAt;
}

function recordKindRank(record: VerificationRecord): number {
  return record.kind === 'execution-record' ? 0 : 1;
}

/** 按记录时间排序；时间相同则执行记录先于观察记录，再按编号排序。 */
function sortEvidence(records: readonly VerificationRecord[]): VerificationRecord[] {
  return [...records].sort((left, right) => {
    const leftTime = Date.parse(recordTime(left));
    const rightTime = Date.parse(recordTime(right));
    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime) && leftTime !== rightTime) {
      return leftTime - rightTime;
    }
    return (
      recordKindRank(left) - recordKindRank(right) ||
      recordNumber(left.id) - recordNumber(right.id) ||
      left.id.localeCompare(right.id)
    );
  });
}

function evidenceMethod(record: VerificationRecord): RequiredEvidence {
  return record.kind === 'execution-record' ? 'execution-record' : 'observation-evidence';
}

/**
 * 用户确认要求独立于证据方式：声明 `需要用户确认：是` 的验证项，
 * 工具执行记录或未经用户确认的观察记录都不能作为可接受证据。
 * 只有带用户明确确认的观察证据成立（通过或失败都按它判定）。
 */
export function evidenceSatisfiesItem(
  item: Pick<VerificationItem, 'requiredEvidence' | 'requiresUserConfirmation'>,
  record: VerificationRecord,
): boolean {
  if (!item.requiredEvidence.includes(evidenceMethod(record))) {
    return false;
  }
  if (!item.requiresUserConfirmation) {
    return true;
  }
  return record.kind === 'observation-evidence' && record.userConfirmed;
}

/** 是否取得过（不要求当前仍适用）可接受的通过证据；供任务完成校验使用。 */
export function evidenceSatisfiesItemSuccess(
  item: Pick<VerificationItem, 'requiredEvidence' | 'requiresUserConfirmation'>,
  record: VerificationRecord,
): boolean {
  return record.outcome === 'passed' && evidenceSatisfiesItem(item, record);
}

/**
 * 核对一个验证项逐条的环境前提。只读取环境变量的存在性，不读取或输出其值；
 * 未声明环境变量的文字前提在真实验收发生前是「未知」，由实际观察或真实执行见证它成立。
 */
export function evaluateEnvironmentPrerequisites(
  item: VerificationItem,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  witnessed: boolean = false,
): EnvironmentPrerequisiteState[] {
  return item.environmentPrerequisites.map((text) => {
    const envVariables = environmentVariableNames(text);
    if (envVariables.length === 0) {
      return {
        text,
        envVariables,
        status: witnessed ? 'satisfied' : 'unknown',
        missing: [],
      };
    }
    const missing = envVariables.filter((name) => (environment[name] ?? '').length === 0);
    return {
      text,
      envVariables,
      status: missing.length > 0 ? 'missing' : 'satisfied',
      missing,
    };
  });
}

function summarizePrerequisites(
  prerequisites: readonly EnvironmentPrerequisiteState[],
): PrerequisiteSummaryStatus {
  if (prerequisites.length === 0) {
    return 'none';
  }
  if (prerequisites.some((entry) => entry.status === 'missing')) {
    return 'missing';
  }
  if (prerequisites.some((entry) => entry.status === 'unknown')) {
    return 'unknown';
  }
  return 'satisfied';
}

interface EvaluatedItem {
  readonly state: VerificationItemState;
  readonly envMissing: boolean;
  readonly pendingConfirmation: boolean;
  readonly unknownPrerequisiteTexts: readonly string[];
  readonly missingVariableNames: readonly string[];
  readonly latestEvidenceId: string | null;
}

/**
 * 从任务清单的交付事实与已有验证证据推导当前工单的只读验证状态。
 * 状态只在这里计算一次：证据在其输入指纹仍与当前工作状态一致、且外部环境
 * 前提未缺失时才算当前证据；指纹不一致的旧记录成为历史，不改写任务勾选或历史记录本身。
 */
export function deriveVerificationState(input: VerificationStateInput): VerificationState {
  const completed = input.tasks.filter((task) => task.done).length;
  const total = input.tasks.length;
  const taskState: TaskCompletionState =
    total === 0 ? 'not-declared' : completed === total ? 'complete' : 'incomplete';
  const records = sortEvidence(input.evidence ?? []);
  const fingerprints = input.inputFingerprints ?? {};
  const environment = input.environment ?? process.env;

  const itemRecordsById = new Map<string, VerificationRecord[]>();
  for (const record of records) {
    const existing = itemRecordsById.get(record.verificationItem) ?? [];
    existing.push(record);
    itemRecordsById.set(record.verificationItem, existing);
  }

  const currentEvidenceByItem = new Map<string, string>();
  const evaluatedItems: EvaluatedItem[] = input.items.map((item) => {
    const itemRecords = itemRecordsById.get(item.id) ?? [];
    const currentFingerprint = fingerprints[item.id];
    const fingerprintApplicable =
      currentFingerprint === undefined
        ? []
        : itemRecords.filter(
            (record) =>
              record.inputFingerprintVersion === INPUT_FINGERPRINT_VERSION &&
              record.inputFingerprint === currentFingerprint,
          );
    const methodApplicable = fingerprintApplicable.filter((record) =>
      item.requiredEvidence.includes(evidenceMethod(record)),
    );
    const accepted = methodApplicable.filter((record) => evidenceSatisfiesItem(item, record));
    const latest = accepted[accepted.length - 1] ?? null;
    const latestMethod = methodApplicable[methodApplicable.length - 1] ?? null;
    const pendingConfirmation =
      item.requiresUserConfirmation && latest === null && latestMethod !== null;

    const prerequisites = evaluateEnvironmentPrerequisites(item, environment, latest !== null);
    const missingVariableNames = prerequisites.flatMap((entry) => entry.missing);
    const envMissing = missingVariableNames.length > 0;

    let status: VerificationItemStatus;
    if (itemRecords.length === 0) {
      status = 'not-run';
    } else if (fingerprintApplicable.length === 0) {
      status = 'stale';
    } else if (envMissing || latest === null || pendingConfirmation) {
      status = 'not-run';
    } else {
      status = latest.outcome === 'passed' ? 'passed' : 'failed';
    }

    const current =
      status === 'passed' || status === 'failed' ? latest : null;
    if (current !== null) {
      currentEvidenceByItem.set(item.id, current.id);
    }

    return {
      envMissing,
      pendingConfirmation,
      unknownPrerequisiteTexts: prerequisites
        .filter((entry) => entry.status === 'unknown')
        .map((entry) => entry.text),
      missingVariableNames,
      latestEvidenceId: (latest ?? latestMethod)?.id ?? null,
      state: {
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
        requiresUserConfirmation: item.requiresUserConfirmation,
        prerequisites,
        prerequisiteStatus: summarizePrerequisites(prerequisites),
        status,
        currentEvidence: current?.id ?? null,
        evidenceHistory: itemRecords.map((record) => record.id),
        hasAcceptedSuccess: itemRecords.some((record) =>
          evidenceSatisfiesItemSuccess(item, record),
        ),
      },
    };
  });
  const verificationItems = evaluatedItems.map((entry) => entry.state);

  const itemById = new Map(input.items.map((item) => [item.id, item]));
  const envMissingByItem = new Map(evaluatedItems.map((entry) => [entry.state.id, entry.envMissing]));
  const evidence: VerificationEvidenceState[] = records.map((record) => {
    const item = itemById.get(record.verificationItem);
    const expectedFingerprint = item === undefined ? undefined : fingerprints[item.id];
    const applicable =
      expectedFingerprint !== undefined &&
      record.inputFingerprintVersion === INPUT_FINGERPRINT_VERSION &&
      record.inputFingerprint === expectedFingerprint &&
      envMissingByItem.get(record.verificationItem) !== true;
    if (record.kind === 'execution-record') {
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
        current: currentEvidenceByItem.get(record.verificationItem) === record.id,
      };
    }
    return {
      id: record.id,
      kind: record.kind,
      verificationItem: record.verificationItem,
      observer: record.observer,
      operation: record.operation,
      outcome: record.outcome,
      observedAt: record.observedAt,
      recordedAt: record.recordedAt,
      userConfirmed: record.userConfirmed,
      confirmedAt: record.confirmedAt,
      inputFingerprint: record.inputFingerprint,
      inputFingerprintVersion: record.inputFingerprintVersion,
      attachments: record.attachments.map((attachment) => ({ ...attachment })),
      applicable,
      current: currentEvidenceByItem.get(record.verificationItem) === record.id,
    };
  });

  const itemBlocks: VerificationBlock[] = evaluatedItems.flatMap((entry): VerificationBlock[] => {
    const { state: item } = entry;
    if (item.status === 'passed') {
      return [];
    }
    const base = {
      verificationItem: item.id,
      tasks: [...item.tasks],
      requirements: [...item.requirements],
    };
    if (item.status === 'failed') {
      const record = records.find((candidate) => candidate.id === item.currentEvidence);
      let detail = '';
      if (record?.kind === 'execution-record') {
        const exit =
          record.exitCode === null ? '无退出码' : `退出码 ${record.exitCode}`;
        detail = `（${exit}）`;
      } else if (record?.kind === 'observation-evidence') {
        detail = `（${record.observer === 'agent' ? '代理' : '用户'}观察）`;
      }
      return [
        {
          ...base,
          code: 'verification.failed',
          message: `验证项 ${item.id} 最近一次验证失败${detail}，尚未取得通过证据。`,
        },
      ];
    }
    if (item.status === 'stale') {
      return [
        {
          ...base,
          code: 'verification.stale',
          message: `验证项 ${item.id} 的证据已过期：相关输入在取证后发生变化，需要重新运行或重新观察。`,
        },
      ];
    }
    if (entry.envMissing) {
      return [
        {
          ...base,
          code: 'verification.prerequisites-missing',
          message: `验证项 ${item.id} 的外部前提缺失：环境变量 ${entry.missingVariableNames.join('、')} 未设置；未实际验收，保持未运行。`,
        },
      ];
    }
    if (entry.pendingConfirmation) {
      return [
        {
          ...base,
          code: 'verification.confirmation-required',
          message: `验证项 ${item.id} 已记录${entry.latestEvidenceId === null ? '' : `观察 ${entry.latestEvidenceId}`}，但该验收需要用户明确确认；未经用户确认不能算当前通过，保持未运行。`,
        },
      ];
    }
    const prerequisiteNote =
      entry.unknownPrerequisiteTexts.length === 0
        ? ''
        : `外部前提尚未确认：${entry.unknownPrerequisiteTexts.join('；')}。`;
    return [
      {
        ...base,
        code: 'verification.not-run',
        message: `验证项 ${item.id} 未运行，尚未取得验证证据。${prerequisiteNote}`,
      },
    ];
  });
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
  const missingVerificationBlocks: VerificationBlock[] =
    input.items.length === 0
      ? [
          {
            code: 'verification.missing',
            verificationItem: null,
            tasks: input.tasks.map((task) => task.id),
            requirements: uniqueInOrder(input.tasks.flatMap((task) => task.requirements)),
            message:
              '变更没有声明任何验证项（任务清单的「## 验证项」区或没有任务清单时的 verification.md）；不能从任务复选框推断当前验证通过，也没有可证明当前验证通过的证据。',
          },
        ]
      : [];
  const blocks = [...missingVerificationBlocks, ...itemBlocks, ...gapBlocks];

  return {
    version: VERIFICATION_STATE_VERSION,
    changeId: input.changeId,
    migration: input.migration ?? {
      version: MIGRATION_STATE_VERSION,
      required: false,
      gaps: [],
    },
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
    review: input.review ?? {
      exists: false,
      valid: false,
      verdict: null,
      round: null,
      legacyFormat: false,
      history: [],
    },
  };
}
