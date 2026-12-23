import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderEntryBlock } from '../core/entry-block.js';
import { applyEntryGuides, planEntryGuides, type EntryGuidePlan } from '../core/entry-guides.js';
import { inspectSkillAt, installSkill, type InstallMode } from '../core/installer.js';
import {
  isPlatformId,
  PLATFORMS,
  PLATFORM_IDS,
  resolveTargets,
  type InstallTarget,
  type PlatformId,
} from '../core/platforms.js';
import { listPackagedSkills, type PackagedSkill } from '../core/skills.js';
import type { CliIo } from '../io.js';
import { isAffirmative, ask, type CliRuntime } from '../runtime.js';
import { failure, reasonOf, usageError } from '../usage.js';

interface InitOptions {
  readonly agents: readonly string[];
  readonly global: boolean;
  readonly link: boolean;
  readonly yes: boolean;
}

type ParseResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

function agentHint(): string {
  return `可用平台：${PLATFORM_IDS.join('、')}；或使用 --agent all 选择全部平台。`;
}

/** 把多个 --agent 值（支持逗号分隔）解析并去重成平台标识列表。 */
export function resolveAgentValues(values: readonly string[]): ParseResult<PlatformId[]> {
  const parts = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (parts.length === 0) {
    return { ok: false, message: `缺少 --agent 的平台标识。${agentHint()}` };
  }

  const wanted = new Set<PlatformId>();
  for (const part of parts) {
    if (part === 'all') {
      for (const id of PLATFORM_IDS) {
        wanted.add(id);
      }
      continue;
    }
    if (!isPlatformId(part)) {
      return { ok: false, message: `未知平台：${part}。${agentHint()}` };
    }
    wanted.add(part);
  }
  return {
    ok: true,
    value: PLATFORMS.filter((platform) => wanted.has(platform.id)).map((platform) => platform.id),
  };
}

function parseInitArgs(argv: readonly string[]): ParseResult<InitOptions> {
  const agents: string[] = [];
  let global = false;
  let link = false;
  let yes = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      continue;
    }
    if (argument === '--agent') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('-')) {
        return { ok: false, message: `选项 --agent 缺少平台标识。${agentHint()}` };
      }
      agents.push(value);
      index += 1;
    } else if (argument.startsWith('--agent=')) {
      const value = argument.slice('--agent='.length);
      if (value.length === 0) {
        return { ok: false, message: `选项 --agent 缺少平台标识。${agentHint()}` };
      }
      agents.push(value);
    } else if (argument === '--global') {
      global = true;
    } else if (argument === '--yes') {
      yes = true;
    } else if (argument === '--link') {
      link = true;
    } else if (argument === '--copy') {
      link = false;
    } else if (argument.startsWith('-')) {
      return { ok: false, message: `未知选项：${argument}。` };
    } else {
      return { ok: false, message: `init 不接受位置参数：${argument}。` };
    }
  }
  return { ok: true, value: { agents, global, link, yes } };
}

/** 交互式终端中没有 --agent 时，让用户选择平台（支持编号、标识、all）。 */
async function promptForPlatforms(io: CliIo): Promise<PlatformId[] | null> {
  io.out('请选择要安装 ACU 技能的平台：\n');
  for (const [index, platform] of PLATFORMS.entries()) {
    io.out(`  ${index + 1}. ${platform.id} — ${platform.name}\n`);
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const answer = await ask('输入平台标识（多个用逗号分隔），或输入 all 表示全部平台：');
    const tokens = answer
      .split(/[\s,，、]+/u)
      .map((token) => token.trim())
      .filter((token) => token.length > 0)
      .map((token) => {
        if (!/^\d+$/u.test(token)) {
          return token;
        }
        return PLATFORMS[Number(token) - 1]?.id;
      });
    if (tokens.length === 0 || tokens.some((token) => token === undefined)) {
      io.out('没有识别到有效的平台，请重新输入。\n');
      continue;
    }
    const resolved = resolveAgentValues(tokens as string[]);
    if (resolved.ok) {
      return resolved.value;
    }
    io.out(`${resolved.message}\n`);
  }
  return null;
}

function formatTarget(target: InstallTarget): string {
  const platformList = target.platforms.map((platform) => platform.id).join('、');
  return `  - ${target.display}（${platformList}）`;
}

function ensureDataSkeleton(cwd: string): void {
  for (const directory of ['specs', 'changes', 'archive']) {
    const absolute = join(cwd, 'acu', directory);
    mkdirSync(absolute, { recursive: true });
    if (readdirSync(absolute).length === 0) {
      writeFileSync(join(absolute, '.gitkeep'), '', 'utf8');
    }
  }
}

