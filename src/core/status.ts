import type { ReviewVerdict } from './review.js';
import type { DiagnosisStatus } from './diagnosis.js';
import type { MigrationState } from './migration.js';
import { isBugfixFlow } from './proposal.js';

/** `acu status` 能给出的下一阶段建议技能。 */
export type StatusSkill =
  | '/acu-init'
  | '/acu-discuss'
  | '/acu-spec'
  | '/acu-tasks'
  | '/acu-implement'
  | '/acu-bugfix'
  | '/acu-review'
  | '/acu-commit';

/** 状态推断使用的稳定阶段标签。 */
export const STATUS_STAGES = [
  '初始化',
  '待讨论',
  '缺陷修复',
  '规范设计',
  '任务清单',
  '需要迁移',
  '实现',
  '审核',
  '提交',
] as const;
export type StatusStage = (typeof STATUS_STAGES)[number];

export interface StatusTaskProgress {
  readonly done: number;
  readonly total: number;
}

export interface StatusDiagnosisProgress {
  readonly exists: boolean;
  readonly status: DiagnosisStatus | null;
  readonly valid: boolean;
}

/** 由统一验证状态给出的当前验证事实；status 只用它，不重新解析证据。 */
export interface StatusVerificationSummary {
  readonly currentlyVerified: boolean;
  readonly blocks: readonly { readonly code: string; readonly message: string }[];
}

/** 推断一个活跃变更所处阶段所需的全部事实；这些事实由命令层从磁盘读取。 */
export interface StatusInferenceInput {
  readonly configured: boolean;
  readonly hasProposal: boolean;
  readonly flow: string;
  readonly hasSpecDelta: boolean;
  readonly tasks: StatusTaskProgress | null;
  readonly reviewExists: boolean;
  readonly reviewVerdict: ReviewVerdict | null;
  /** review.md 的结构与语义校验是否全部通过；结构无效的“通过”不算通过。 */
  readonly reviewValid: boolean;
  /** 缺陷修复流程的 diagnosis.md 事实；其它流程忽略。 */
  readonly diagnosis?: StatusDiagnosisProgress;
  /** 旧活跃变更缺少新验证模型产物时的迁移需求；省略表示没有旧格式痕迹。 */
  readonly migration?: MigrationState;
  /** 由 ACU 统一计算的当前验证状态摘要；有阻断时不得建议提交。 */
  readonly verification?: StatusVerificationSummary;
}

export interface StatusInference {
  readonly stage: StatusStage;
  readonly next: StatusSkill;
  readonly reason: string;
}

/**
 * 按设计 5.1 的优先级，从磁盘事实推断一个活跃变更的阶段与下一步建议。
 * 纯函数：不读写文件、不抛异常；同一输入总是得到同一结果。
 */
