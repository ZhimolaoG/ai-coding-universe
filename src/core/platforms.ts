import { resolve } from 'node:path';

/** 七个内置 Agent 平台标识。 */
export type PlatformId =
  | 'dsh'
  | 'claude-code'
  | 'codex'
  | 'cursor'
  | 'github-copilot'
  | 'gemini-cli'
  | 'opencode';

export interface PlatformDefinition {
  readonly id: PlatformId;
  readonly name: string;
  /** 项目级技能目录，相对项目根目录。 */
  readonly projectDir: readonly string[];
  /** 用户级技能目录，相对当前用户主目录。 */
  readonly globalDir: readonly string[];
}

/**
 * 平台到技能目录的映射（2026-12-23 按各平台公开文档核对）。
 * 多个平台共享同一目录时，由 resolveTargets 去重后只写一次。
 */
export const PLATFORMS: readonly PlatformDefinition[] = [
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    projectDir: ['.agents', 'skills'],
    globalDir: ['.agents', 'skills'],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    projectDir: ['.claude', 'skills'],
    globalDir: ['.claude', 'skills'],
  },
  {
    id: 'codex',
    name: 'Codex',
    projectDir: ['.agents', 'skills'],
    globalDir: ['.agents', 'skills'],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    projectDir: ['.agents', 'skills'],
    globalDir: ['.agents', 'skills'],
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot',
    projectDir: ['.github', 'skills'],
    globalDir: ['.copilot', 'skills'],
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    projectDir: ['.agents', 'skills'],
    globalDir: ['.agents', 'skills'],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    projectDir: ['.agents', 'skills'],
    globalDir: ['.agents', 'skills'],
  },
];

export const PLATFORM_IDS: readonly PlatformId[] = PLATFORMS.map((platform) => platform.id);

export function isPlatformId(value: string): value is PlatformId {
  return PLATFORMS.some((platform) => platform.id === value);
}

/** 一个去重后的实际安装目标目录，以及共享它的平台。 */
export interface InstallTarget {
  readonly directory: string;
  readonly display: string;
  readonly scope: 'project' | 'global';
  readonly platforms: readonly PlatformDefinition[];
}

/**
 * 计算所选平台在当前作用域下要去重写入的目标目录。
 * 项目级相对 cwd，用户级相对 homeDir；同一绝对目录只返回一次。
 */
export function resolveTargets(
  platformIds: readonly PlatformId[],
  options: { readonly global: boolean; readonly cwd: string; readonly homeDir: string },
): InstallTarget[] {
  const wanted = new Set(platformIds);
  const base = options.global ? options.homeDir : options.cwd;
  const targets = new Map<
    string,
    { directory: string; display: string; platforms: PlatformDefinition[] }
  >();

  for (const platform of PLATFORMS) {
    if (!wanted.has(platform.id)) {
      continue;
    }
    const segments = options.global ? platform.globalDir : platform.projectDir;
    const directory = resolve(base, ...segments);
    // Windows 路径大小写不敏感，按同一目录去重。
    const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
    const existing = targets.get(key);
    if (existing !== undefined) {
      existing.platforms.push(platform);
      continue;
    }
    targets.set(key, {
      directory,
      display: options.global ? `~/${segments.join('/')}` : segments.join('/'),
      platforms: [platform],
    });
  }

  return [...targets.values()].map((target) => ({
    directory: target.directory,
    display: target.display,
    scope: options.global ? 'global' : 'project',
    platforms: target.platforms,
  }));
}
