/**
 * 轻量的 Markdown 结构扫描：只识别标题与围栏代码块边界，不解析完整语法。
 * 行为契约、任务、审核等 Markdown 产物共用它，避免各模块扫描标题时对代码块处理不一致。
 */

export interface MarkdownHeading {
  /** 行在 lines 中的 0 起始下标。 */
  readonly index: number;
  /** 1 起始行号。 */
  readonly line: number;
  /** 标题级别（# 的个数）。 */
  readonly level: number;
  /** 去掉开头 # 与结尾闭合 # 后的标题文字。 */
  readonly text: string;
}

export interface MarkdownScan {
  readonly lines: readonly string[];
  readonly headings: readonly MarkdownHeading[];
  /** 每一行是否位于围栏代码块内（含围栏标记行本身）。 */
  readonly fenced: readonly boolean[];
}

const FENCE_OPEN_PATTERN = /^\s{0,3}(`{3,}|~{3,})/u;
const HEADING_PATTERN = /^(#{1,6})\s+(.*\S)\s*$/u;

/** 扫描 Markdown 的逐行文本：收集标题并标记围栏代码块。 */
export function scanMarkdown(text: string): MarkdownScan {
  const lines = text.split(/\r?\n/u);
  const headings: MarkdownHeading[] = [];
  const fenced: boolean[] = [];
  let openFence: { character: string; length: number } | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const fenceMatch = FENCE_OPEN_PATTERN.exec(line);
    if (openFence === null) {
      if (fenceMatch?.[1] !== undefined) {
        const marker = fenceMatch[1];
        openFence = { character: marker[0] ?? '`', length: marker.length };
        fenced.push(true);
        continue;
      }
      fenced.push(false);
    } else {
      fenced.push(true);
      if (fenceMatch?.[1] !== undefined) {
        const marker = fenceMatch[1];
        const rest = line.slice((fenceMatch[0] ?? '').length).trim();
        if (marker[0] === openFence.character && marker.length >= openFence.length && rest.length === 0) {
          openFence = null;
        }
      }
      continue;
    }

    const headingMatch = HEADING_PATTERN.exec(line);
    if (headingMatch?.[1] === undefined || headingMatch[2] === undefined) {
      continue;
    }
    const textOfHeading = headingMatch[2].replace(/\s+#+\s*$/u, '').trim();
    if (textOfHeading.length === 0) {
      continue;
    }
    headings.push({ index, line: index + 1, level: headingMatch[1].length, text: textOfHeading });
  }

  return { lines, headings, fenced };
}

/** 某个标题下、到下一个同级或更高级标题（或 scopeEndIndex）为止的内容结束下标（不含）。 */
export function sectionEndIndex(
  scan: MarkdownScan,
  heading: MarkdownHeading,
  scopeEndIndex: number = scan.lines.length,
): number {
  const next = scan.headings.find(
    (candidate) =>
      candidate.index > heading.index &&
      candidate.index < scopeEndIndex &&
      candidate.level <= heading.level,
  );
  return next === undefined ? scopeEndIndex : next.index;
}
