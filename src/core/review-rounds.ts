import type { ReviewBlockerClosure, ReviewReport } from './review.js';

export interface RoundRelationshipInput {
  readonly round: number;
  readonly report: ReviewReport;
  readonly file: string;
  readonly previous?: ReviewReport;
  readonly previousFile?: string;
  readonly earlierIds: ReadonlySet<string>;
  /** 复审时逐项核对上一轮阻塞项的章节名。 */
  readonly closureSection: string;
  readonly push: (
    code: string,
    message: string,
    file: string,
    line?: number,
  ) => void;
}

/**
 * 核对一轮报告与之前各轮的关系：旧阻塞逐项关闭核对、已关闭/未关闭与当前阻塞项一致、
 * 新问题使用新编号、同一问题回归沿用原编号。单份报告自身的结构问题由 review.ts 报告。
 */
export function checkRoundRelationship(input: RoundRelationshipInput): void {
  const { round, report, file, previous, previousFile, earlierIds, closureSection, push } = input;
  const currentIds = new Set(
    report.blockerItems.flatMap((item) => (item.id === null ? [] : [item.id])),
  );
  // 升级前的历史报告没有稳定阻塞编号，只能作为当时的完整快照保留，
  // 不能反写成带 B# 的新格式。新报告从不变量重新核对当前问题；
  // 从这份旧快照之后产生的阻塞才开始纳入稳定编号与逐项关闭核对。
  const previousItems =
    previous !== undefined && !previous.historyFormat ? [] : (previous?.blockerItems ?? []);
  const previousIds = new Set(
    previousItems.flatMap((item) => (item.id === null ? [] : [item.id])),
  );

  const closureById = new Map<string, ReviewBlockerClosure>();
  for (const closure of report.closureChecks) {
    if (!closureById.has(closure.id)) {
      closureById.set(closure.id, closure);
    }
  }

  for (const closure of report.closureChecks) {
    if (previousIds.has(closure.id)) {
      continue;
    }
    const available = [...previousIds].sort();
    push(
      'review.invalid-blocker-reference',
      previous === undefined
        ? `「## ${closureSection}」引用了 ${closure.id}，但这是第 ${round} 轮的首轮审核，没有上一轮阻塞项可核对；首轮只写「无」，不得引用不存在的旧阻塞。`
        : `「## ${closureSection}」引用了 ${closure.id}，但它不在上一轮（第 ${round - 1} 轮）的阻塞项中；上一轮的阻塞编号是 ${
            available.length === 0 ? '（无）' : available.join('、')
          }。不得引用不存在的旧项，也不能给上一轮漏掉的问题补造编号。`,
      file,
      closure.line,
    );
  }

  if (previous !== undefined) {
    for (const item of previousItems) {
      if (item.id === null) {
        push(
          'review.previous-blocker-unidentified',
          `上一轮（第 ${round - 1} 轮）的阻塞项「${item.text.slice(0, 30)}」没有稳定编号，无法逐项核对是否关闭。必须保留上一轮完整报告原文，并恢复当时已带稳定编号（B1、B2……）的报告版本补齐历史；不得删除旧项或改写旧结论。`,
          previousFile ?? file,
          item.line,
        );
        continue;
      }
      const closure = closureById.get(item.id);
      if (closure === undefined) {
        push(
          'review.missing-blocker-closure',
          `上一轮阻塞 ${item.id} 没有出现在「## ${closureSection}」；必须逐项写明是「已关闭」还是「未关闭」并给出对应证据，遗漏、只写「已处理」或含糊省略都不能通过。`,
          file,
          report.closureLine ?? report.roundLine ?? report.verdictLine ?? 1,
        );
        continue;
      }
      if (closure.status === 'open' && !currentIds.has(item.id)) {
        push(
          'review.unresolved-blocker-omitted',
          `旧阻塞 ${item.id} 在关闭核对中标记为「未关闭」，但当前「## 阻塞项」没有保留它；未关闭的问题必须继续作为当前阻塞项，不能靠从当前列表删除来消除。`,
          file,
          closure.line,
        );
      }
      if (closure.status === 'closed' && currentIds.has(item.id)) {
        push(
          'review.closed-blocker-still-listed',
          `旧阻塞 ${item.id} 在关闭核对中标记为「已关闭」，却又出现在当前「## 阻塞项」；两者相互矛盾，请按实际证据写清已关闭还是仍未关闭。`,
          file,
          closure.line,
        );
      }
    }
  }

  let maximumEarlier = 0;
  for (const id of earlierIds) {
    const number = Number.parseInt(id.slice(1), 10);
    if (Number.isFinite(number) && number > maximumEarlier) {
      maximumEarlier = number;
    }
  }
  for (const blocker of report.blockerItems) {
    if (blocker.id === null || earlierIds.has(blocker.id)) {
      continue;
    }
    const number = Number.parseInt(blocker.id.slice(1), 10);
    if (number <= maximumEarlier) {
      push(
        'review.blocker-id-allocation',
        `阻塞项 ${blocker.id} 从未被使用过，却小于或等于历史最高编号 B${maximumEarlier}；新问题必须分配全新的更大编号（从 B${
          maximumEarlier + 1
        } 起），同一问题回归才沿用原编号。`,
        file,
        blocker.line,
      );
    }
  }
}
