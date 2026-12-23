import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ManagedBlockError, upsertManagedBlock } from './entry-block.js';

export interface EntryGuidePlan {
  readonly name: 'AGENTS.md' | 'CLAUDE.md';
  readonly path: string;
  readonly exists: boolean;
  readonly nextContent: string;
  readonly changed: boolean;
}

export interface PlanEntryGuidesOptions {
  readonly cwd: string;
  readonly block: string;
  /** 是否管理 CLAUDE.md：选择 Claude Code 或该文件已存在。 */
  readonly manageClaude: boolean;
}

/**
 * 在写入任何文件之前先算出受管入口指引的结果。
 * 只读取并计划，不做任何修改；标记损坏时抛出带中文说明的错误。
 */
export function planEntryGuides(options: PlanEntryGuidesOptions): EntryGuidePlan[] {
  const wanted: Array<{ name: 'AGENTS.md' | 'CLAUDE.md'; manage: boolean }> = [
    { name: 'AGENTS.md', manage: true },
    { name: 'CLAUDE.md', manage: options.manageClaude },
  ];
  const plans: EntryGuidePlan[] = [];

  for (const { name, manage } of wanted) {
    if (!manage) {
      continue;
    }
    const path = resolve(options.cwd, name);
    let current: string | null = null;
    if (existsSync(path)) {
      const stats = statSync(path);
      if (!stats.isFile()) {
        throw new Error(`${name} 已存在但不是普通文件，无法写入 ACU 受管区块。`);
      }
      current = readFileSync(path, 'utf8');
    }

    let nextContent: string;
    if (current === null) {
      nextContent = `${options.block}\n`;
    } else {
      try {
        nextContent = upsertManagedBlock(current, options.block);
      } catch (error) {
        if (error instanceof ManagedBlockError) {
          throw new Error(`${name}：${error.message}`);
        }
        throw error;
      }
    }

    plans.push({
      name,
      path,
      exists: current !== null,
      nextContent,
      changed: current !== nextContent,
    });
  }
  return plans;
}

/** 应用已通过预检的入口指引计划；内容未变的文件不重写，保持幂等。 */
export function applyEntryGuides(plans: readonly EntryGuidePlan[]): void {
  for (const plan of plans) {
    if (plan.changed) {
      writeFileSync(plan.path, plan.nextContent, 'utf8');
    }
  }
}
