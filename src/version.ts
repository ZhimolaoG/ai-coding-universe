import { readFileSync } from 'node:fs';

interface PackageManifest {
  readonly version?: unknown;
}

/**
 * 从发布包自带的 package.json 读取版本号，避免在源码里再维护一份会漂移的常量。
 * dist/cli.js 与 package.json 的相对位置在构建后保持不变。
 */
export function readVersion(): string {
  const manifestUrl = new URL('../package.json', import.meta.url);
  const manifest: unknown = JSON.parse(readFileSync(manifestUrl, 'utf8'));
  if (typeof manifest === 'object' && manifest !== null) {
    const { version } = manifest as PackageManifest;
    if (typeof version === 'string' && version.length > 0) {
      return version;
    }
  }
  throw new Error('无法从 package.json 读取版本号');
}
