import { makeIssue, type ValidationIssue } from './issues.js';
import { scanMarkdown, sectionEndIndex } from './markdown.js';
import { isValidRequirementId } from './requirement.js';

export const VERIFICATION_SECTION_HEADING = '验证项';
export const VERIFICATION_ID_PATTERN = /^V[1-9]\d*$/u;

/** 验证证据的两种可接受形态；外部环境不是与它们并列的第三种证据形态。 */
export type RequiredEvidence = 'execution-record' | 'observation-evidence';
export type VerificationEnvironment = 'project' | 'external';

/**
 * 验证项用于指纹与检查登记范围比较的语义字段。字段表只有这一份：
 * 输入指纹和登记范围都从这里取，增删字段不会出现两处不一致。
 * 行号与位置不进入范围，移动条目或改任务勾选不会让它过期。
 */
export function verificationItemScopeFields(item: VerificationItem): Record<string, unknown> {
  return {
    id: item.id,
    title: item.title,
    requiredEvidence: [...item.requiredEvidence],
    passCriteria: item.passCriteria,
    tasks: [...item.tasks],
    requirements: [...item.requirements],
    environment: item.environment,
    environmentPrerequisites: [...item.environmentPrerequisites],
    observationMethod: item.observationMethod,
    // 只对需要用户确认的验证项加入该字段，保持既有不需要确认的验证项指纹不变。
    ...(item.requiresUserConfirmation ? { requiresUserConfirmation: true } : {}),
    command: item.command,
    ...(item.acceptanceBasis === null ? {} : { acceptanceBasis: item.acceptanceBasis }),
  };
}

/** 一个已声明的验证项；编号稳定，关联任务与需求，并声明可接受的证据方式。 */
export interface VerificationItem {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly requiredEvidence: readonly RequiredEvidence[];
  readonly passCriteria: string;
  /** 工具执行时在项目根目录实际运行的命令；仅声明观察证据时为 null。 */
  readonly command: string | null;
  readonly tasks: readonly string[];
  readonly requirements: readonly string[];
  readonly environment: VerificationEnvironment;
  readonly environmentPrerequisites: readonly string[];
  readonly observationMethod: string | null;
  /** 主观体验或业务签收：只有用户明确确认的观察证据才算当前通过。 */
  readonly requiresUserConfirmation: boolean;
  /**
   * 不创建任务清单的变更使用的验收依据：必须能对应到规范需求、
   * 提案「预期结果」条目或诊断记录原文；任务清单声明的验证项可以为 null。
   */
  readonly acceptanceBasis: string | null;
  /** 验证项标题行的 1 起始行号。 */
  readonly line: number;
  /** 验证项块的最后一行的 1 起始行号（含）。 */
  readonly endLine: number;
}

export interface VerificationValidationContext {
  readonly file: string;
  readonly changeId?: string;
  readonly activeRequirements: readonly string[];
  readonly removedRequirements?: readonly string[];
  readonly knownTasks: readonly string[];
  /** 关联任务的环境维度；省略时全部视为项目内。 */
  readonly taskEnvironments?: Readonly<Record<string, VerificationEnvironment>>;
  /**
   * 变更级验证项声明（verification.md）且没有任务清单时，允许「关联任务：无」，
   * 并要求每条验证项写出可核对的「验收依据：」。
   */
  readonly taskless?: boolean;
  /** 核对验收依据引用的提案预期结果与诊断记录原文。 */
  readonly acceptanceSources?: AcceptanceSources;
}

/** 不创建任务清单的变更可用的验收依据原文来源。 */
export interface AcceptanceSources {
  readonly proposalExpectedResults: string | null;
  readonly diagnosisText: string | null;
}

/** 解析选项：只有变更级、无任务清单的声明允许把「关联任务：无」解析为空数组。 */
export interface VerificationParseOptions {
  readonly allowNoTasks?: boolean;
}

const ENV_VARIABLE_DECLARATION_PATTERN =
  /环境变量\s*[:：]?\s*([A-Za-z_][A-Za-z0-9_]*(?:\s*[、,，]\s*[A-Za-z_][A-Za-z0-9_]*)*)/gu;

