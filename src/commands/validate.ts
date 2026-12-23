import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import {
  readConfiguredChecks,
  validateConfigText,
  type ConfigIssue,
  type ConfiguredCheck,
} from '../core/config.js';
import { makeIssue, type ValidationIssue } from '../core/issues.js';
import { isValidChangeId, validateProposalText } from '../core/proposal.js';
import { parseRequirementBlocks } from '../core/requirement.js';
import {
  isValidCapabilityName,
  mainSpecRelativePath,
  parseSpecDelta,
  validateMainSpecText,
  validateSpecDeltaTargets,
  validateSpecDeltaText,
  type MainSpecSummary,
  type SpecDelta,
} from '../core/spec-delta.js';
import { validateTasksText } from '../core/tasks.js';
import { validateReviewText } from '../core/review.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';

interface ValidateOptions {
  readonly json: boolean;
  readonly changeId?: string;
}

type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

const CONFIG_FILE = 'acu/config.yaml';

function parseValidateArgs(argv: readonly string[]): ParseResult<ValidateOptions> {
  let json = false;
  let changeId: string | undefined;
  let changeSeen = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument === '--json') {
      json = true;
    } else if (argument === '--change' || argument.startsWith('--change=')) {
      if (changeSeen) {
        return { ok: false, message: '--change 只能指定一次。' };
      }
      let value: string;
      if (argument === '--change') {
        const next = argv[index + 1];
        if (next === undefined || next.startsWith('-')) {
          return { ok: false, message: '--change 需要一个变更 ID，例如 --change add-login。' };
        }
        value = next;
        index += 1;
      } else {
        value = argument.slice('--change='.length);
      }
      value = value.trim();
      if (value.length === 0) {
        return { ok: false, message: '--change 需要一个变更 ID，例如 --change add-login。' };
      }
      changeSeen = true;
      changeId = value;
    } else if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。` };
    } else {
      return { ok: false, message: `validate 不接受位置参数：${argument}。` };
    }
  }

  return { ok: true, value: changeId === undefined ? { json } : { json, changeId } };
}

interface ConfigState {
  readonly issues: ConfigIssue[];
  readonly checks: readonly ConfiguredCheck[];
}

/** 读取 acu/config.yaml 的校验问题与已配置的检查命令（供审核报告证据校验使用）。 */
function readConfigState(cwd: string): ConfigState {
  const configPath = join(cwd, 'acu', 'config.yaml');
  if (!existsSync(configPath)) {
    return {
      issues: [
        {
          code: 'config.missing',
          file: CONFIG_FILE,
          message: '未找到 ACU 项目配置 acu/config.yaml；请先在 Agent 中运行 /acu-init 生成。',
        },
      ],
      checks: [],
    };
  }

  let isFile = false;
  try {
    isFile = statSync(configPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      issues: [
        {
          code: 'config.unreadable',
          file: CONFIG_FILE,
          message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
        },
      ],
      checks: [],
    };
  }

  try {
    const text = readFileSync(configPath, 'utf8');
    return {
      issues: validateConfigText(text, CONFIG_FILE),
      checks: readConfiguredChecks(text),
    };
  } catch {
    return {
      issues: [
        {
          code: 'config.unreadable',
          file: CONFIG_FILE,
          message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
        },
      ],
      checks: [],
    };
  }
}

/** 列出某个工作流目录下的直接子目录名（变更 ID），按名称排序。 */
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

function unreadableProposal(changeId: string, file: string): ValidationIssue {
  return {
    code: 'proposal.unreadable',
    file,
    message: `无法读取 ${file}：它必须是可读的普通文件。`,
    changeId,
  };
}

/** 读取一个活跃变更的 proposal.md 并返回该变更的全部提案问题。 */
function readProposalIssues(
  cwd: string,
  changeId: string,
  activeIds: readonly string[],
  archiveIds: readonly string[],
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/proposal.md`;
  const proposalPath = join(cwd, 'acu', 'changes', changeId, 'proposal.md');

  if (!existsSync(proposalPath)) {
    return [
      {
        code: 'proposal.missing',
        file,
        message: `活跃变更 ${changeId} 缺少提案 ${file}；请先运行 /acu-discuss 生成提案。`,
        changeId,
      },
    ];
  }

  let isFile = false;
  try {
    isFile = statSync(proposalPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [unreadableProposal(changeId, file)];
  }

  let text: string;
  try {
    text = readFileSync(proposalPath, 'utf8');
  } catch {
    return [unreadableProposal(changeId, file)];
  }

  return validateProposalText(text, {
    file,
    directoryId: changeId,
    activeIds,
    archiveIds,
  }).map((issue) => ({ ...issue, changeId }));
}

