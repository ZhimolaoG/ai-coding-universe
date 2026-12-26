import { scanMarkdown } from './markdown.js';
import type { VerificationState } from './verification-state.js';
import { VERIFICATION_SECTION_HEADING } from './verification.js';

/** 只读迁移状态的版本；只会以新增字段或升版方式扩展。 */
export const MIGRATION_STATE_VERSION = 1 as const;

export type MigrationArtifact = 'verification-items' | 'current-evidence' | 'review';

export type MigrationGapCode =
  | 'migration.verification-items-missing'
  | 'migration.current-evidence-missing'
  | 'migration.new-review-missing';

/** 一项旧活跃变更要进入新验证模型还缺少的具体产物与下一步。 */
export interface MigrationGap {
  readonly code: MigrationGapCode;
  readonly artifact: MigrationArtifact;
  readonly message: string;
  /** 对缺少当前证据的缺口，列出当前未通过的验证项；其它缺口为空数组。 */
  readonly verificationItems: readonly string[];
}

/**
 * 旧活跃变更的迁移状态。它不改变已有任务勾选、旧报告或旧结论，
 * 只说明缺少哪些新模型产物以及应回到哪个受控阶段补录。
 */
export interface MigrationState {
  readonly version: typeof MIGRATION_STATE_VERSION;
  readonly required: boolean;
  readonly gaps: readonly MigrationGap[];
}

export interface MigrationAssessmentInput {
  readonly tasksText: string | null;
  /** 当前 review.md 存在，但仍是缺少新格式标记（轮次、关闭核对等）的旧报告。 */
  readonly legacyReview: boolean;
  /** 由 ACU 统一计算的验证状态；无法计算时可省略，证据缺口按尚未成立处理。 */
  readonly verificationState?: Pick<VerificationState, 'verificationItems' | 'currentlyVerified'>;
  /**
   * 变更是否已有验证项声明（任务清单的「## 验证项」区或变更级 verification.md）。
   * 省略时只按任务清单判断；没有任务清单的流程可用 verification.md 补录。
   */
  readonly hasVerificationDeclaration?: boolean;
}

/** 任务清单是否已经声明新格式的验证项区；空区仍算已声明，由正常校验报告缺少条目。 */
export function hasVerificationItemsSection(tasksText: string): boolean {
  const scan = scanMarkdown(tasksText);
  return scan.headings.some(
    (heading) => heading.level === 2 && heading.text === VERIFICATION_SECTION_HEADING,
  );
}

/**
 * 只根据旧格式痕迹判断迁移需求：任务清单没有「## 验证项」或当前审核仍是旧格式。
 * 新格式变更即使尚未运行验证，也走原有验证规则，不会被误报为需要迁移。
 */
export function assessMigration(input: MigrationAssessmentInput): MigrationState {
  const hasSection = input.tasksText !== null && hasVerificationItemsSection(input.tasksText);
  const hasDeclaration = input.hasVerificationDeclaration ?? hasSection;
  const legacyTasks = input.tasksText !== null && !hasDeclaration;
  const legacyReview = input.legacyReview;
  if (!legacyTasks && !legacyReview) {
    return { version: MIGRATION_STATE_VERSION, required: false, gaps: [] };
  }

  const gaps: MigrationGap[] = [];
  if (legacyTasks || (legacyReview && !hasDeclaration)) {
    gaps.push({
      code: 'migration.verification-items-missing',
      artifact: 'verification-items',
      verificationItems: [],
      message:
        '缺少新格式验证项：任务清单没有「## 验证项」区，变更目录也没有变更级 verification.md。请由用户确认后回到 /acu-tasks，在保留原任务编号与旧完成事实的前提下补录验证项、证据方式、通过标准、关联任务与对应需求；没有任务清单的流程可新增 verification.md 并在其中声明验证项与验收依据。不得猜测命令或自动改写旧勾选。',
    });
  }

  if (input.verificationState === undefined || !input.verificationState.currentlyVerified) {
    const pendingItems = (input.verificationState?.verificationItems ?? [])
      .filter((item) => item.status !== 'passed')
      .map((item) => item.id);
    gaps.push({
      code: 'migration.current-evidence-missing',
      artifact: 'current-evidence',
      verificationItems: pendingItems,
      message:
        pendingItems.length > 0
          ? `缺少当前验证证据：验证项 ${pendingItems.join('、')} 尚未取得当前适用证据。请回到 /acu-implement 补录重验（acu verify、acu observe 或真实外部验收）；旧文字通过、旧自动检查与旧报告不会升级为当前证据。`
          : '缺少当前验证证据：没有可用的新格式验证项或当前适用证据。请先补录验证项，再由 /acu-implement 真实执行或观察；旧文字通过、旧自动检查与旧报告不会升级为当前证据。',
    });
  }

  if (legacyReview) {
    gaps.push({
      code: 'migration.new-review-missing',
      artifact: 'review',
      verificationItems: [],
      message:
        '缺少按新规则保留的新审核：当前 review.md 仍是旧格式，旧结论不能继续作为当前通过依据。请先原样保留旧报告，再由 /acu-review 撰写带轮次、稳定阻塞编号与旧阻塞关闭核对的新审核。',
    });
  }

  return { version: MIGRATION_STATE_VERSION, required: true, gaps };
}
