import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { SKILLS_ROOT } from '../paths.js';

export interface PackagedSkill {
  readonly name: string;
  readonly sourceDir: string;
}

/**
 * 动态扫描包内 skills/acu-* 目录：每个含 SKILL.md 的目录就是一个要安装的技能。
 * 不写死技能清单，后续新增的技能会自动随 init 安装、随 update 刷新。
 */
export function listPackagedSkills(skillsRoot: string = SKILLS_ROOT): PackagedSkill[] {
  if (!existsSync(skillsRoot)) {
    return [];
  }
  const skills: PackagedSkill[] = [];
  for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('acu-')) {
      continue;
    }
    const sourceDir = join(skillsRoot, entry.name);
    if (!existsSync(join(sourceDir, 'SKILL.md'))) {
      continue;
    }
    skills.push({ name: entry.name, sourceDir });
  }
  return skills.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** 解析 SKILL.md 开头的 YAML frontmatter；非法或缺失时返回 null。 */
export function readFrontmatter(text: string): Record<string, unknown> | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (match?.[1] === undefined) {
    return null;
  }
  try {
    const data: unknown = parse(match[1]);
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
  } catch {
    // 无法解析的 frontmatter 视为没有元数据。
  }
  return null;
}

/** 读取一个技能目录声明的 name；目录不存在、损坏或缺少 name 时返回 null。 */
export function readSkillName(skillDirectory: string): string | null {
  try {
    const skillFile = join(skillDirectory, 'SKILL.md');
    if (!statSync(skillFile).isFile()) {
      return null;
    }
    const frontmatter = readFrontmatter(readFileSync(skillFile, 'utf8'));
    const name = frontmatter?.name;
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}