function readDirectory(directory: string): Dirent[] | null {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return null;
  }
}

function sortedEntries(entries: readonly Dirent[]): Dirent[] {
  return [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function isRealDirectory(directory: string): boolean {
  try {
    return statSync(directory).isDirectory();
  } catch {
    return false;
  }
}

interface MainSpecState {
  readonly summaries: readonly MainSpecSummary[];
}

/**
 * 读取 acu/specs/ 下全部主规格并做基本语法校验，返回编号摘要供增量目标检查使用。
 * 不存在 acu/specs/ 时视为还没有主规格。
 */
function readMainSpecs(cwd: string, issues: ValidationIssue[]): MainSpecState {
  const specsDirectory = join(cwd, 'acu', 'specs');
  if (!existsSync(specsDirectory)) {
    return { summaries: [] };
  }
  if (!isRealDirectory(specsDirectory)) {
    issues.push(
      makeIssue({
        code: 'spec.unreadable',
        file: 'acu/specs',
        message: '无法读取 acu/specs：它必须是存放主规格的目录。',
      }),
    );
    return { summaries: [] };
  }
  const entries = readDirectory(specsDirectory);
  if (entries === null) {
    issues.push(
      makeIssue({
        code: 'spec.unreadable',
        file: 'acu/specs',
        message: '无法读取 acu/specs：它必须是可读的目录。',
      }),
    );
    return { summaries: [] };
  }

  const summaries: MainSpecSummary[] = [];
  /** 编号 -> 各主规格文件中的首次出现位置；用于跨主规格的全局唯一性检查。 */
  const idLocations = new Map<string, Array<{ file: string; line: number }>>();

  for (const entry of sortedEntries(entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `acu/specs/${entry.name}`;
    if (!entry.isDirectory()) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-main-path',
          file: capabilityPath,
          message: `acu/specs/ 下只能包含 <capability>/spec.md 形式的主规格；发现文件「${capabilityPath}」。`,
        }),
      );
      continue;
    }
    if (!isValidCapabilityName(entry.name)) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-capability',
          file: capabilityPath,
          message: `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
        }),
      );
      continue;
    }

    const directory = join(specsDirectory, entry.name);
    const file = mainSpecRelativePath(entry.name);
    const inner = readDirectory(directory);
    if (inner === null) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          message: `无法读取主规格目录 ${capabilityPath}/：它必须是可读的目录。`,
        }),
      );
      continue;
    }

    let specEntry: Dirent | undefined;
    for (const child of sortedEntries(inner)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.invalid-main-path',
          file: `${capabilityPath}/${child.name}`,
          message: `主规格目录中只能有 spec.md；发现「${capabilityPath}/${child.name}」。`,
        }),
      );
    }
    if (specEntry === undefined) {
      issues.push(
        makeIssue({
          code: 'spec.missing-main-file',
          file,
          message: `能力目录 ${capabilityPath}/ 缺少 spec.md；主规格必须位于 ${file}。`,
        }),
      );
      continue;
    }
    if (!specEntry.isFile()) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          message: `无法读取主规格 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }

    let text: string;
    try {
      text = readFileSync(join(directory, 'spec.md'), 'utf8');
    } catch {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          message: `无法读取主规格 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }

    issues.push(...validateMainSpecText(text, { file }));
    const blocks = parseRequirementBlocks(text);
    summaries.push({ capability: entry.name, file, ids: [...new Set(blocks.map((block) => block.id))] });
    for (const block of blocks) {
      const locations = idLocations.get(block.id) ?? [];
      if (!locations.some((location) => location.file === file)) {
        locations.push({ file, line: block.line });
      }
      idLocations.set(block.id, locations);
    }
  }

  for (const [id, locations] of idLocations) {
    if (locations.length <= 1) {
      continue;
    }
    const files = locations
      .map((location) => location.file)
      .sort()
      .join('、');
    for (const location of locations) {
      issues.push(
        makeIssue({
          code: 'spec.duplicate-requirement-id',
          file: location.file,
          line: location.line,
          message: `需求编号 ${id} 在多个主规格中重复出现：${files}；需求编号必须在全仓库唯一。`,
        }),
      );
    }
  }

  return { summaries };
}

interface DeltaOccurrence {
  readonly id: string;
  readonly changeId: string;
  readonly file: string;
  readonly line: number;
}

interface DeltaInspection {
  readonly issues: ValidationIssue[];
  readonly occurrences: DeltaOccurrence[];
  readonly activeRequirementIds: readonly string[];
  readonly removedRequirementIds: readonly string[];
}

/** 读取一个活跃变更的 acu/changes/<id>/specs/ 下全部增量并做语法、目标与唯一性校验。 */
function inspectChangeSpecs(
  cwd: string,
  changeId: string,
  mainSpecs: readonly MainSpecSummary[],
): DeltaInspection {
  const issues: ValidationIssue[] = [];
  const occurrences: DeltaOccurrence[] = [];
  const activeRequirementIds = new Set<string>();
  const removedRequirementIds = new Set<string>();
  const specsDirectory = join(cwd, 'acu', 'changes', changeId, 'specs');
  if (!existsSync(specsDirectory)) {
    return {
      issues,
      occurrences,
      activeRequirementIds: [],
      removedRequirementIds: [],
    };
  }
  if (!isValidChangeId(changeId)) {
    issues.push(
      makeIssue({
        code: 'spec.invalid-change-id',
        file: `acu/changes/${changeId}/specs`,
        message: `规范增量所在的变更目录名「${changeId}」不合法：变更 ID 必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
        changeId,
      }),
    );
    return { issues, occurrences, activeRequirementIds: [], removedRequirementIds: [] };
  }
  if (!isRealDirectory(specsDirectory)) {
    issues.push(
      makeIssue({
        code: 'spec.invalid-delta-path',
        file: `acu/changes/${changeId}/specs`,
        changeId,
        message: '规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；acu/changes/<change-id>/specs 必须是目录。',
      }),
    );
    return { issues, occurrences, activeRequirementIds: [], removedRequirementIds: [] };
  }
  const entries = readDirectory(specsDirectory);
  if (entries === null) {
    issues.push(
      makeIssue({
        code: 'spec.unreadable',
        file: `acu/changes/${changeId}/specs`,
        changeId,
        message: `无法读取 acu/changes/${changeId}/specs：它必须是可读的目录。`,
      }),
    );
    return { issues, occurrences, activeRequirementIds: [], removedRequirementIds: [] };
  }

  for (const entry of sortedEntries(entries)) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const capabilityPath = `acu/changes/${changeId}/specs/${entry.name}`;
    if (!entry.isDirectory()) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-delta-path',
          file: capabilityPath,
          changeId,
          message: `规范增量必须位于 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}」。`,
        }),
      );
      continue;
    }
    if (!isValidCapabilityName(entry.name)) {
      issues.push(
        makeIssue({
          code: 'spec.invalid-capability',
          file: capabilityPath,
          changeId,
          message: `能力目录名「${entry.name}」不合法：能力名必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
        }),
      );
      continue;
    }

    const directory = join(specsDirectory, entry.name);
    const inner = readDirectory(directory);
    if (inner === null) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file: capabilityPath,
          changeId,
          message: `无法读取能力目录 ${capabilityPath}/：它必须是可读的目录。`,
        }),
      );
      continue;
    }

    let specEntry: Dirent | undefined;
    for (const child of sortedEntries(inner)) {
      if (child.name.startsWith('.')) {
        continue;
      }
      if (child.name === 'spec.md') {
        specEntry = child;
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.invalid-delta-path',
          file: `${capabilityPath}/${child.name}`,
          changeId,
          message: `规范增量只能是 acu/changes/<change-id>/specs/<capability>/spec.md；发现不合法路径「${capabilityPath}/${child.name}」。`,
        }),
      );
    }

    const file = `${capabilityPath}/spec.md`;
    if (specEntry === undefined) {
      issues.push(
        makeIssue({
          code: 'spec.missing-delta-file',
          file,
          changeId,
          message: `能力目录 ${capabilityPath}/ 缺少 spec.md；规范增量必须位于 ${file}。`,
        }),
      );
      continue;
    }
    if (!specEntry.isFile()) {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          changeId,
          message: `无法读取规范增量 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }

    let text: string;
    try {
      text = readFileSync(join(directory, 'spec.md'), 'utf8');
    } catch {
      issues.push(
        makeIssue({
          code: 'spec.unreadable',
          file,
          changeId,
          message: `无法读取规范增量 ${file}：它必须是可读的普通文件。`,
        }),
      );
      continue;
    }

    issues.push(...validateSpecDeltaText(text, { file, changeId }));
    const delta: SpecDelta = parseSpecDelta(text);
    const mainSpec = mainSpecs.find((spec) => spec.capability === entry.name) ?? null;
    issues.push(
      ...validateSpecDeltaTargets(delta, {
        file,
        changeId,
        capability: entry.name,
        mainSpec,
        allMainSpecs: mainSpecs,
      }),
    );
    for (const block of [...delta.added, ...delta.modified, ...delta.removed]) {
      occurrences.push({ id: block.id, changeId, file, line: block.line });
    }
    for (const block of [...delta.added, ...delta.modified]) {
      activeRequirementIds.add(block.id);
    }
    for (const block of delta.removed) {
      removedRequirementIds.add(block.id);
    }
  }

  return {
    issues,
    occurrences,
    activeRequirementIds: [...activeRequirementIds],
    removedRequirementIds: [...removedRequirementIds],
  };
}

/** 读取一个活跃变更的 tasks.md 并校验；文件不存在时视为尚未进入任务阶段。 */
function readTaskIssues(
  cwd: string,
  changeId: string,
  activeRequirements: readonly string[],
  removedRequirements: readonly string[],
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/tasks.md`;
  const tasksPath = join(cwd, 'acu', 'changes', changeId, 'tasks.md');
  if (!existsSync(tasksPath)) {
    return [];
  }
  let isFile = false;
  try {
    isFile = statSync(tasksPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [
      makeIssue({
        code: 'task.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：任务清单必须是可读的普通文件。`,
      }),
    ];
  }
  let text: string;
  try {
    text = readFileSync(tasksPath, 'utf8');
  } catch {
    return [
      makeIssue({
        code: 'task.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：任务清单必须是可读的普通文件。`,
      }),
    ];
  }
  return validateTasksText(text, {
    file,
    changeId,
    activeRequirements,
    removedRequirements,
  });
}