export function inferChangeStatus(input: StatusInferenceInput): StatusInference {
  if (!input.configured) {
    return {
      stage: '初始化',
      next: '/acu-init',
      reason: '尚未找到可读取的 acu/config.yaml；请先在 Agent 中运行 /acu-init 初始化项目配置与原则。',
    };
  }
  if (!input.hasProposal) {
    return {
      stage: '待讨论',
      next: '/acu-discuss',
      reason: '活跃变更还缺少可读取的 proposal.md；请运行 /acu-discuss 讨论需求并生成提案。',
    };
  }

  const flow = input.flow.trim();
  if (flow.length === 0) {
    return {
      stage: '待讨论',
      next: '/acu-discuss',
      reason: '提案缺少「适用流程」字段；请回到 /acu-discuss 补全规模与适用流程。',
    };
  }
  const includesSpec = flow.includes('规范设计');
  const includesTasks = flow.includes('任务清单');
  /** 小改动流程：不包含规范设计，也不包含任务清单。 */
  const smallFlow = !includesSpec && !includesTasks;
  const bugfixFlow = isBugfixFlow(flow);

  if (input.migration?.required) {
    const gaps = input.migration.gaps;
    const next: StatusSkill = gaps.some((gap) => gap.artifact === 'verification-items')
      ? '/acu-tasks'
      : gaps.some((gap) => gap.artifact === 'current-evidence')
        ? '/acu-implement'
        : '/acu-review';
    return {
      stage: '需要迁移',
      next,
      reason: `需要迁移：此活跃变更缺少新验证模型所需产物。${gaps
        .map((gap) => gap.message)
        .join(' ')} 旧任务勾选、旧文字通过、旧自动检查与旧报告不会升级成当前证据；请由用户确认后返回受影响的阶段补录、重验并重新审核。`,
    };
  }

  if (bugfixFlow) {
    const diagnosis = input.diagnosis;
    if (diagnosis === undefined || !diagnosis.exists) {
      return {
        stage: '缺陷修复',
        next: '/acu-bugfix',
        reason: '这是缺陷修复流程，但缺少 diagnosis.md；请运行 /acu-bugfix 建立反馈回路并记录定位与修复证据。',
      };
    }
    if (!diagnosis.valid) {
      return {
        stage: '缺陷修复',
        next: '/acu-bugfix',
        reason: 'diagnosis.md 的结构或证据不合法；请运行 /acu-bugfix 修正诊断记录。',
      };
    }
    if (diagnosis.status !== '已修复') {
      const detail =
        diagnosis.status === '已定位'
          ? '根因已定位，但尚未完成修复与回归验证'
          : diagnosis.status === '受阻'
            ? '诊断受阻，需要补充可复现环境、现场产物或插桩许可'
            : '根因尚未定位或修复尚未完成';
      return {
        stage: '缺陷修复',
        next: '/acu-bugfix',
        reason: `这是缺陷修复流程：${detail}；请继续运行 /acu-bugfix，完成后再由用户运行 /acu-review 审核。`,
      };
    }
  }

  if (!bugfixFlow && includesSpec && !input.hasSpecDelta) {
    return {
      stage: '规范设计',
      next: '/acu-spec',
      reason: '适用流程包含规范设计，但还没有规范增量；请运行 /acu-spec 编写规范增量与设计文档。',
    };
  }

  const tasks = input.tasks;
  if (!bugfixFlow && includesTasks && (tasks === null || tasks.total === 0)) {
    return {
      stage: '任务清单',
      next: '/acu-tasks',
      reason:
        tasks === null
          ? '适用流程包含任务清单，但还没有 tasks.md；请运行 /acu-tasks 拆分任务。'
          : 'tasks.md 中还没有可执行任务；请运行 /acu-tasks 拆分任务。',
    };
  }

  if (!bugfixFlow && tasks !== null && tasks.done < tasks.total) {
    const remaining = tasks.total - tasks.done;
    return {
      stage: '实现',
      next: '/acu-implement',
      reason: `还有 ${remaining} 项任务未完成（${tasks.done}/${tasks.total}）；请继续运行 /acu-implement，全部完成后由用户运行 /acu-review 审核。`,
    };
  }

  // 小改动流程没有规范设计与任务清单可作完成标记；还没有 review.md 时仍视为在实现阶段，
  // 由用户在实现完成后自行运行 /acu-review。
  if (!bugfixFlow && smallFlow && !input.reviewExists && (tasks === null || tasks.total === 0)) {
    return {
      stage: '实现',
      next: '/acu-implement',
      reason: '这是小改动流程：请按提案范围运行 /acu-implement；实现完成后由用户运行 /acu-review 审核。',
    };
  }

  if (input.reviewVerdict === '通过' && input.reviewValid) {
    const verification = input.verification;
    if (
      verification !== undefined &&
      (verification.blocks.length > 0 || !verification.currentlyVerified)
    ) {
      const detail = verification.blocks
        .slice(0, 3)
        .map((block) => `[${block.code}] ${block.message}`)
        .join(' ');
      return {
        stage: '审核',
        next: '/acu-review',
        reason: `审核报告结论为「通过」，但当前验证状态存在阻断，不能建议 /acu-commit：${
          detail.length > 0
            ? detail
            : '并非全部必需验证项都有当前适用的通过证据。'
        } 请先重新取得当前适用的验证证据，再重新运行 /acu-review。`,
      };
    }
    return {
      stage: '提交',
      next: '/acu-commit',
      reason:
        '审核结论为「通过」；请运行 /acu-commit 归档并在确认后创建本地提交，推送由用户另行运行 /acu-push。',
    };
  }
  if (input.reviewVerdict === '阻塞') {
    return {
      stage: '审核',
      next: '/acu-review',
      reason: '审核结论为「阻塞」；请先修复阻塞项，再由用户重新运行 /acu-review 复审并更新 review.md。',
    };
  }
  const verificationBlocked =
    input.verification !== undefined &&
    (input.verification.blocks.length > 0 || !input.verification.currentlyVerified);
  const verificationSuffix = verificationBlocked
    ? ` 当前验证状态存在阻断：${
        (input.verification?.blocks ?? [])
          .slice(0, 2)
          .map((block) => `[${block.code}] ${block.message}`)
          .join(' ') || '并非全部必需验证项都有当前适用的通过证据。'
      } 请先重新取得当前适用的验证证据。`
    : '';
  return {
    stage: '审核',
    next: '/acu-review',
    reason: input.reviewExists
      ? input.reviewVerdict === '通过'
        ? `review.md 的结论为「通过」，但审核报告结构或证据不合法；请运行 /acu-review 重新生成有效报告。${verificationSuffix}`
        : `review.md 中没有可用的审核结论；请运行 /acu-review 生成有效报告。${verificationSuffix}`
      : `实现已完成，但还没有审核报告；请运行 /acu-review 审核并写入 review.md。${verificationSuffix}`,
  };
}