/**
 * 从一条环境前提文字中提取声明的环境变量名。只解析名称，不读取、不保存变量值；
 * 声明语法是「环境变量 <NAME>」，多个名称用顿号或逗号分隔。
 */
export function environmentVariableNames(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(ENV_VARIABLE_DECLARATION_PATTERN)) {
    const list = match[1];
    if (list === undefined) {
      continue;
    }
    for (const name of list.split(/[\s、,，]+/u)) {
      if (name.length > 0) {
        names.push(name);
      }
    }
  }
  return [...new Set(names)];
}

export const EVIDENCE_METHOD_LABELS = {
  工具执行: 'execution-record',
  观察证据: 'observation-evidence',
} as const;

const TASK_REFERENCE_PATTERN = /^T[1-9]\d*$/u;
const ITEM_HEADING_PATTERN = /^###\s+(\S+)(?:\s+(.*?))?\s*$/u;
const FIELD_LINE_PATTERN = /^\s*-\s+([^\s：:]+)\s*[：:]\s*(.*?)\s*$/u;
const ID_LIST_SEPARATOR = /[\s、,，]+/u;
const REQUIRED_FIELDS = ['证据方式', '通过标准', '关联任务', '对应需求'] as const;
const SINGLE_FIELDS = [
  ...REQUIRED_FIELDS,
  '命令',
  '环境',
  '观察方式',
  '需要用户确认',
  '验收依据',
] as const;
const ALLOWED_FIELDS: ReadonlySet<string> = new Set([...SINGLE_FIELDS, '环境前提', '验收依据']);

interface RawField {
  readonly label: string;
  readonly value: string;
  readonly line: number;
}

interface ParsedVerification {
  readonly item: VerificationItem;
  readonly fields: readonly RawField[];
}

interface VerificationScanProblem {
  readonly code: string;
  readonly message: string;
  readonly line: number;
}

interface VerificationSectionScan {
  readonly entries: readonly ParsedVerification[];
  readonly problems: readonly VerificationScanProblem[];
}

interface VerificationDraft {
  readonly id: string;
  readonly title: string;
  readonly line: number;
  endLine: number;
  readonly fields: RawField[];
}

function splitIds(value: string): string[] {
  return [...new Set(value.split(ID_LIST_SEPARATOR).filter((part) => part.length > 0))];
}

function firstField(fields: readonly RawField[], label: string): RawField | undefined {
  return fields.find((field) => field.label === label);
}

function fieldsNamed(fields: readonly RawField[], label: string): RawField[] {
  return fields.filter((field) => field.label === label);
}

function toVerificationItem(
  draft: VerificationDraft,
  options: VerificationParseOptions = {},
): VerificationItem {
  const evidence = firstField(draft.fields, '证据方式')?.value ?? '';
  const requiredEvidence = [
    ...new Set(
      splitIds(evidence)
        .map((label) => EVIDENCE_METHOD_LABELS[label as keyof typeof EVIDENCE_METHOD_LABELS])
        .filter((method): method is RequiredEvidence => method !== undefined),
    ),
  ];
  const tasksValue = firstField(draft.fields, '关联任务')?.value ?? '';
  const requirementsValue = firstField(draft.fields, '对应需求')?.value ?? '';
  return {
    id: draft.id,
    number: Number.parseInt(draft.id.slice(1), 10),
    title: draft.title,
    requiredEvidence,
    passCriteria: firstField(draft.fields, '通过标准')?.value ?? '',
    command: firstField(draft.fields, '命令')?.value ?? null,
    tasks:
      options.allowNoTasks === true && tasksValue.trim() === '无' ? [] : splitIds(tasksValue),
    requirements:
      options.allowNoTasks === true && requirementsValue.trim() === '无'
        ? []
        : splitIds(requirementsValue),
    environment: firstField(draft.fields, '环境')?.value === '外部' ? 'external' : 'project',
    environmentPrerequisites: fieldsNamed(draft.fields, '环境前提')
      .map((field) => field.value)
      .filter((value) => value.length > 0),
    observationMethod: firstField(draft.fields, '观察方式')?.value || null,
    requiresUserConfirmation: firstField(draft.fields, '需要用户确认')?.value === '是',
    acceptanceBasis: firstField(draft.fields, '验收依据')?.value || null,
    line: draft.line,
    endLine: draft.endLine,
  };
}