/** 不同活跃变更的增量之间不得重复同一编号；同一文件内的重复已由增量文本校验报告。 */
function duplicateAcrossActiveChanges(
  inspections: ReadonlyMap<string, DeltaInspection>,
  targetIds: readonly string[],
): ValidationIssue[] {
  const occurrencesById = new Map<string, DeltaOccurrence[]>();
  for (const inspection of inspections.values()) {
    for (const occurrence of inspection.occurrences) {
      const list = occurrencesById.get(occurrence.id) ?? [];
      list.push(occurrence);
      occurrencesById.set(occurrence.id, list);
    }
  }

  const issues: ValidationIssue[] = [];
  for (const [id, occurrences] of occurrencesById) {
    const byFile = new Map<string, DeltaOccurrence>();
    for (const occurrence of occurrences) {
      if (!byFile.has(occurrence.file)) {
        byFile.set(occurrence.file, occurrence);
      }
    }
    if (byFile.size <= 1) {
      continue;
    }
    const files = [...byFile.keys()].sort().join('、');
    for (const occurrence of byFile.values()) {
      if (!targetIds.includes(occurrence.changeId)) {
        continue;
      }
      issues.push(
        makeIssue({
          code: 'spec.duplicate-requirement-id',
          file: occurrence.file,
          line: occurrence.line,
          changeId: occurrence.changeId,
          message: `需求编号 ${id} 在多个活跃变更的规范增量中重复出现：${files}；同一编号在同一时间只能被一个变更操作。`,
        }),
      );
    }
  }
  return issues;
}

