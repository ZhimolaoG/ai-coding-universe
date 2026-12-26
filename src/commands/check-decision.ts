import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkDecisionsFile,
  nextCheckDecisionId,
  readCheckDecisions,
  readPackageScripts,
  evaluateCheckRegistration,
  checkRegistrationFingerprintForCommand,
  writeCheckDecisions,
  type CheckDecision,
  type CheckRegistrationDecision,
  type CheckRegistrationEvaluationInput,
} from '../core/check-registration.js';
import type { ConfiguredCheck } from '../core/checks.js';
import {
  applyConfiguredCheck,
  readConfiguredChecks,
  validateConfigText,
} from '../core/config.js';
import type { ValidationIssue } from '../core/issues.js';
import { isValidChangeId } from '../core/proposal.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { usageError } from '../usage.js';
import { formatIssues, parseCommandArgs } from './options.js';
import { listActiveChangeIds, loadVerificationContext } from './verification-context.js';

const CHECK_DECISION_USAGE =
  'acu check-decision --change <change-id> --candidate <candidate-id> --decision <register|not-applicable> --confirm [--json]';

type ConfigRead =
  | { readonly ok: true; readonly text: string; readonly checks: readonly ConfiguredCheck[] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

function readDecisionConfig(cwd: string): ConfigRead {
  const configPath = join(cwd, 'acu', 'config.yaml');
  const file = 'acu/config.yaml';
  if (!existsSync(configPath)) {
    return {
      ok: false,
      issues: [
        {
          code: 'config.missing',
          file,
          message: '未找到 ACU 项目配置 acu/config.yaml；请先在 Agent 中运行 /acu-init 生成。',
        },
      ],
    };
  }
  try {
    const text = readFileSync(configPath, 'utf8');
    const issues = validateConfigText(text, file);
    if (issues.length > 0) {
      return { ok: false, issues };
    }
    return { ok: true, text, checks: readConfiguredChecks(text) };
  } catch {
    return {
      ok: false,
      issues: [
        {
          code: 'config.unreadable',
          file,
          message: '无法读取 acu/config.yaml：它必须是可读的普通文件。',
        },
      ],
    };
  }
}

export function runCheckDecision(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): number {
  const parsed = parseCommandArgs(argv, {
    command: 'check-decision',
    flags: ['json', 'confirm'],
    values: [
      {
        name: 'change',
        missingValue: '--change 需要一个变更 ID，例如 --change add-login。',
        duplicateMessage: '--change 只能指定一次。',
      },
      {
        name: 'candidate',
        missingValue: '--candidate 需要一个检查登记候选标识（package.json 的脚本名）。',
        duplicateMessage: '--candidate 只能指定一次。',
      },
      {
        name: 'decision',
        missingValue: '--decision 需要 register 或 not-applicable。',
        duplicateMessage: '--decision 只能指定一次。',
      },
    ],
  });
  if (!parsed.ok) {
    return usageError(io, parsed.message, `用法：${CHECK_DECISION_USAGE}。`);
  }
  const json = parsed.value.flags.includes('json');
  const confirmed = parsed.value.flags.includes('confirm');
  const changeId = parsed.value.values.get('change')?.[0];
  const candidateId = parsed.value.values.get('candidate')?.[0];
  const decisionValue = parsed.value.values.get('decision')?.[0];
  if (changeId === undefined || candidateId === undefined || decisionValue === undefined) {
    const missing =
      changeId === undefined
        ? 'check-decision 需要 --change <change-id>。'
        : candidateId === undefined
          ? 'check-decision 需要 --candidate <candidate-id>，取自 acu verification 的检查登记候选。'
          : 'check-decision 需要 --decision <register|not-applicable>。';
    return usageError(io, missing, `用法：${CHECK_DECISION_USAGE}。运行 acu --help 查看用法。`);
  }
  if (decisionValue !== 'register' && decisionValue !== 'not-applicable') {
    return usageError(
      io,
      `无效的检查登记决定「${decisionValue}」：只能是 register 或 not-applicable。`,
      `用法：${CHECK_DECISION_USAGE}。`,
    );
  }
  if (!confirmed) {
    return usageError(
      io,
      'check-decision 只在已获得用户明确确认后记录决定，必须显式带 --confirm；本命令不会交互询问，也不会自动确认或自动调用用户。',
      `用法：${CHECK_DECISION_USAGE}。`,
    );
  }
  const decision: CheckDecision = decisionValue;

  const reject = (code: string, message: string): number => {
    if (json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, code, message, changeId }, null, 2)}\n`);
    } else {
      io.err(`${message}\n`);
    }
    return 1;
  };
  const rejectIssues = (issues: readonly ValidationIssue[], action: string): number => {
    if (json) {
      io.out(`${JSON.stringify({ version: 1, ok: false, issues }, null, 2)}\n`);
    } else {
      io.err(`${action}失败：发现 ${issues.length} 个问题。\n`);
      io.err(formatIssues(issues));
    }
    return 1;
  };

  const cwd = runtime.cwd;
  if (!isValidChangeId(changeId)) {
    return reject(
      'change.invalid-id',
      `无效的变更 ID「${changeId}」：必须是小写 kebab-case（仅小写字母、数字与连字符），最长 64 个字符。`,
    );
  }
  if (!listActiveChangeIds(cwd).includes(changeId)) {
    return reject(
      'change.not-found',
      `未找到活跃变更「${changeId}」。请检查 acu/changes/ 下的变更目录；已归档的变更不在状态范围内。`,
    );
  }

  const context = loadVerificationContext(cwd, changeId);
  if (context.issues.length > 0) {
    return rejectIssues(context.issues, '记录检查登记决定');
  }
  const config = readDecisionConfig(cwd);
  if (!config.ok) {
    return rejectIssues(config.issues, '记录检查登记决定');
  }
  const saved = readCheckDecisions(cwd, changeId);
  if (saved.issues.length > 0) {
    return rejectIssues(saved.issues, '记录检查登记决定');
  }
  const evaluationInput: CheckRegistrationEvaluationInput = {
    items: context.items,
    configuredChecks: config.checks,
    packageScripts: readPackageScripts(cwd),
    decisions: saved.decisions,
  };
  const registration = evaluateCheckRegistration(evaluationInput);
  const candidate = registration.candidates.find((entry) => entry.id === candidateId);
  if (candidate === undefined) {
    return reject(
      'registration.candidate-not-found',
      `候选「${candidateId}」不是当前已声明工具执行验证相关的脚本候选；请先运行 acu verification --change ${changeId} --json 查看 checkRegistration.candidates。`,
    );
  }
  if (candidate.status === 'registered') {
    return reject(
      'registration.no-gap',
      `检查键 ${candidate.checkKey} 已登记为「${candidate.candidateCommand}」，与候选命令一致；没有可决定的配置差异，本次未写入任何文件。`,
    );
  }
  if (decision === 'not-applicable' && candidate.status === 'not-applicable') {
    return reject(
      'registration.already-decided',
      `候选「${candidate.id}」的当前范围已明确判定为不适用；范围改变后需要重新决定，本次未重复写入。`,
    );
  }

  const afterCommand = decision === 'register' ? candidate.candidateCommand : candidate.currentCommand;
  const fingerprint = checkRegistrationFingerprintForCommand(
    {
      items: context.items,
      configuredChecks: config.checks,
      packageScripts: readPackageScripts(cwd),
    },
    candidate.id,
    afterCommand,
  );
  if (fingerprint === null) {
    return reject(
      'registration.candidate-not-found',
      `候选「${candidateId}」在生成决定范围时已不存在；本次未写入任何文件。`,
    );
  }
  const record: CheckRegistrationDecision = {
    version: 1,
    id: nextCheckDecisionId(saved.decisions),
    checkKey: candidate.checkKey,
    candidateId: candidate.id,
    scriptName: candidate.scriptName,
    scriptCommand: candidate.scriptCommand,
    applicableVerificationItems: [...candidate.applicableVerificationItems],
    candidateCommand: candidate.candidateCommand,
    beforeCommand: candidate.currentCommand,
    afterCommand,
    decision,
    decidedAt: new Date().toISOString(),
    scopeFingerprint: fingerprint,
  };
  const decisions = [...saved.decisions, record];
  const artifactPath = checkDecisionsFile(cwd, changeId);
  let originalArtifact: string | null = null;
  try {
    originalArtifact = existsSync(artifactPath) ? readFileSync(artifactPath, 'utf8') : null;
  } catch {
    originalArtifact = null;
  }
  const restoreArtifact = (): void => {
    try {
      if (originalArtifact === null) {
        rmSync(artifactPath, { force: true });
      } else {
        writeFileSync(artifactPath, originalArtifact, 'utf8');
      }
    } catch {
      // 恢复是失败路径上的尽力而为；下方仍报告写入失败，不声称决定已保存。
    }
  };
  let updatedConfig: string | null = null;
  if (decision === 'register') {
    const applied = applyConfiguredCheck(config.text, candidate.checkKey, candidate.candidateCommand);
    if (!applied.ok) {
      return rejectIssues(applied.issues, '登记检查');
    }
    updatedConfig = applied.text;
  }
  try {
    writeCheckDecisions(cwd, changeId, decisions);
  } catch {
    restoreArtifact();
    return reject(
      'registration.write-failed',
      `无法保存检查登记决定到 ${artifactPath}；配置未修改。`,
    );
  }
  if (updatedConfig !== null) {
    const configPath = join(cwd, 'acu', 'config.yaml');
    try {
      writeFileSync(configPath, updatedConfig, 'utf8');
    } catch {
      try {
        writeFileSync(configPath, config.text, 'utf8');
      } catch {
        // 原配置已先完整验证；恢复失败仍以错误退出，不声称本次登记已生效。
      }
      restoreArtifact();
      return reject(
        'registration.write-failed',
        '无法写入已确认的检查登记到 acu/config.yaml；决定未保存，配置保持原值。',
      );
    }
  }

  const configChanged = decision === 'register';
  if (json) {
    io.out(
      `${JSON.stringify(
        {
          version: 1,
          ok: true,
          changeId,
          configChanged,
          decision: record,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    const lines = [
      `已记录用户确认：${record.id}`,
      `决定：${decision === 'register' ? '登记' : '明确不适用（仅关闭该候选的登记问题，不解除验证义务）'}`,
      `检查键：${record.checkKey}`,
      `候选：${record.candidateId}`,
      `命令：${record.beforeCommand === null ? '未登记' : record.beforeCommand} → ${
        record.afterCommand === null ? '未登记' : record.afterCommand
      }`,
      `适用验证项：${record.applicableVerificationItems.join('、')}`,
      `决定时间：${record.decidedAt}`,
      `决定文件：${artifactPath}`,
      configChanged ? '配置：acu/config.yaml（仅更新已确认的检查命令）' : '配置：未修改',
    ];
    io.out(`${lines.join('\n')}\n`);
  }
  return 0;
}
