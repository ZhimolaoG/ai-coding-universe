import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 仓库根目录（本文件位于 tests/support/）。 */
export const REPOSITORY_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** 构建产物中的 CLI 入口；测试只通过这一最高接缝运行 acu。 */
export const BUILT_CLI = join(REPOSITORY_ROOT, 'dist', 'cli.js');

/**
 * 让子进程在尝试任何网络访问时立即失败的预加载脚本。
 * `node --import` 在 Windows 上也要求 file:// URL，因此这里直接给出 URL 形式。
 */
export const FORBID_NETWORK_PRELOAD = pathToFileURL(
  join(REPOSITORY_ROOT, 'tests', 'support', 'forbid-network.mjs'),
).href;

/**
 * 创建一个临时项目目录夹具：每个测试拥有独立的临时目录，可以在其中摆好
 * acu/、package.json 或任意文件，然后从构建产物运行 CLI 并断言：
 * 退出码、stdout、stderr、以及目录快照。使用完毕后必须调用 cleanup()。
 *
 * @param {string} [prefix]
 * @returns {{
 *   root: string,
 *   path(relativePath?: string): string,
 *   write(relativePath: string, content: string): void,
 *   read(relativePath: string): string,
 *   exists(relativePath: string): boolean,
 *   snapshot(): Record<string, string>,
 *   run(args: readonly string[], options?: {
 *     cwd?: string,
 *     home?: string,
 *     nodeArgs?: readonly string[],
 *     env?: Readonly<Record<string, string>>,
 *     input?: string,
 *     timeoutMs?: number,
 *   }): { status: number | null, stdout: string, stderr: string },
 *   cleanup(): void,
 * }}
 */
export function createTempProject(prefix = 'acu-cli-') {
  const root = mkdtempSync(join(tmpdir(), prefix));

  /** 只允许访问临时项目内的路径。 */
  const resolveInside = (relativePath = '') => {
    const target = resolve(root, relativePath);
    const fromRoot = relative(root, target);
    if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
      throw new Error(`测试夹具只允许访问临时项目内的路径：${relativePath}`);
    }
    return target;
  };

  /** 目录结构快照：目录以 `<目录>` 标记，因此也能发现新建的空目录。 */
  const makeSnapshot = () => {
    /** @type {Record<string, string>} */
    const snapshot = {};
    /** @param {string} directory */
    const walk = (directory) => {
      const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const entry of entries) {
        const absolutePath = join(directory, entry.name);
        const relativePath = relative(root, absolutePath).split(sep).join('/');
        if (entry.isDirectory()) {
          snapshot[`${relativePath}/`] = '<目录>';
          walk(absolutePath);
        } else if (entry.isFile()) {
          snapshot[relativePath] = readFileSync(absolutePath, 'utf8');
        } else {
          snapshot[relativePath] = '<其他>';
        }
      }
    };
    walk(root);
    return snapshot;
  };

  return {
    root,
    path(relativePath = '') {
      return resolveInside(relativePath);
    },
    write(relativePath, content) {
      const absolutePath = resolveInside(relativePath);
      mkdirSync(dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, content, 'utf8');
    },
    read(relativePath) {
      return readFileSync(resolveInside(relativePath), 'utf8');
    },
    exists(relativePath) {
      return existsSync(resolveInside(relativePath));
    },
    snapshot() {
      return makeSnapshot();
    },
    run(args, options = {}) {
      const cwd = resolveInside(options.cwd ?? '');
      const env = { ...process.env, NO_COLOR: '1', ...options.env };
      if (options.home !== undefined) {
        // CLI 用 os.homedir() 解析 --global；隔离 HOME 与 USERPROFILE，
        // 避免测试写入真实用户主目录，并覆盖 Windows 与 POSIX 的取值来源。
        const home = resolveInside(options.home);
        mkdirSync(home, { recursive: true });
        env.HOME = home;
        env.USERPROFILE = home;
      }
      // 用临时文件而不是管道收集 stdout/stderr：在某些受限环境（例如代理沙箱）中，
      // 子进程的管道 stdio 会被拒绝，而文件描述符在所有平台与 Node 20+ 上都可用。
      const captureDir = mkdtempSync(join(tmpdir(), 'acu-cli-stdio-'));
      const stdoutPath = join(captureDir, 'stdout.txt');
      const stderrPath = join(captureDir, 'stderr.txt');
      const inputPath = join(captureDir, 'stdin.txt');
      /** @type {number[]} */
      const openedFds = [];
      try {
        /** @type {(number | 'ignore')[]} */
        const stdio = ['ignore', openSync(stdoutPath, 'w'), openSync(stderrPath, 'w')];
        openedFds.push(stdio[1], stdio[2]);
        if (options.input !== undefined) {
          writeFileSync(inputPath, options.input, 'utf8');
          const inputFd = openSync(inputPath, 'r');
          openedFds.push(inputFd);
          stdio[0] = inputFd;
        }
        const result = spawnSync(
          process.execPath,
          [...(options.nodeArgs ?? []), BUILT_CLI, ...args],
          {
            cwd,
            env,
            stdio,
            timeout: options.timeoutMs ?? 30_000,
            windowsHide: true,
          },
        );
        for (const fd of openedFds) {
          closeSync(fd);
        }
        openedFds.length = 0;
        const stdout = readFileSync(stdoutPath, 'utf8');
        const stderr = readFileSync(stderrPath, 'utf8');
        if (result.error !== undefined) {
          throw new Error(
            `运行构建产物 CLI 失败：${result.error.message}\nstdout: ${stdout}\nstderr: ${stderr}`,
          );
        }
        return { status: result.status, stdout, stderr };
      } finally {
        for (const fd of openedFds) {
          try {
            closeSync(fd);
          } catch {
            // 已关闭的文件描述符无需再处理。
          }
        }
        rmSync(captureDir, { recursive: true, force: true });
      }
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