function formatIssue(issue: ValidationIssue): string {
  const location = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
  const scope = issue.changeId === undefined ? '' : `[变更 ${issue.changeId}] `;
  return `  ${scope}${location} [${issue.code}] ${issue.message}`;
}

/** 读取一个活跃变更的 review.md 并校验；文件不存在时视为尚未进入审核阶段。 */
function readReviewIssues(
  cwd: string,
  changeId: string,
  checks: readonly ConfiguredCheck[],
): ValidationIssue[] {
  const file = `acu/changes/${changeId}/review.md`;
  const reviewPath = join(cwd, 'acu', 'changes', changeId, 'review.md');
  if (!existsSync(reviewPath)) {
    return [];
  }
  let isFile = false;
  try {
    isFile = statSync(reviewPath).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return [
      makeIssue({
        code: 'review.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：审核报告必须是可读的普通文件。`,
      }),
    ];
  }
  let text: string;
  try {
    text = readFileSync(reviewPath, 'utf8');
  } catch {
    return [
      makeIssue({
        code: 'review.unreadable',
        file,
        changeId,
        message: `无法读取 ${file}：审核报告必须是可读的普通文件。`,
      }),
    ];
  }
  return validateReviewText(text, { file, changeId, checks });
}

export function runValidate(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseValidateArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;
  const cwd = runtime.cwd;
  const configState = readConfigState(cwd);
  const issues: ValidationIssue[] = [...configState.issues];

  const activeIds = listChangeIds(join(cwd, 'acu', 'changes'));
  const archiveIds = listChangeIds(join(cwd, 'acu', 'archive'));

  let targetIds: string[];
  if (options.changeId === undefined) {
    targetIds = activeIds;
  } else if (!isValidChangeId(options.changeId)) {
    issues.push({
      code: 'change.invalid-id',
      file: `acu/changes/${options.changeId}`,
      message: `无效的变更 ID「${options.changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
      changeId: options.changeId,
    });
    targetIds = [];
  } else if (!activeIds.includes(options.changeId)) {
    issues.push({
      code: 'change.not-found',
      file: `acu/changes/${options.changeId}`,
      message: `未找到活跃变更「${options.changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在校验范围内。`,
      changeId: options.changeId,
    });
    targetIds = [];
  } else {
    targetIds = [options.changeId];
  }

  for (const id of targetIds) {
    issues.push(...readProposalIssues(cwd, id, activeIds, archiveIds));
  }

  // 第三阶段：主规格基本语法与所有活跃变更的规范增量。main spec 与 config 一样
  // 属于全仓库状态，始终校验；增量问题只报告 --change 选中的变更（未指定则全部）。
  const specIssues: ValidationIssue[] = [];
  const mainSpecs = readMainSpecs(cwd, specIssues);
  const inspections = new Map<string, DeltaInspection>();
  for (const id of activeIds) {
    inspections.set(id, inspectChangeSpecs(cwd, id, mainSpecs.summaries));
  }
  for (const id of targetIds) {
    const inspection = inspections.get(id);
    if (inspection !== undefined) {
      specIssues.push(...inspection.issues);
    }
  }
  specIssues.push(...duplicateAcrossActiveChanges(inspections, targetIds));
  issues.push(...specIssues);

  // 第四阶段：任务清单只在文件存在时校验；缺少 tasks.md 是尚未到达任务阶段的正常状态。
  for (const id of targetIds) {
    const inspection = inspections.get(id);
    issues.push(
      ...readTaskIssues(
        cwd,
        id,
        inspection?.activeRequirementIds ?? [],
        inspection?.removedRequirementIds ?? [],
      ),
    );
  }

  // 第五阶段：审核报告只在文件存在时校验；缺少 review.md 是尚未进入审核阶段的正常状态。
  for (const id of targetIds) {
    issues.push(...readReviewIssues(cwd, id, configState.checks));
  }

  if (options.json) {
    io.out(`${JSON.stringify({ version: 1, ok: issues.length === 0, issues }, null, 2)}\n`);
    return issues.length === 0 ? 0 : 1;
  }

  if (issues.length === 0) {
    const changeNote =
      targetIds.length === 0
        ? '未发现活跃变更。'
        : `${targetIds.length} 个活跃变更的提案、规范增量、已存在的任务清单与审核报告合法。`;
    io.out(`校验通过：acu/config.yaml 结构合法；${changeNote}\n`);
    return 0;
  }

  io.err(`校验失败：发现 ${issues.length} 个问题。\n`);
  for (const issue of issues) {
    io.err(`${formatIssue(issue)}\n`);
  }
  return 1;
}
