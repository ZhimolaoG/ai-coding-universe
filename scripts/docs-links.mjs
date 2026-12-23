// 零依赖的文档站站内链接辅助：供测试与 scripts/check-docs-links.mjs 共用。
// 只读取 site/ 下的 Markdown 与 VitePress 配置，不访问网络。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const IGNORED_DIRECTORIES = new Set(['.vitepress', 'node_modules', 'dist', 'cache', 'public', 'examples']);
const EXTERNAL_LINK_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu;
const MARKDOWN_LINK_PATTERN = /!?\[[^\]\n]*\]\(([^)\n]+)\)/gu;

/** 递归列出需要检查的 Markdown 页面（跳过 VitePress 内部目录、示例产物与静态资源）。 */
export function listMarkdownPages(siteDirectory) {
  const pages = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) {
          walk(absolutePath);
        }
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        pages.push(absolutePath);
      }
    }
  };
  walk(siteDirectory);
  return pages.sort();
}

/** 去掉围栏代码块、行内代码与 HTML 注释，避免把示例中的链接文本当成真实链接。 */
function stripCode(source) {
  const kept = [];
  let fence = null;
  let inComment = false;
  for (const line of source.split(/\r?\n/u)) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/u.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1][0];
      if (fence === null) {
        fence = marker;
      } else if (fence === marker) {
        fence = null;
      }
      kept.push('');
      continue;
    }
    if (fence !== null) {
      kept.push('');
      continue;
    }
    let visible = '';
    let index = 0;
    while (index < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', index);
        if (end === -1) {
          index = line.length;
        } else {
          inComment = false;
          index = end + 3;
        }
        continue;
      }
      if (line.startsWith('<!--', index)) {
        inComment = true;
        index += 4;
        continue;
      }
      if (line[index] === '`') {
        const end = line.indexOf('`', index + 1);
        if (end === -1) {
          visible += line.slice(index);
          break;
        }
        visible += ' ';
        index = end + 1;
        continue;
      }
      visible += line[index];
      index += 1;
    }
    kept.push(visible);
  }
  return kept;
}

/** 把 Markdown 链接括注里的内容转成可解析路径；非站内链接返回 null。 */
function parseTarget(rawTarget) {
  let value = rawTarget.trim();
  if (value.startsWith('<')) {
    const end = value.indexOf('>');
    value = end === -1 ? value.slice(1) : value.slice(1, end);
  } else {
    value = value.split(/\s+/u)[0] ?? '';
  }
  if (value.length === 0 || value.startsWith('#')) {
    return null;
  }
  if (EXTERNAL_LINK_PATTERN.test(value)) {
    return null;
  }
  value = value.split(/[?#]/u)[0] ?? '';
  if (value.length === 0) {
    return null;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 判断一条站内链接是否指向存在的页面或资源。
 * `fromFile` 给出相对链接的所属文件；省略时按站内根路径（例如导航链接）解析。
 */
export function linkResolves(siteDirectory, rawLink, fromFile) {
  let target = rawLink.trim();
  if (target.length === 0 || target.startsWith('#')) {
    return true;
  }
  target = target.split(/[?#]/u)[0] ?? '';
  if (target.length === 0) {
    return true;
  }
  try {
    target = decodeURIComponent(target);
  } catch {
    // 保留原样继续检查。
  }
  const absolute = target.startsWith('/')
    ? resolve(siteDirectory, ...target.slice(1).split('/'))
    : resolve(fromFile === undefined ? siteDirectory : dirname(fromFile), target);
  const publicCandidate = relative(resolve(siteDirectory, 'public'), absolute).startsWith('..')
    ? null
    : absolute;

  if (existsSync(absolute)) {
    try {
      if (statSync(absolute).isFile()) {
        return true;
      }
    } catch {
      // 无法访问时继续尝试扩展名与索引页。
    }
  }
  const candidates = [absolute, `${absolute}.md`, `${absolute}.html`, `${absolute}.mdx`];
  if (!extname(absolute) || absolute.endsWith('/') || existsSync(absolute)) {
    candidates.push(join(absolute, 'index.md'));
  }
  if (publicCandidate !== null) {
    candidates.push(join(siteDirectory, 'public', relative(siteDirectory, absolute)));
  }
  return candidates.some((candidate) => {
    try {
      return existsSync(candidate) && statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
}

/** 提取 Markdown 正文中的链接（含 hero 等 frontmatter 中的 `link:` 字段）。 */
export function collectMarkdownLinks(siteDirectory) {
  const links = [];
  for (const file of listMarkdownPages(siteDirectory)) {
    const source = readFileSync(file, 'utf8');
    const relativeFile = relative(siteDirectory, file).split(sep).join('/');

    // frontmatter 中的站内页面链接（首页 hero 按钮等）。
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(source);
    if (frontmatter !== null) {
      const lines = source.split(/\r?\n/u);
      const endLine = lines.indexOf('---', 1);
      for (let index = 1; index < endLine; index += 1) {
        const match = /^\s*link:\s*['"]?([^'"\s]+)['"]?\s*$/u.exec(lines[index] ?? '');
        if (match?.[1] === undefined) {
          continue;
        }
        const target = parseTarget(match[1]);
        if (target !== null) {
          links.push({ file: relativeFile, line: index + 1, target });
        }
      }
    }

    const visibleLines = stripCode(source);
    for (let index = 0; index < visibleLines.length; index += 1) {
      const line = visibleLines[index] ?? '';
      for (const match of line.matchAll(MARKDOWN_LINK_PATTERN)) {
        const rawTarget = match[1];
        if (rawTarget === undefined) {
          continue;
        }
        const target = parseTarget(rawTarget);
        if (target !== null) {
          links.push({ file: relativeFile, line: index + 1, target });
        }
      }
    }
  }
  return links;
}

/** 返回所有无法解析到文件的站内链接；外部链接不检查。 */
export function findBrokenLinks(siteDirectory) {
  return collectMarkdownLinks(siteDirectory).filter(
    (link) => !linkResolves(siteDirectory, link.target, join(siteDirectory, ...link.file.split('/'))),
  );
}

/** 读取 VitePress 配置，收集 nav 与 sidebar 中声明的站内链接（已去重）。 */
export async function collectConfigLinks(configFile) {
  const imported = await import(`${pathToFileURL(configFile).href}?t=${Date.now()}`);
  let config = imported.default;
  if (typeof config === 'function') {
    config = await config({ command: 'build', mode: 'production' });
  }
  if (config === null || typeof config !== 'object') {
    return [];
  }
  const links = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (value === null || typeof value !== 'object') {
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === 'link' && typeof child === 'string' && child.startsWith('/')) {
        links.add(child);
      } else {
        visit(child);
      }
    }
  };
  visit(config.themeConfig?.nav);
  visit(config.themeConfig?.sidebar);
  for (const locale of Object.values(config.locales ?? {})) {
    if (locale !== null && typeof locale === 'object') {
      visit(locale.themeConfig?.nav);
      visit(locale.themeConfig?.sidebar);
    }
  }
  return [...links];
}
