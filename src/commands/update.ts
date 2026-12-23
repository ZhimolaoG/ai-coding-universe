import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderEntryBlock } from '../core/entry-block.js';
import { applyEntryGuides, planEntryGuides, type EntryGuidePlan } from '../core/entry-guides.js';
import { inspectSkillAt, installSkill } from '../core/installer.js';
import {
  PLATFORM_IDS,
  resolveTargets,
  type InstallTarget,
  type PlatformId,
} from '../core/platforms.js';
import { listPackagedSkills } from '../core/skills.js';
import type { CliIo } from '../io.js';
import type { CliRuntime } from '../runtime.js';
import { failure, reasonOf, usageError } from '../usage.js';
import {
  formatTarget,
  parseAgentArgs,
  resolveAgentValues,
  type ParseResult,
} from './options.js';

interface UpdateOptions {
  readonly agents: readonly string[];
  readonly global: boolean;
}

function parseUpdateArgs(argv: readonly string[]): ParseResult<UpdateOptions> {
  const parsed = parseAgentArgs('update', argv);
  if (!parsed.ok) {
    return parsed;
  }
  return {
    ok: true,
    value: {
      agents: parsed.value.values.get('agent') ?? [],
      global: parsed.value.flags.includes('global'),
    },
  };
}

interface PendingUpdate {
  readonly target: InstallTarget;
  readonly skillName: string;
  readonly sourceDir: string;
  readonly destination: string;
}

export function runUpdate(argv: readonly string[], io: CliIo, runtime: CliRuntime): number {
  const parsed = parseUpdateArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;

  let platformIds: PlatformId[];
  if (options.agents.length === 0) {
    platformIds = [...PLATFORM_IDS];
  } else {
    const resolved = resolveAgentValues(options.agents);
    if (!resolved.ok) {
      return usageError(io, resolved.message);
    }
    platformIds = resolved.value;
  }

  const targets = resolveTargets(platformIds, {
    global: options.global,
    cwd: runtime.cwd,
    homeDir: runtime.homeDir,
  });
  const packagedSkills = listPackagedSkills();
  const skillsByName = new Map(packagedSkills.map((skill) => [skill.name, skill]));

  // 只刷新当前作用域中已存在的、包内有对应版本的 ACU 技能目录；不安装新技能、不删除未知目录。
  const pending: PendingUpdate[] = [];
  for (const target of targets) {
    if (!existsSync(target.directory)) {
      continue;
    }
    let isDirectory = false;
    try {
      isDirectory = statSync(target.directory).isDirectory();
    } catch {
      isDirectory = false;
    }
    if (!isDirectory) {
      continue;
    }
    let entries;
    try {
      entries = readdirSync(target.directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.name.startsWith('acu-')) {
        continue;
      }
      const skill = skillsByName.get(entry.name);
      if (skill === undefined) {
        // 包内没有同名技能（例如用户自己的 acu-* 技能）：不触碰。
        continue;
      }
      const destination = join(target.directory, entry.name);
      let destinationIsDirectory = false;
      try {
        destinationIsDirectory = statSync(destination).isDirectory();
      } catch {
        destinationIsDirectory = false;
      }
      if (!destinationIsDirectory) {
        continue;
      }
      pending.push({
        target,
        skillName: skill.name,
        sourceDir: skill.sourceDir,
        destination,
      });
    }
  }

  if (pending.length === 0) {
    return failure(
      io,
      `未找到任何已安装的 ACU 技能${options.global ? '（用户级）' : ''}，无法更新。请先在项目根目录运行 acu init --agent <平台>。`,
    );
  }

  // 预检：所有者不明的同名目录绝不覆盖；受管区块标记损坏时也不写任何文件。
  const conflicts: string[] = [];
  for (const item of pending) {
    if (!inspectSkillAt(item.destination).managed) {
      conflicts.push(`${item.target.display}/${item.skillName}`);
    }
  }

  let guides: EntryGuidePlan[] = [];
  if (!options.global) {
    const installedNames = [...new Set(pending.map((item) => item.skillName))].sort();
    const block = renderEntryBlock(installedNames);
    const claudeSelected = pending.some((item) =>
      item.target.platforms.some((platform) => platform.id === 'claude-code'),
    );
    const manageClaude = claudeSelected || existsSync(join(runtime.cwd, 'CLAUDE.md'));
    try {
      guides = planEntryGuides({ cwd: runtime.cwd, block, manageClaude });
    } catch (error) {
      return failure(io, `无法更新受管入口指引：${reasonOf(error)}`);
    }
  }

  if (conflicts.length > 0) {
    return failure(
      io,
      `发现非 ACU 管理的同名技能，已停止更新且未写入任何文件：\n${conflicts
        .map((conflict) => `  - ${conflict}`)
        .join('\n')}\n请先备份或移除这些目录后重试。`,
    );
  }

  try {
    for (const item of pending) {
      const skill = { name: item.skillName, sourceDir: item.sourceDir };
      installSkill(skill, item.destination, 'preserve');
    }
    if (!options.global) {
      applyEntryGuides(guides);
    }
  } catch (error) {
    return failure(io, `更新 ACU 失败：${reasonOf(error)}`);
  }

  const updatedNames = [...new Set(pending.map((item) => item.skillName))].sort();
  io.out(`已更新 ACU 技能（${updatedNames.join('、')}）：\n`);
  const grouped = new Map<InstallTarget, string[]>();
  for (const item of pending) {
    const names = grouped.get(item.target) ?? [];
    if (!names.includes(item.skillName)) {
      names.push(item.skillName);
    }
    grouped.set(item.target, names);
  }
  for (const [target, names] of grouped) {
    io.out(`${formatTarget(target)}：${names.join('、')}\n`);
  }
  io.out(`${options.global ? '用户主目录' : '项目根目录'}：${options.global ? runtime.homeDir : runtime.cwd}\n`);
  if (!options.global) {
    io.out(`已刷新受管入口指引：${guides.map((guide) => guide.name).join('、')}。\n`);
  }
  io.out('用户配置、原则、规范、提案、任务与归档未改动。\n');
  return 0;
}
