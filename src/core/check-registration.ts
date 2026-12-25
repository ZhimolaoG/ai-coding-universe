import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  CHECK_KEYS,
  type CheckKey,
  type ConfiguredCheck,
} from './checks.js';
import type { VerificationItem } from './verification.js';
import { makeIssue, type ValidationIssue } from './issues.js';

/** 检查登记候选的范围指纹版本；决定只对其确认时的确切范围继续有效。 */
export const CHECK_REGISTRATION_SCOPE_VERSION = 1 as const;

export type CheckRegistrationDifferenceKind = 'unregistered' | 'command-mismatch' | 'none';

export interface CheckRegistrationDifference {
  readonly kind: CheckRegistrationDifferenceKind;
  readonly beforeCommand: string | null;
  readonly afterCommand: string;
}

export type CheckRegistrationCandidateStatus = 'pending' | 'registered' | 'not-applicable';

/** 一个与已声明工具执行验证相关、且能映射到已配置检查键的包脚本候选。 */
export interface CheckRegistrationCandidateState {
  /** 候选标识就是 package.json 中的脚本名，稳定且可用于 check-decision。 */
  readonly id: string;
  readonly checkKey: CheckKey;
  readonly scriptName: string;
  readonly scriptCommand: string;
  readonly currentCommand: string | null;
  readonly candidateCommand: string;
  readonly applicableVerificationItems: readonly string[];
  readonly difference: CheckRegistrationDifference;
  readonly status: CheckRegistrationCandidateStatus;
  /** 对当前脚本、命令与适用验证项定义计算的范围指纹。 */
  readonly scopeFingerprint: string;
}

export type CheckDecision = 'register' | 'not-applicable';

/** 一条保存在变更产物中的用户确认记录；只记录调用者已获得并明确给出的决定。 */
export interface CheckRegistrationDecision {
  readonly version: 1;
  readonly id: string;
  readonly checkKey: CheckKey;
  readonly candidateId: string;
  readonly scriptName: string;
  readonly scriptCommand: string;
  readonly applicableVerificationItems: readonly string[];
  readonly candidateCommand: string;
  /** 决定前 acu/config.yaml 中的命令；未登记时为 null。 */
  readonly beforeCommand: string | null;
  /** 决定后 acu/config.yaml 中的命令；明确不适用时不改配置，因此与 beforeCommand 相同。 */
  readonly afterCommand: string | null;
  readonly decision: CheckDecision;
  readonly decidedAt: string;
  readonly scopeFingerprint: string;
}

export interface CheckRegistrationDecisionState extends CheckRegistrationDecision {
  /** 该决定是否仍适用于当前候选范围；脚本、命令、登记或适用验证项改变后为 false。 */
  readonly current: boolean;
}

export interface CheckRegistrationState {
  readonly candidates: readonly CheckRegistrationCandidateState[];
  /** 尚未关闭的检查登记缺口；明确不适用或已登记到一致命令的候选不在此列。 */
  readonly gaps: readonly CheckRegistrationCandidateState[];
  readonly decisions: readonly CheckRegistrationDecisionState[];
}

export interface CheckRegistrationEvaluationInput {
  readonly items: readonly VerificationItem[];
  readonly configuredChecks: readonly ConfiguredCheck[];
  readonly packageScripts: Readonly<Record<string, string>>;
  /** 已保存的用户决定；省略时没有决定。 */
  readonly decisions?: readonly CheckRegistrationDecision[];
}

export interface CheckDecisionReadResult {
  readonly decisions: readonly CheckRegistrationDecision[];
  readonly issues: readonly ValidationIssue[];
}

export const CHECK_DECISIONS_VERSION = 1 as const;

interface CandidateDefinition {
  readonly id: string;
  readonly checkKey: CheckKey;
  readonly scriptName: string;
  readonly scriptCommand: string;
  readonly candidateCommand: string;
  readonly applicableItems: readonly VerificationItem[];
}

