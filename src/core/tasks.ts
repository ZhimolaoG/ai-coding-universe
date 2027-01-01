import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown } from './markdown.js';
import { isValidRequirementId } from './requirement.js';
import {
  parseVerificationItems,
  validateVerificationItemsText,
  type VerificationEnvironment,
} from './verification.js';

/** 一条任务：稳定编号、复选框状态、需求引用、依赖与验证标准。 */
export interface TaskItem {
  readonly id: string;
  readonly number: number;
  readonly description: string;
  readonly done: boolean;
  readonly requirements: readonly string[];
  readonly dependencies: readonly string[];
  readonly verification: string;
  /** 任务的环境维度；外部验收任务是独立任务，不能与普通实现任务混在一起。 */
  readonly environment: VerificationEnvironment;
  /** 任务行的 1 起始行号。 */
  readonly line: number;
  /** 任务块最后一行的 1 起始行号（含）。 */
  readonly endLine: number;
}

export interface TaskValidationContext {
  readonly file: string;
  readonly changeId?: string;
  /** 该变更独立行为契约中本次新增的全部需求编号。 */
  readonly activeRequirements: readonly string[];
  /** 兼容旧调用方的空集合；新契约不包含删除操作。 */
  readonly removedRequirements?: readonly string[];
}

type TaskField = '对应需求' | '依赖' | '验证' | '环境';
const REQUIRED_FIELDS: readonly TaskField[] = ['对应需求', '依赖', '验证'];
const CHECKBOX_LINE_PATTERN = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/u;
const TASK_LINE_PATTERN = /^ {0,3}- \[([ xX])\]\s+\*\*([^*]+)\*\*(?:\s+(.*?))?\s*$/u;
const TASK_ID_PATTERN = /^T([1-9]\d*)$/u;
const LEADING_BOLD_PATTERN = /^\*\*([^*]+)\*\*/u;
const FIELD_LINE_PATTERN = /^\s+-\s+(对应需求|依赖|验证|环境)\s*[:：]\s*(.*?)\s*$/u;
const ID_LIST_SEPARATOR = /[\s、,，]+/u;

interface ParsedField {
  readonly value: string;
  readonly line: number;
}

interface ParsedTask
  extends Omit<TaskItem, 'requirements' | 'dependencies' | 'verification' | 'environment'> {
  readonly fields: Map<TaskField, ParsedField>;
  readonly endLine: number;
}

function splitIds(value: string): string[] {
  return [...new Set(value.split(ID_LIST_SEPARATOR).filter((part) => part.length > 0))];
}

function dependencyIds(value: string): string[] {
  return value === '无' ? [] : splitIds(value);
}

/** 扫描任务行与跟随其后的三个字段行；只收集编号格式合法的任务。 */
function parseTaskEntries(text: string): ParsedTask[] {
  const scan = scanMarkdown(text);
  const tasks: ParsedTask[] = [];
  let current: Omit<ParsedTask, 'endLine'> & { endLine: number } | null = null;

  for (let index = 0; index < scan.lines.length; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    if (current !== null) {
      current.endLine = index + 1;
    }
    const line = scan.lines[index] ?? '';
    if (!CHECKBOX_LINE_PATTERN.test(line)) {
      if (current === null) {
        continue;
      }
      const fieldMatch = FIELD_LINE_PATTERN.exec(line);
      if (fieldMatch?.[1] === undefined || fieldMatch[2] === undefined) {
        continue;
      }
      const field = fieldMatch[1] as TaskField;
      if (!current.fields.has(field)) {
        current.fields.set(field, { value: fieldMatch[2].trim(), line: index + 1 });
      }
      continue;
    }

    current = null;
    const taskMatch = TASK_LINE_PATTERN.exec(line);
    if (taskMatch?.[1] === undefined || taskMatch[2] === undefined) {
      continue;
    }
    const idMatch = TASK_ID_PATTERN.exec(taskMatch[2]);
    if (idMatch?.[1] === undefined) {
      continue;
    }
    const number = Number.parseInt(idMatch[1], 10);
    current = {
      id: taskMatch[2],
      number,
      description: (taskMatch[3] ?? '').trim(),
      done: taskMatch[1].toLowerCase() === 'x',
      fields: new Map<TaskField, ParsedField>(),
      line: index + 1,
      endLine: index + 1,
    };
    tasks.push(current);
  }
  return tasks;
}

