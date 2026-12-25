import type {
  RequiredEvidence,
  VerificationEnvironment,
  VerificationItem,
} from './verification.js';

/** 只读验证状态的对外版本；后续工单只能以新增字段或升版的方式扩展。 */
export const VERIFICATION_STATE_VERSION = 1 as const;

export type TaskCompletionState = 'not-declared' | 'incomplete' | 'complete';
export type VerificationItemStatus = 'not-run';
export type VerificationBlockCode = 'verification.missing' | 'verification.not-run';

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
  readonly tasks: readonly string[];
  readonly requirements: readonly string[];
  readonly environment: VerificationEnvironment;
  readonly environmentPrerequisites: readonly string[];
  readonly observationMethod: string | null;
  readonly status: VerificationItemStatus;
}

/** 一个尚未关闭的验证阻断；它不是审核报告里的阻塞项。 */
export interface VerificationBlock {
  readonly code: VerificationBlockCode;
  readonly verificationItem: string | null;
  readonly tasks: readonly string[];
  readonly requirements: readonly string[];
  readonly message: string;
}

export interface VerificationState {
  readonly version: typeof VERIFICATION_STATE_VERSION;
  readonly changeId: string;
  readonly taskCompletion: TaskCompletionStateValue;
  /** 必需验证项当前是否都有适用的、满足标准的验证证据；不能从复选框推断。 */
  readonly currentlyVerified: boolean;
  readonly verificationItems: readonly VerificationItemState[];
  readonly verificationBlocks: readonly VerificationBlock[];
}

export interface VerificationStateInput {
  readonly changeId: string;
  readonly tasks: readonly VerificationTaskInput[];
  readonly items: readonly VerificationItem[];
}

function uniqueInOrder(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * 从任务清单的交付事实推导当前工单的只读验证状态。
 * 当前只有“未运行”的验证项初始状态，因而当前验证通过恒为否；
 * 后续工单会在这里接入真实验证证据，而不是让调用方重算。
 */
export function deriveVerificationState(input: VerificationStateInput): VerificationState {
  const completed = input.tasks.filter((task) => task.done).length;
  const total = input.tasks.length;
  const taskState: TaskCompletionState =
    total === 0 ? 'not-declared' : completed === total ? 'complete' : 'incomplete';
  const verificationItems: VerificationItemState[] = input.items.map((item) => ({
    id: item.id,
    title: item.title,
    requiredEvidence: [...item.requiredEvidence],
    passCriteria: item.passCriteria,
    tasks: [...item.tasks],
    requirements: [...item.requirements],
    environment: item.environment,
    environmentPrerequisites: [...item.environmentPrerequisites],
    observationMethod: item.observationMethod,
    status: 'not-run',
  }));

  const blocks: VerificationBlock[] =
    verificationItems.length > 0
      ? verificationItems.map((item) => ({
          code: 'verification.not-run',
          verificationItem: item.id,
          tasks: [...item.tasks],
          requirements: [...item.requirements],
          message: `验证项 ${item.id} 未运行，尚未取得验证证据。`,
        }))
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
    currentlyVerified: false,
    verificationItems,
    verificationBlocks: blocks,
  };
}