function classifyCheckKey(scriptName: string): CheckKey | null {
  const name = scriptName.toLowerCase();
  if (/^test(?:[:_-]|$)/u.test(name)) {
    return 'test';
  }
  if (/^type-?check(?:[:_-]|$)/u.test(name)) {
    return 'typecheck';
  }
  if (/^lint(?:[:_-]|$)/u.test(name)) {
    return 'lint';
  }
  if (/^build(?:[:_-]|$)/u.test(name)) {
    return 'build';
  }
  return null;
}

function candidateCommandFor(scriptName: string): string {
  return scriptName === 'test' ? 'npm test' : `npm run ${scriptName}`;
}

/** 找到工具命令中以 npm 调用的脚本名；只识别 npm 的脚本入口，不执行或解析脚本正文。 */
function invokedNpmScripts(command: string): Set<string> {
  const scripts = new Set<string>();
  const pattern = /\bnpm\s+(?:(run(?:-script)?)\s+)?([A-Za-z0-9@][A-Za-z0-9:_.@/-]*)/gu;
  for (const match of command.matchAll(pattern)) {
    const name = match[2];
    if (name === undefined) {
      continue;
    }
    if (match[1] !== undefined) {
      scripts.add(name);
    } else if (name === 'test' || name === 't') {
      scripts.add('test');
    }
  }
  return scripts;
}

function verificationItemScope(item: VerificationItem): Record<string, unknown> {
  return {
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
    ...(item.requiresUserConfirmation ? { requiresUserConfirmation: true } : {}),
  };
}

function discoveryCandidates(input: CheckRegistrationEvaluationInput): CandidateDefinition[] {
  const scripts = Object.entries(input.packageScripts)
    .map(([name, command]) => ({ name, command: command.trim() }))
    .filter((entry) => entry.command.length > 0);
  const candidates: CandidateDefinition[] = [];
  for (const script of scripts) {
    const checkKey = classifyCheckKey(script.name);
    if (checkKey === null) {
      continue;
    }
    const applicableItems = input.items.filter((item) => {
      if (!item.requiredEvidence.includes('execution-record') || item.command === null) {
        return false;
      }
      const command = item.command.trim();
      return invokedNpmScripts(command).has(script.name) || command === script.command;
    });
    if (applicableItems.length === 0) {
      continue;
    }
    candidates.push({
      id: script.name,
      checkKey,
      scriptName: script.name,
      scriptCommand: script.command,
      candidateCommand: candidateCommandFor(script.name),
      applicableItems,
    });
  }
  return candidates.sort(
    (left, right) =>
      CHECK_KEYS.indexOf(left.checkKey) - CHECK_KEYS.indexOf(right.checkKey) ||
      left.id.localeCompare(right.id),
  );
}