function skillNames(skills: readonly PackagedSkill[]): string {
  return skills.map((skill) => skill.name).join('、');
}

export async function runInit(
  argv: readonly string[],
  io: CliIo,
  runtime: CliRuntime,
): Promise<number> {
  const parsed = parseInitArgs(argv);
  if (!parsed.ok) {
    return usageError(io, parsed.message);
  }
  const options = parsed.value;

  let platformIds: PlatformId[];
  if (options.agents.length === 0) {
    if (!runtime.interactive) {
      return usageError(
        io,
        `缺少必填选项 --agent。非交互环境必须指定要安装的平台，例如 --agent dsh；或使用 --agent all 安装到全部平台。${agentHint()}`,
      );
    }
    const chosen = await promptForPlatforms(io);
    if (chosen === null) {
      return failure(io, '未选择有效的平台，已取消安装，未写入任何文件。');
    }
    platformIds = chosen;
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
  const skills = listPackagedSkills();
  if (skills.length === 0) {
    return failure(io, '未在安装包内找到 skills/acu-* 技能，无法安装；请确认安装包完整后重试。');
  }

  // 预检：同名位置存在但不是 ACU 管理的技能目录时，一个字节都不写。
  const conflicts: string[] = [];
  for (const target of targets) {
    for (const skill of skills) {
      const status = inspectSkillAt(join(target.directory, skill.name));
      if (status.exists && !status.managed) {
        conflicts.push(`${target.display}/${skill.name}`);
      }
    }
  }

  const block = renderEntryBlock(skills.map((skill) => skill.name));
  const manageClaude =
    platformIds.includes('claude-code') || existsSync(join(runtime.cwd, 'CLAUDE.md'));
  let guides: EntryGuidePlan[] = [];
  if (!options.global) {
    try {
      guides = planEntryGuides({ cwd: runtime.cwd, block, manageClaude });
    } catch (error) {
      return failure(io, `无法写入受管入口指引：${reasonOf(error)}`);
    }
  }

  if (conflicts.length > 0) {
    return failure(
      io,
      `发现非 ACU 管理的同名技能，已停止安装且未写入任何文件：\n${conflicts
        .map((conflict) => `  - ${conflict}`)
        .join('\n')}\n请先备份或移除这些目录后重试。`,
    );
  }

  if (runtime.interactive && !options.yes) {
    io.out(`将在以下位置${options.global ? '（用户级）' : '（项目级）'}安装 ACU 技能：\n`);
    for (const target of targets) {
      io.out(`${formatTarget(target)}\n`);
    }
    const answer = await ask('是否继续？[y/N] ');
    if (!isAffirmative(answer)) {
      io.out('已取消安装，未写入任何文件。\n');
      return 1;
    }
  }

  const mode: InstallMode = options.link ? 'link' : 'copy';
  let fallbackToCopy = false;
  try {
    for (const target of targets) {
      for (const skill of skills) {
        const outcome = installSkill(skill, join(target.directory, skill.name), mode);
        if (outcome.action === 'fallback-copy') {
          fallbackToCopy = true;
        }
      }
    }
    if (!options.global) {
      ensureDataSkeleton(runtime.cwd);
      applyEntryGuides(guides);
    }
  } catch (error) {
    return failure(io, `安装 ACU 失败：${reasonOf(error)}`);
  }

  io.out(`已安装 ACU 技能（${skillNames(skills)}）：\n`);
  for (const target of targets) {
    io.out(`${formatTarget(target)}\n`);
  }
  io.out(`${options.global ? '用户主目录' : '项目根目录'}：${options.global ? runtime.homeDir : runtime.cwd}\n`);
  if (fallbackToCopy) {
    io.out('\n提示：当前系统无法创建符号链接，已改用复制方式安装（Windows 上无需管理员权限）。\n');
  }
  if (options.global) {
    io.out('\n已按用户级安装技能，不写入当前目录的 ACU 数据目录或入口指引。\n');
    io.out('\n下一步：进入要使用 ACU 的项目根目录，在 Agent 中运行 /acu-init，确认技术栈、检查命令与项目约定，生成 acu/config.yaml 与 acu/constitution.md。\n');
  } else {
    io.out('\n已创建 ACU 数据目录骨架：acu/specs、acu/changes、acu/archive（空目录以 .gitkeep 保留）。\n');
    io.out(`已写入受管入口指引：${guides.map((guide) => guide.name).join('、')}。\n`);
    io.out('\n下一步：在 Agent 中运行 /acu-init，确认技术栈、检查命令与项目约定，生成 acu/config.yaml 与 acu/constitution.md。\n');
  }
  return 0;
}