function scanVerificationItems(
  text: string,
  options: VerificationParseOptions = {},
): VerificationSectionScan {
  const scan = scanMarkdown(text);
  const sections = scan.headings.filter(
    (heading) => heading.level === 2 && heading.text === VERIFICATION_SECTION_HEADING,
  );
  const [section, ...duplicateSections] = sections;
  const problems: VerificationScanProblem[] = [];
  const ranges = sections.map((candidate) => ({
    section: candidate,
    end: sectionEndIndex(scan, candidate),
  }));
  for (const duplicate of duplicateSections) {
    problems.push({
      code: 'verification.duplicate-section',
      line: duplicate.line,
      message: `验证项区只能声明一次；第 ${duplicate.line} 行的「## 验证项」重复出现。`,
    });
  }
  for (const heading of scan.headings) {
    const insideVerificationSection = ranges.some(
      (range) => heading.index > range.section.index && heading.index < range.end,
    );
    if (heading.level === 3 && !insideVerificationSection && /^V\d/u.test(heading.text)) {
      problems.push({
        code: 'verification.invalid-location',
        line: heading.line,
        message: `验证项必须写在「## 验证项」区的三级标题下；第 ${heading.line} 行的验证项「${heading.text}」位于该区之外。`,
      });
    }
  }
  if (section === undefined) {
    return { entries: [], problems };
  }

  const end = sectionEndIndex(scan, section);
  const headingAt = new Map(scan.headings.map((heading) => [heading.index, heading]));
  const drafts: VerificationDraft[] = [];
  let current: VerificationDraft | null = null;
  let malformedItem = false;

  for (let index = section.index + 1; index < end; index += 1) {
    if (scan.fenced[index] === true) {
      problems.push({
        code: 'verification.invalid-format',
        line: index + 1,
        message: '验证项区内不能使用围栏代码块；请用「### V<N> <标题>」和结构化字段声明验证项。',
      });
      continue;
    }
    const line = scan.lines[index] ?? '';
    if (line.trim().length === 0) {
      continue;
    }
    const heading = headingAt.get(index);
    if (heading !== undefined) {
      current = null;
      malformedItem = false;
      if (heading.level !== 3) {
        malformedItem = true;
        problems.push({
          code: 'verification.invalid-format',
          line: index + 1,
          message: '验证项区里只能使用三级标题「### V<N> <标题>」；不能使用更深层标题或其它标题。',
        });
        continue;
      }
      const itemHeading = ITEM_HEADING_PATTERN.exec(line);
      const id = itemHeading?.[1];
      const title = (itemHeading?.[2] ?? '').trim();
      if (id === undefined) {
        malformedItem = true;
        problems.push({
          code: 'verification.invalid-format',
          line: index + 1,
          message: '验证项标题不合法；必须写成「### V<N> <标题>」。',
        });
        continue;
      }
      if (!VERIFICATION_ID_PATTERN.test(id)) {
        malformedItem = true;
        const looksLikeId = /^V\d/u.test(id);
        problems.push({
          code: looksLikeId ? 'verification.invalid-id' : 'verification.invalid-format',
          line: index + 1,
          message: looksLikeId
            ? `验证项编号「${id}」不合法；验证项编号必须是 V 后接正整数（V1、V2……），不能有前导零或其它字符。`
            : '验证项标题不合法；必须写成「### V<N> <标题>」，其中 V<N> 是稳定编号。',
        });
        continue;
      }
      if (title.length === 0) {
        malformedItem = true;
        problems.push({
          code: 'verification.invalid-format',
          line: index + 1,
          message: `验证项 ${id} 缺少标题；请写成「### ${id} <标题>」。`,
        });
        continue;
      }
      current = { id, title, line: index + 1, endLine: index + 1, fields: [] };
      drafts.push(current);
      continue;
    }
    if (current === null) {
      if (!malformedItem) {
        problems.push({
          code: 'verification.invalid-format',
          line: index + 1,
          message: '验证项区内的内容必须写在「### V<N> <标题>」条目下；不能直接放字段或正文。',
        });
      }
      continue;
    }
    const fieldMatch = FIELD_LINE_PATTERN.exec(line);
    if (fieldMatch?.[1] !== undefined && fieldMatch[2] !== undefined) {
      if (!ALLOWED_FIELDS.has(fieldMatch[1])) {
        problems.push({
          code: 'verification.invalid-field',
          line: index + 1,
          message: `验证项 ${current.id} 含未知字段「${fieldMatch[1]}」；可用字段是证据方式、命令、通过标准、关联任务、对应需求、环境、环境前提、观察方式、需要用户确认。`,
        });
      } else {
        current.fields.push({
          label: fieldMatch[1],
          value: fieldMatch[2].trim(),
          line: index + 1,
        });
      }
    } else {
      problems.push({
        code: 'verification.invalid-format',
        line: index + 1,
        message: `无法解析验证项 ${current.id} 的行；每个字段必须写成「- 字段名：值」，不能直接写普通文本。`,
      });
    }
    current.endLine = index + 1;
  }

  return {
    entries: drafts.map((draft) => ({
      item: toVerificationItem(draft, options),
      fields: draft.fields,
    })),
    problems,
  };
}