function scopeFingerprint(candidate: CandidateDefinition, command: string | null): string {
  const payload = {
    version: CHECK_REGISTRATION_SCOPE_VERSION,
    checkKey: candidate.checkKey,
    candidateId: candidate.id,
    scriptName: candidate.scriptName,
    scriptCommand: candidate.scriptCommand,
    candidateCommand: candidate.candidateCommand,
    command,
    applicableVerificationItems: candidate.applicableItems.map(verificationItemScope),
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** 只读从 package.json 读取 scripts 映射；缺失、不合法或读不到时没有候选。 */
export function readPackageScripts(cwd: string): Record<string, string> {
  try {
    const path = join(cwd, 'package.json');
    if (!statSync(path).isFile()) {
      return {};
    }
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const scripts = (parsed as { scripts?: unknown }).scripts;
    if (typeof scripts !== 'object' || scripts === null || Array.isArray(scripts)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [name, command] of Object.entries(scripts as Record<string, unknown>)) {
      if (typeof command === 'string' && command.trim().length > 0) {
        result[name] = command;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function checkDecisionsRelativeFile(changeId: string): string {
  return `acu/changes/${changeId}/check-decisions.json`;
}

export function checkDecisionsFile(cwd: string, changeId: string): string {
  return join(cwd, 'acu', 'changes', changeId, 'check-decisions.json');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function decisionInvalidReason(value: unknown, expectedId: string): string | null {
  if (!isRecord(value)) {
    return '每条决定必须是对象';
  }
  if (value.version !== 1) {
    return '不支持的版本';
  }
  if (value.id !== expectedId) {
    return '决定 ID 非法';
  }
  if (
    typeof value.checkKey !== 'string' ||
    !(CHECK_KEYS as readonly string[]).includes(value.checkKey)
  ) {
    return '检查键非法';
  }
  if (typeof value.candidateId !== 'string' || value.candidateId.length === 0) {
    return '缺少候选标识';
  }
  if (typeof value.scriptName !== 'string' || value.scriptName.length === 0) {
    return '缺少脚本名';
  }
  if (typeof value.scriptCommand !== 'string' || value.scriptCommand.length === 0) {
    return '缺少脚本命令';
  }
  if (
    !isStringArray(value.applicableVerificationItems) ||
    value.applicableVerificationItems.length === 0
  ) {
    return '缺少适用验证项';
  }
  if (typeof value.candidateCommand !== 'string' || value.candidateCommand.length === 0) {
    return '缺少候选命令';
  }
  if (typeof value.beforeCommand !== 'string' && value.beforeCommand !== null) {
    return '变更前命令必须是字符串或 null';
  }
  if (typeof value.afterCommand !== 'string' && value.afterCommand !== null) {
    return '变更后命令必须是字符串或 null';
  }
  if (value.decision !== 'register' && value.decision !== 'not-applicable') {
    return '决定只能是 register 或 not-applicable';
  }
  if (value.decision === 'register' && value.afterCommand !== value.candidateCommand) {
    return '登记决定的结果命令必须是候选命令';
  }
  if (value.decision === 'not-applicable' && value.afterCommand !== value.beforeCommand) {
    return '不适用决定不得改变配置命令';
  }
  if (typeof value.decidedAt !== 'string' || Number.isNaN(Date.parse(value.decidedAt))) {
    return '缺少合法的决定时间';
  }
  if (typeof value.scopeFingerprint !== 'string' || value.scopeFingerprint.length === 0) {
    return '缺少决定范围指纹';
  }
  return null;
}

/** 读取变更的检查登记决定文件；文件不存在时表示还没有记录任何用户决定。 */
export function readCheckDecisions(cwd: string, changeId: string): CheckDecisionReadResult {
  const path = checkDecisionsFile(cwd, changeId);
  const file = checkDecisionsRelativeFile(changeId);
  if (!existsSync(path)) {
    return { decisions: [], issues: [] };
  }
  const invalid = (reason: string): CheckDecisionReadResult => ({
    decisions: [],
    issues: [
      makeIssue({
        code: 'registration.invalid-decisions',
        file,
        changeId,
        message: `检查登记决定文件 ${file} 不合法（${reason}）；不能用它关闭任何检查登记缺口。`,
      }),
    ],
  });
  let isFile = false;
  try {
    isFile = statSync(path).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    return {
      decisions: [],
      issues: [
        makeIssue({
          code: 'registration.unreadable',
          file,
          changeId,
          message: `无法读取 ${file}：检查登记决定必须是可读的普通文件。`,
        }),
      ],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return invalid('不是可读取的 JSON');
  }
  if (!isRecord(parsed)) {
    return invalid('顶层必须是对象');
  }
  if (parsed.version !== CHECK_DECISIONS_VERSION) {
    return invalid('不支持的版本');
  }
  if (parsed.changeId !== changeId) {
    return invalid('changeId 与变更目录不一致');
  }
  if (!Array.isArray(parsed.decisions)) {
    return invalid('decisions 必须是数组');
  }
  const decisions: CheckRegistrationDecision[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.decisions) {
    const id = isRecord(entry) ? entry.id : undefined;
    if (typeof id !== 'string' || !/^D[1-9]\d*$/u.test(id)) {
      return invalid('决定 ID 必须是 D 后接正整数');
    }
    if (seen.has(id)) {
      return invalid(`决定 ID ${id} 重复`);
    }
    seen.add(id);
    const reason = decisionInvalidReason(entry, id);
    if (reason !== null) {
      return invalid(`决定 ${id}：${reason}`);
    }
    decisions.push(entry as CheckRegistrationDecision);
  }
  return { decisions, issues: [] };
}

export function nextCheckDecisionId(decisions: readonly CheckRegistrationDecision[]): string {
  let maximum = 0;
  for (const decision of decisions) {
    const number = Number.parseInt(/^D([1-9]\d*)$/u.exec(decision.id)?.[1] ?? '', 10);
    if (Number.isFinite(number) && number > maximum) {
      maximum = number;
    }
  }
  return `D${maximum + 1}`;
}

/** 保存全部决定（旧记录原样保留、新决定追加）；由命令层在取得明确确认后调用。 */
export function writeCheckDecisions(
  cwd: string,
  changeId: string,
  decisions: readonly CheckRegistrationDecision[],
): void {
  const path = checkDecisionsFile(cwd, changeId);
  mkdirSync(join(cwd, 'acu', 'changes', changeId), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ version: CHECK_DECISIONS_VERSION, changeId, decisions }, null, 2)}\n`,
    'utf8',
  );
}

/**
 * 只对已声明且接受工具执行的验证寻找相关脚本。候选必须由验证命令实际引用，
 * 仅存在其它脚本不会生成义务；每个候选都带上用于后续决定范围校验的指纹。
 */
export function evaluateCheckRegistration(
  input: CheckRegistrationEvaluationInput,
): CheckRegistrationState {
  const configuredByKey = new Map(
    input.configuredChecks.map((check) => [check.key, check.command]),
  );
  const definitions = discoveryCandidates(input);
  const decisions = input.decisions ?? [];
  const candidates = definitions.map((candidate) => {
    const currentCommand = configuredByKey.get(candidate.checkKey) ?? null;
    const registered = currentCommand === candidate.candidateCommand;
    const differenceKind: CheckRegistrationDifferenceKind = registered
      ? 'none'
      : currentCommand === null
        ? 'unregistered'
        : 'command-mismatch';
    const fingerprint = scopeFingerprint(candidate, currentCommand);
    let matchedDecision: CheckRegistrationDecision | undefined;
    for (const decision of decisions) {
      if (
        decision.checkKey === candidate.checkKey &&
        decision.candidateId === candidate.id &&
        decision.scopeFingerprint === fingerprint
      ) {
        matchedDecision = decision;
      }
    }
    return {
      id: candidate.id,
      checkKey: candidate.checkKey,
      scriptName: candidate.scriptName,
      scriptCommand: candidate.scriptCommand,
      currentCommand,
      candidateCommand: candidate.candidateCommand,
      applicableVerificationItems: candidate.applicableItems.map((item) => item.id),
      difference: {
        kind: differenceKind,
        beforeCommand: currentCommand,
        afterCommand: candidate.candidateCommand,
      },
      status: registered
        ? ('registered' as const)
        : matchedDecision?.decision === 'not-applicable'
          ? ('not-applicable' as const)
          : ('pending' as const),
      scopeFingerprint: fingerprint,
    };
  });
  const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  return {
    candidates,
    gaps: candidates.filter((candidate) => candidate.status === 'pending'),
    decisions: decisions.map((decision) => ({
      ...decision,
      applicableVerificationItems: [...decision.applicableVerificationItems],
      current:
        candidateById.get(decision.candidateId)?.checkKey === decision.checkKey &&
        candidateById.get(decision.candidateId)?.scopeFingerprint === decision.scopeFingerprint,
    })),
  };
}

/** 按决定后（登记为候选命令、不适用为当前命令）计算范围指纹，供记录确认时使用。 */
export function checkRegistrationFingerprintForCommand(
  input: Omit<CheckRegistrationEvaluationInput, 'decisions'>,
  candidateId: string,
  command: string | null,
): string | null {
  const candidate = discoveryCandidates(input).find((entry) => entry.id === candidateId);
  return candidate === undefined ? null : scopeFingerprint(candidate, command);
}