function toTaskItem(entry: ParsedTask): TaskItem {
  const requirements = entry.fields.get('对应需求')?.value ?? '';
  const dependencyValue = entry.fields.get('依赖')?.value ?? '';
  return {
    id: entry.id,
    number: entry.number,
    description: entry.description,
    done: entry.done,
    requirements: splitIds(requirements),
    dependencies: dependencyIds(dependencyValue),
    verification: entry.fields.get('验证')?.value ?? '',
    environment: entry.fields.get('环境')?.value === '外部' ? 'external' : 'project',
    line: entry.line,
    endLine: entry.endLine,
  };
}

/** 把任务清单文本解析为任务数据；可继续用于后续状态统计与实现。 */
export function parseTasks(text: string): TaskItem[] {
  return parseTaskEntries(text).map(toTaskItem);
}

/** 返回 activeRequirements 中未被任何任务「对应需求：」引用的编号（保持输入顺序）。 */
export function findUncoveredRequirements(
  tasks: readonly TaskItem[],
  activeRequirements: readonly string[],
): string[] {
  const expected = [...new Set(activeRequirements)];
  const allowed = new Set(expected);
  const covered = new Set<string>();
  for (const task of tasks) {
    for (const requirement of task.requirements) {
      if (allowed.has(requirement)) {
        covered.add(requirement);
      }
    }
  }
  return expected.filter((requirement) => !covered.has(requirement));
}

/**
 * 找出任务依赖图中的全部已发现简单环；返回值从环上编号最小的任务开始。
 * 只考虑本清单内已存在的依赖；自依赖会作为长度为 1 的环返回。
 */
export function findTaskDependencyCycles(tasks: readonly TaskItem[]): string[][] {
  const byId = new Map<string, TaskItem>();
  for (const task of tasks) {
    if (!byId.has(task.id)) {
      byId.set(task.id, task);
    }
  }
  const ids = [...byId.values()]
    .sort((a, b) => a.number - b.number || a.id.localeCompare(b.id))
    .map((task) => task.id);
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const cycles = new Map<string, string[]>();

  const visit = (id: string): void => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const dependency of byId.get(id)?.dependencies ?? []) {
      if (!byId.has(dependency)) {
        continue;
      }
      const dependencyState = state.get(dependency);
      if (dependencyState === undefined) {
        visit(dependency);
      } else if (dependencyState === 'visiting') {
        const start = stack.indexOf(dependency);
        if (start >= 0) {
          const cycle = stack.slice(start);
          let first = 0;
          for (let index = 1; index < cycle.length; index += 1) {
            const candidate = cycle[index] ?? '';
            const smallest = cycle[first] ?? '';
            const difference =
              (byId.get(candidate)?.number ?? 0) - (byId.get(smallest)?.number ?? 0) ||
              candidate.localeCompare(smallest);
            if (difference < 0) {
              first = index;
            }
          }
          const rotated = [...cycle.slice(first), ...cycle.slice(0, first)];
          cycles.set(rotated.join('→'), rotated);
        }
      }
    }
    stack.pop();
    state.set(id, 'done');
  };

  for (const id of ids) {
    if (!state.has(id)) {
      visit(id);
    }
  }
  return [...cycles.values()];
}

function issueFor(
  context: TaskValidationContext,
  code: string,
  message: string,
  line: number,
): ValidationIssue {
  return makeIssue({
    code,
    file: context.file,
    line,
    message,
    ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
  });
}

