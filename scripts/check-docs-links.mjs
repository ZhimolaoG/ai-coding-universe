// 离线检查 site/ 的站内链接与 VitePress 导航配置；失效链接以非零退出码失败。
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectConfigLinks, findBrokenLinks, linkResolves } from './docs-links.mjs';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteDirectory = join(repositoryRoot, 'site');
const configFile = join(siteDirectory, '.vitepress', 'config.mjs');

if (!existsSync(siteDirectory) || !existsSync(configFile)) {
  process.stderr.write('未找到 site/ 或 site/.vitepress/config.mjs，无法检查文档站链接。\n');
  process.exitCode = 1;
} else {
  const brokenMarkdown = findBrokenLinks(siteDirectory);
  const configLinks = await collectConfigLinks(configFile);
  const brokenConfig = configLinks.filter((link) => !linkResolves(siteDirectory, link));

  if (brokenMarkdown.length > 0 || brokenConfig.length > 0) {
    process.stderr.write('文档站站内链接检查失败：\n');
    for (const link of brokenMarkdown) {
      process.stderr.write(`  site/${link.file}:${link.line} -> ${link.target}\n`);
    }
    for (const link of brokenConfig) {
      process.stderr.write(`  site/.vitepress/config.mjs 导航 -> ${link}\n`);
    }
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `文档站站内链接检查通过：Markdown 链接与 ${configLinks.length} 条导航链接均可解析。\n`,
    );
  }
}
