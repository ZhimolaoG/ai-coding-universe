import {
  cpSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { readSkillName, type PackagedSkill } from './skills.js';

/** 写入方式：默认复制；--link 时才尝试符号链接，失败可退回复制。 */
export type InstallMode = 'copy' | 'link';

export interface ExistingSkillAt {
  readonly exists: boolean;
  /** 已存在且其 SKILL.md 的 name 以 acu- 开头，才视为 ACU 管理的技能目录。 */
  readonly managed: boolean;
}

/** 检查同名位置是否已有技能目录，以及它是否由 ACU 管理（允许被刷新覆盖）。 */
export function inspectSkillAt(destination: string): ExistingSkillAt {
  try {
    lstatSync(destination);
  } catch {
    return { exists: false, managed: false };
  }
  let stats;
  try {
    stats = statSync(destination);
  } catch {
    // 悬空符号链接或无法访问的条目：存在但不能确认由 ACU 管理，按冲突处理。
    return { exists: true, managed: false };
  }
  if (!stats.isDirectory()) {
    return { exists: true, managed: false };
  }
  const name = readSkillName(destination);
  return { exists: true, managed: name !== null && name.startsWith('acu-') };
}

function isSymbolicLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function copySkill(skill: PackagedSkill, destination: string): void {
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(skill.sourceDir, destination, { recursive: true, dereference: true });
}

function linkFailureCanFallBack(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined;
  return (
    typeof code === 'string' &&
    ['EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL', 'UNKNOWN'].includes(code)
  );
}

function pointLinkAt(skill: PackagedSkill, destination: string): boolean {
  try {
    if (
      isSymbolicLink(destination) &&
      realpathSync(destination) === realpathSync(skill.sourceDir)
    ) {
      return true;
    }
  } catch {
    // 无法解析旧链接时按需要重建处理。
  }
  try {
    rmSync(destination, { recursive: true, force: true });
    mkdirSync(dirname(destination), { recursive: true });
    symlinkSync(skill.sourceDir, destination, 'dir');
    return true;
  } catch (error) {
    if (!linkFailureCanFallBack(error)) {
      throw error;
    }
    return false;
  }
}

export type InstallAction = 'copied' | 'linked' | 'unchanged' | 'fallback-copy';

export interface InstallOutcome {
  readonly action: InstallAction;
}

/**
 * 把单个技能安装到一个目标位置。
 * requested 为 preserve 时（update 使用）沿用现有安装方式：符号链接保持链接，真实目录继续复制刷新。
 */
export function installSkill(
  skill: PackagedSkill,
  destination: string,
  requested: InstallMode | 'preserve',
): InstallOutcome {
  const mode: InstallMode =
    requested === 'preserve' ? (isSymbolicLink(destination) ? 'link' : 'copy') : requested;

  if (mode === 'link') {
    if (isSymbolicLink(destination)) {
      try {
        if (realpathSync(destination) === realpathSync(skill.sourceDir)) {
          return { action: 'unchanged' };
        }
      } catch {
        // 旧的悬空链接：删除后重建。
      }
    }
    if (pointLinkAt(skill, destination)) {
      return { action: 'linked' };
    }
    copySkill(skill, destination);
    return { action: 'fallback-copy' };
  }

  copySkill(skill, destination);
  return { action: 'copied' };
}