function issueFor(
  context: VerificationValidationContext,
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

const ACCEPTANCE_BASIS_PREFIX_PATTERN =
  /^\s*(?:提案预期结果|诊断记录|行为契约需求|行为契约|Spec|spec|验收依据)\s*[:：|｜]?\s*/u;

/** 只用于比较验收依据引文与提案/诊断原文：忽略空白、标点与常见 Markdown 装饰。 */
function compactAcceptanceText(text: string): string {
  return text
    .replace(/[\s*_`#>[\]()（）。.!！?？；;，,、：:「」『』“”"'|｜-]/gu, '')
    .trim();
}

function acceptanceBasisIsValid(
  value: string,
  context: VerificationValidationContext,
): boolean {
  if (context.activeRequirements.some((requirement) => value.includes(requirement))) {
    return true;
  }
  const probe = compactAcceptanceText(value.replace(ACCEPTANCE_BASIS_PREFIX_PATTERN, ''));
  if (probe.length < 4) {
    return false;
  }
  const sources = context.acceptanceSources;
  if (sources === undefined) {
    return false;
  }
  return [sources.proposalExpectedResults, sources.diagnosisText].some(
    (source) =>
      source !== null && compactAcceptanceText(source).includes(probe),
  );
}

/** 解析任务清单 `## 验证项` 区中格式合法的验证项（按出现顺序）。 */
export function parseVerificationItems(
  text: string,
  options: VerificationParseOptions = {},
): VerificationItem[] {
  const { entries } = scanVerificationItems(text, options);
  return entries.map((entry) => entry.item);
}

/** 校验验证项的编号、关联关系与结构化字段。 */
export function validateVerificationItemsText(
  text: string,
  context: VerificationValidationContext,
): ValidationIssue[] {
  const { entries, problems } = scanVerificationItems(text);
  const issues: ValidationIssue[] = [];
  const knownTasks = new Set(context.knownTasks);
  const activeRequirements = new Set(context.activeRequirements);
  const removedRequirements = new Set(context.removedRequirements ?? []);
  for (const problem of problems) {
    issues.push(issueFor(context, problem.code, problem.message, problem.line));
  }

  const firstLineById = new Map<string, number>();
  for (const { item } of entries) {
    const firstLine = firstLineById.get(item.id);
    if (firstLine === undefined) {
      firstLineById.set(item.id, item.line);
      continue;
    }
    issues.push(
      issueFor(
        context,
        'verification.duplicate-id',
        `验证项编号 ${item.id} 重复出现（首次在第 ${firstLine} 行）；每个验证项编号只能出现一次。`,
        item.line,
      ),
    );
  }

  for (const { item, fields } of entries) {
    for (const label of REQUIRED_FIELDS) {
      const occurrences = fieldsNamed(fields, label);
      const first = occurrences[0];
      if (first === undefined) {
        issues.push(
          issueFor(
            context,
            'verification.missing-field',
            `验证项 ${item.id} 缺少必需字段「${label}：」；每个验证项都必须声明证据方式、通过标准、关联任务与对应需求。`,
            item.line,
          ),
        );
      } else if (first.value.length === 0) {
        issues.push(
          issueFor(
            context,
            'verification.missing-field',
            `验证项 ${item.id} 的字段「${label}：」不能为空；请填写明确的值。`,
            first.line,
          ),
        );
      }
    }
    for (const label of SINGLE_FIELDS) {
      const occurrences = fieldsNamed(fields, label);
      const first = occurrences[0];
      if (first === undefined) {
        continue;
      }
      for (const duplicate of occurrences.slice(1)) {
        issues.push(
          issueFor(
            context,
            'verification.duplicate-field',
            `验证项 ${item.id} 的字段「${label}」重复出现（首次在第 ${first.line} 行）；每个验证项只能声明一次该字段。`,
            duplicate.line,
          ),
        );
      }
    }
    for (const field of fieldsNamed(fields, '环境前提')) {
      if (field.value.length === 0) {
        issues.push(
          issueFor(
            context,
            'verification.missing-field',
            `验证项 ${item.id} 的「环境前提：」不能为空；每条环境前提必须写出具体前提。`,
            field.line,
          ),
        );
      } else if (
        field.value.includes('环境变量') &&
        environmentVariableNames(field.value).length === 0
      ) {
        issues.push(
          issueFor(
            context,
            'verification.invalid-environment-variable',
            `验证项 ${item.id} 的「环境前提：」提到了环境变量，但没有写出变量名；请写成「环境变量 <NAME>」（多个名称用顿号分隔），只写名称、绝不写变量值。`,
            field.line,
          ),
        );
      }
    }

    const evidenceField = firstField(fields, '证据方式');
    const validEvidence: RequiredEvidence[] = [];
    if (evidenceField !== undefined && evidenceField.value.length > 0) {
      const seenEvidence = new Set<RequiredEvidence>();
      for (const label of evidenceField.value
        .split(ID_LIST_SEPARATOR)
        .filter((part) => part.length > 0)) {
        const evidence = EVIDENCE_METHOD_LABELS[label as keyof typeof EVIDENCE_METHOD_LABELS];
        if (evidence === undefined) {
          issues.push(
            issueFor(
              context,
              'verification.invalid-evidence-method',
              `验证项 ${item.id} 的证据方式「${label}」不合法；可接受值是「工具执行」或「观察证据」，多个用顿号分隔。`,
              evidenceField.line,
            ),
          );
        } else if (seenEvidence.has(evidence)) {
          issues.push(
            issueFor(
              context,
              'verification.duplicate-evidence-method',
              `验证项 ${item.id} 的证据方式「${label}」重复声明；同一证据方式只需写一次。`,
              evidenceField.line,
            ),
          );
        } else {
          seenEvidence.add(evidence);
          validEvidence.push(evidence);
        }
      }
    }

    const commandField = firstField(fields, '命令');
    const executionRequired = validEvidence.includes('execution-record');
    if (commandField === undefined) {
      if (executionRequired && evidenceField?.value !== undefined && evidenceField.value.length > 0) {
        issues.push(
          issueFor(
            context,
            'verification.missing-command',
            `验证项 ${item.id} 接受「工具执行」证据，但没有声明要运行的命令；请写「- 命令：<在项目根目录执行的命令>」。`,
            item.line,
          ),
        );
      }
    } else if (commandField.value.length === 0) {
      issues.push(
        issueFor(
          context,
          'verification.missing-command',
          `验证项 ${item.id} 的「命令：」不能为空；请写真实要在项目根目录执行的命令。`,
          commandField.line,
        ),
      );
    }

    const environmentField = firstField(fields, '环境');
    let environment: VerificationEnvironment | undefined;
    if (environmentField === undefined) {
      environment = 'project';
    } else if (environmentField.value === '项目内') {
      environment = 'project';
    } else if (environmentField.value === '外部') {
      environment = 'external';
    } else if (environmentField.value.length === 0) {
      issues.push(
        issueFor(
          context,
          'verification.missing-field',
          `验证项 ${item.id} 的「环境：」不能为空；可写「项目内」或「外部」，省略时默认为项目内。`,
          environmentField.line,
        ),
      );
    } else {
      issues.push(
        issueFor(
          context,
          'verification.invalid-environment',
          `验证项 ${item.id} 的环境「${environmentField.value}」不合法；只能写「项目内」或「外部」。`,
          environmentField.line,
        ),
      );
    }
    const prerequisiteFields = fieldsNamed(fields, '环境前提');
    const prerequisites = prerequisiteFields.filter((field) => field.value.length > 0);
    if (environment === 'external' && prerequisites.length === 0) {
      issues.push(
        issueFor(
          context,
          'verification.missing-environment-prerequisites',
          `验证项 ${item.id} 的环境为外部，但没有声明环境前提；请逐条写「- 环境前提：<缺少的真实运行时、系统、凭据或人员前提>」。`,
          environmentField?.line ?? item.line,
        ),
      );
    }
    if (environment === 'project' && prerequisiteFields.length > 0) {
      issues.push(
        issueFor(
          context,
          'verification.unexpected-environment-prerequisites',
          `验证项 ${item.id} 未声明「环境：外部」，却声明了环境前提；请把环境改为外部，或移除环境前提。`,
          prerequisiteFields[0]?.line ?? item.line,
        ),
      );
    }

    const observationField = firstField(fields, '观察方式');
    const observationRequired = validEvidence.includes('observation-evidence');
    if (observationRequired && observationField === undefined) {
      issues.push(
        issueFor(
          context,
          'verification.missing-observation-method',
          `验证项 ${item.id} 接受观察证据，但没有声明观察方式；请写「- 观察方式：<实际观察对象、步骤与可观察结果>」。`,
          item.line,
        ),
      );
    }
    if (observationField !== undefined && observationField.value.length === 0) {
      issues.push(
        issueFor(
          context,
          'verification.missing-field',
          `验证项 ${item.id} 的「观察方式：」不能为空；请填写实际观察时采用的方式。`,
          observationField.line,
        ),
      );
    }
    if (
      !observationRequired &&
      observationField !== undefined &&
      observationField.value.length > 0
    ) {
      issues.push(
        issueFor(
          context,
          'verification.unexpected-observation-method',
          `验证项 ${item.id} 未接受观察证据，却声明了观察方式；请移除观察方式，或在证据方式中加入「观察证据」。`,
          observationField.line,
        ),
      );
    }

    const confirmationField = firstField(fields, '需要用户确认');
    if (confirmationField !== undefined) {
      if (confirmationField.value !== '是' && confirmationField.value !== '否') {
        issues.push(
          issueFor(
            context,
            'verification.invalid-user-confirmation',
            `验证项 ${item.id} 的「需要用户确认：」只能是「是」或「否」；需要用户签收时写「是」。`,
            confirmationField.line,
          ),
        );
      }
      if (
        confirmationField.value === '是' &&
        validEvidence.length > 0 &&
        !validEvidence.includes('observation-evidence')
      ) {
        issues.push(
          issueFor(
            context,
            'verification.confirmation-requires-observation',
            `验证项 ${item.id} 声明了「需要用户确认：是」，但证据方式里没有「观察证据」；需要用户确认的验收只能由带用户明确确认的观察证据满足，工具执行记录不能绕过。请在证据方式中加入「观察证据」并声明观察方式。`,
            confirmationField.line,
          ),
        );
      }
    }

    const taskField = firstField(fields, '关联任务');
    const tasklessWithoutTasks =
      context.taskless === true && taskField?.value.trim() === '无';
    if (taskField !== undefined && !tasklessWithoutTasks) {
      for (const task of splitIds(taskField.value)) {
        if (!TASK_REFERENCE_PATTERN.test(task)) {
          issues.push(
            issueFor(
              context,
              'verification.invalid-task-reference',
              `验证项 ${item.id} 的关联任务「${task}」不合法；关联任务必须写任务编号列表（例如 T1、T2），且不能为「无」。`,
              taskField.line,
            ),
          );
        } else if (!knownTasks.has(task)) {
          issues.push(
            issueFor(
              context,
              'verification.unknown-task',
              `验证项 ${item.id} 的关联任务 ${task} 不存在；验证项必须关联本任务清单中已存在的任务。`,
              taskField.line,
            ),
          );
        } else if (environment === 'external' && (context.taskEnvironments ?? {})[task] !== 'external') {
          issues.push(
            issueFor(
              context,
              'verification.external-task-required',
              `验证项 ${item.id} 的环境为外部，但关联任务 ${task} 没有声明「环境：外部」；依赖真实运行时、浏览器、凭据或人员的验收必须是独立的外部验收任务，不能藏在普通实现任务里。`,
              item.line,
            ),
          );
        } else if (environment === 'project' && (context.taskEnvironments ?? {})[task] === 'external') {
          issues.push(
            issueFor(
              context,
              'verification.external-task-mismatch',
              `验证项 ${item.id} 的环境为项目内，却关联了外部验收任务 ${task}；外部验收任务只能关联环境为外部的验证项。`,
              item.line,
            ),
          );
        }
      }
    }

    const requirementField = firstField(fields, '对应需求');
    const tasklessWithoutRequirements =
      context.taskless === true && requirementField?.value.trim() === '无';
    if (requirementField !== undefined && tasklessWithoutRequirements) {
      if (activeRequirements.size > 0) {
        issues.push(
          issueFor(
            context,
            'verification.unknown-requirement',
            `验证项 ${item.id} 的本变更存在行为契约需求（${[...activeRequirements].join('、')}），不能写「对应需求：无」；请引用本次 spec.md 中的实际需求编号。`,
            requirementField.line,
          ),
        );
      }
    } else if (requirementField !== undefined) {
      for (const requirement of splitIds(requirementField.value)) {
        if (!isValidRequirementId(requirement)) {
          issues.push(
            issueFor(
              context,
              'verification.invalid-requirement-reference',
              `验证项 ${item.id} 的对应需求「${requirement}」格式不合法；需求编号必须形如 REQ-<AREA>-<NNN>。`,
              requirementField.line,
            ),
          );
        } else if (removedRequirements.has(requirement)) {
          issues.push(
            issueFor(
              context,
              'verification.removed-requirement-reference',
              `验证项 ${item.id} 的对应需求 ${requirement} 已被本变更删除；删除的需求不得被验证项引用。`,
              requirementField.line,
            ),
          );
        } else if (!activeRequirements.has(requirement)) {
          issues.push(
            issueFor(
              context,
              'verification.unknown-requirement',
              `验证项 ${item.id} 的对应需求 ${requirement} 不存在于本变更的 spec.md 中；请先补全本次行为契约或修正引用。`,
              requirementField.line,
            ),
          );
        }
      }
    }

    const basisField = firstField(fields, '验收依据');
    if (context.taskless === true) {
      if (basisField === undefined || basisField.value.length === 0) {
        issues.push(
          issueFor(
            context,
            'verification.missing-acceptance-basis',
            `验证项 ${item.id} 位于兼容旧变更的变更级声明中，必须写「- 验收依据：<提案预期结果条目原文、诊断记录原文或本次需求编号>」；不能只说“已实现”或留空。`,
            item.line,
          ),
        );
      } else if (!acceptanceBasisIsValid(basisField.value, context)) {
        issues.push(
          issueFor(
            context,
            'verification.invalid-acceptance-basis',
            `验证项 ${item.id} 的验收依据「${basisField.value}」无法对应到本变更行为契约的需求、提案「预期结果」条目或诊断记录原文；请写出可核对的具体依据。`,
            basisField.line,
          ),
        );
      }
    } else if (basisField !== undefined && basisField.value.length === 0) {
      issues.push(
        issueFor(
          context,
          'verification.missing-field',
          `验证项 ${item.id} 的「验收依据：」不能为空；请填写具体依据，或移除该字段。`,
          basisField.line,
        ),
      );
    }
  }
  return issues;
}