/** 校验任务行的语法与每个任务必需的字段。依赖与需求覆盖由后续校验补充。 */
export function validateTasksText(text: string, context: TaskValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const activeRequirementIds = new Set(context.activeRequirements);
  const removedRequirementIds = new Set(context.removedRequirements ?? []);
  const scan = scanMarkdown(text);
  for (let index = 0; index < scan.lines.length; index += 1) {
    if (scan.fenced[index] === true) {
      continue;
    }
    const line = scan.lines[index] ?? '';
    const checkboxMatch = CHECKBOX_LINE_PATTERN.exec(line);
    if (checkboxMatch === null) {
      continue;
    }
    const taskMatch = TASK_LINE_PATTERN.exec(line);
    if (taskMatch?.[2] !== undefined && TASK_ID_PATTERN.test(taskMatch[2])) {
      continue;
    }
    const rest = checkboxMatch[2] ?? '';
    const bold = LEADING_BOLD_PATTERN.exec(rest)?.[1];
    if (bold !== undefined && /^T/iu.test(bold) && !TASK_ID_PATTERN.test(bold)) {
      issues.push(
        issueFor(
          context,
          'task.invalid-id',
          `任务编号「${bold}」不合法；任务编号必须是 T 后接正整数（T1、T2……），不能有前导零或其它字符。`,
          index + 1,
        ),
      );
    } else {
      issues.push(
        issueFor(
          context,
          'task.invalid-format',
          '任务行格式不合法；任务行必须写成 `- [ ] **T<N>** 描述` 或 `- [x] **T<N>** 描述`。',
          index + 1,
        ),
      );
    }
  }

  const parsedTasks = parseTaskEntries(text);
  const firstLineById = new Map<string, number>();
  const taskById = new Map<string, ParsedTask>();
  for (const task of parsedTasks) {
    const firstLine = firstLineById.get(task.id);
    if (firstLine !== undefined) {
      issues.push(
        issueFor(
          context,
          'task.duplicate-id',
          `任务编号 ${task.id} 重复出现（首次在第 ${firstLine} 行）；每个任务编号只能出现一次。`,
          task.line,
        ),
      );
    } else {
      firstLineById.set(task.id, task.line);
      taskById.set(task.id, task);
    }
  }

  for (const task of parsedTasks) {
    if (task.description.length === 0) {
      issues.push(
        issueFor(
          context,
          'task.missing-description',
          `任务 ${task.id} 缺少描述；请写成「- [ ] **${task.id}** <描述>」。`,
          task.line,
        ),
      );
    }
    for (const field of REQUIRED_FIELDS) {
      const parsed = task.fields.get(field);
      if (parsed === undefined || parsed.value.length === 0) {
        issues.push(
          issueFor(
            context,
            'task.missing-field',
            `任务 ${task.id} 缺少必需字段「${field}：」；每个任务下必须有「对应需求：」「依赖：」「验证：」三个子项。`,
            task.line,
          ),
        );
      }
    }
    const requirementField = task.fields.get('对应需求');
    if (requirementField !== undefined && requirementField.value.length > 0) {
      for (const requirement of splitIds(requirementField.value)) {
        if (!isValidRequirementId(requirement)) {
          issues.push(
            issueFor(
              context,
              'task.invalid-requirement-reference',
              `任务 ${task.id} 的对应需求「${requirement}」格式不合法；需求编号必须形如 REQ-<AREA>-<NNN>。`,
              requirementField.line,
            ),
          );
        } else if (removedRequirementIds.has(requirement)) {
          issues.push(
            issueFor(
              context,
              'task.removed-requirement-reference',
              `任务 ${task.id} 的对应需求 ${requirement} 已被本变更删除；删除的需求不得被任务引用。`,
              requirementField.line,
            ),
          );
        } else if (!activeRequirementIds.has(requirement)) {
          issues.push(
            issueFor(
              context,
              'task.unknown-requirement',
              `任务 ${task.id} 的对应需求 ${requirement} 不存在于本变更的 spec.md 中；请先补全本次行为契约或修正引用。`,
              requirementField.line,
            ),
          );
        }
      }
    }
    const dependencyField = task.fields.get('依赖');
    if (dependencyField !== undefined && dependencyField.value.length > 0) {
      for (const dependency of dependencyIds(dependencyField.value)) {
        if (!TASK_ID_PATTERN.test(dependency)) {
          issues.push(
            issueFor(
              context,
              'task.invalid-dependency',
              `任务 ${task.id} 的依赖「${dependency}」不合法；依赖只能写「无」或任务编号列表（例如 T1、T2）。`,
              dependencyField.line,
            ),
          );
        } else if (!taskById.has(dependency)) {
          issues.push(
            issueFor(
              context,
              'task.dependency-not-found',
              `任务 ${task.id} 的依赖 ${dependency} 不存在；依赖只能指向本任务清单中编号更小的已存在任务。`,
              dependencyField.line,
            ),
          );
        } else if (dependency === task.id) {
          issues.push(
            issueFor(
              context,
              'task.self-dependency',
              `任务 ${task.id} 不能依赖自身 ${dependency}；依赖只能指向编号更小的已存在任务。`,
              dependencyField.line,
            ),
          );
        } else if ((taskById.get(dependency)?.number ?? 0) > task.number) {
          issues.push(
            issueFor(
              context,
              'task.dependency-not-smaller',
              `任务 ${task.id} 的依赖 ${dependency} 编号更大；依赖只能指向编号更小的已存在任务。`,
              dependencyField.line,
            ),
          );
        }
      }
    }
    const environmentField = task.fields.get('环境');
    if (environmentField !== undefined) {
      if (
        environmentField.value.length === 0 ||
        (environmentField.value !== '项目内' && environmentField.value !== '外部')
      ) {
        issues.push(
          issueFor(
            context,
            'task.invalid-environment',
            `任务 ${task.id} 的「环境：」只能写「项目内」或「外部」；外部验收任务写「环境：外部」，省略时默认为项目内。`,
            environmentField.line,
          ),
        );
      }
    }
  }

  const parsedItems = parsedTasks.map(toTaskItem);
  // 依赖语义：依赖尚未完成时，下游任务不能保持已完成；重开必须覆盖全部已完成下游任务。
  for (const task of parsedItems) {
    if (!task.done) {
      continue;
    }
    for (const dependency of task.dependencies) {
      const dependencyTask = taskById.get(dependency);
      if (dependencyTask === undefined || dependencyTask.done) {
        continue;
      }
      issues.push(
        issueFor(
          context,
          'task.completed-with-incomplete-dependency',
          `任务 ${task.id} 已勾选完成，但它依赖的任务 ${dependency} 尚未完成；依赖未完成时下游任务不能保持完成。请依据最新审核用 acu reopen 连带重开依赖它的已完成任务，或先完成依赖再勾选。`,
          task.line,
        ),
      );
    }
  }
  for (const requirement of findUncoveredRequirements(parsedItems, context.activeRequirements)) {
    issues.push(
      issueFor(
        context,
        'task.uncovered-requirement',
        `行为契约中的需求 ${requirement} 未被任何任务引用；本次 spec.md 的每条需求都必须至少被一个任务的「对应需求：」覆盖。`,
        1,
      ),
    );
  }

  for (const cycle of findTaskDependencyCycles(parsedItems)) {
    if (cycle.length <= 1) {
      continue;
    }
    const path = [...cycle, cycle[0] ?? ''].join(' → ');
    for (const id of cycle) {
      const task = taskById.get(id);
      if (task === undefined) {
        continue;
      }
      issues.push(
        issueFor(
          context,
          'task.dependency-cycle',
          `任务 ${id} 位于依赖循环中：${path}；任务依赖必须指向编号更小的已存在任务，因此不得成环。`,
          task.line,
        ),
      );
    }
  }
  issues.push(
    ...validateVerificationItemsText(text, {
      file: context.file,
      ...(context.changeId === undefined ? {} : { changeId: context.changeId }),
      activeRequirements: context.activeRequirements,
      removedRequirements: context.removedRequirements ?? [],
      knownTasks: parsedItems.map((task) => task.id),
      taskEnvironments: Object.fromEntries(
        parsedItems.map((task) => [task.id, task.environment]),
      ),
    }),
  );
  const acceptanceTaskIds = new Set(
    parseVerificationItems(text)
      .filter((item) => item.environment === 'external')
      .flatMap((item) => item.tasks),
  );
  for (const task of parsedItems) {
    if (task.environment === 'external' && !acceptanceTaskIds.has(task.id)) {
      issues.push(
        issueFor(
          context,
          'task.external-without-acceptance',
          `任务 ${task.id} 声明了「环境：外部」，但没有关联任何外部验收验证项；外部任务是独立的外部验收任务，必须在「## 验证项」中有环境为外部的验证项关联它。`,
          task.line,
        ),
      );
    }
  }
  return [...issues].sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}
