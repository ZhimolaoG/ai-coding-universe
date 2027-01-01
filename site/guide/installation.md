# 跨平台安装指南

ACU 提供七个内置 Agent 平台的目录映射；同一套技能也可以手动复制到其它遵循 [Agent Skills](https://agentskills.io/) 标准、能读取 `SKILL.md` 的目录。

## 前置条件

- Node.js 20 或更高版本与 npm。
- 目标平台能发现 Agent Skills 技能目录（`<技能目录>/<技能名>/SKILL.md` 布局）。
- 在项目根目录执行项目级安装；`--global` 安装则不需要位于项目目录。

## 一条命令安装

```bash
npx ai-coding-universe init --agent dsh --yes
```

::: tip npm 包
`ai-coding-universe` 已发布到 npm：<https://www.npmjs.com/package/ai-coding-universe>。
:::

也可以使用 `--agent=claude-code` 这样的等号写法，或一次指定多个平台：

```bash
npx ai-coding-universe init --agent claude-code --agent codex --yes
npx ai-coding-universe init --agent claude-code,codex --yes
npx ai-coding-universe init --agent all --yes
```

## 选项

| 选项 | 行为 |
|---|---|
| `--agent <平台>` | 必填（交互式终端未提供时会询问）。取值为下表的平台标识，或 `all` 表示全部七个平台。可重复，也可用逗号分隔。非交互环境缺少它时以用法错误退出。 |
| `--global` | 安装到当前用户主目录下的用户级目录（见下表），不写当前项目的任何文件（不创建 `acu/` 数据目录，也不修改 `AGENTS.md` / `CLAUDE.md`）；之后在仓库里运行 `/acu-init` 会补齐目录骨架、`acu/agents/` 与 ACU 受管区块。 |
| `--copy` | 默认行为：把技能文件复制为真实文件，不依赖符号链接或管理员权限。 |
| `--link` | 改为尝试创建符号链接；平台或权限不允许时自动回退为复制，并在输出中提示。Windows 默认复制。 |
| `--yes` | 跳过“是否继续”的交互确认。它不代替缺少的 `--agent`。 |

`init` 的安装顺序与副作用：

1. 把十二个 `acu-*` 技能目录写入所选平台的标准技能目录；多个平台共享同一目录时只写一次。
2. 已存在的 ACU 同名技能目录会被刷新；如果同名位置不是 ACU 管理的技能（例如 `SKILL.md` 的 `name` 不以 `acu-` 开头或是普通文件），安装会在写入任何文件前拒绝并提示冲突。
3. 项目级安装会创建 `acu/specs`、`acu/changes`、`acu/archive` 目录骨架（空目录用 `.gitkeep` 保留）。
4. 项目级安装会写入 `AGENTS.md` 的受管入口指引区块；选择 `claude-code` 或已存在 `CLAUDE.md` 时也写入 `CLAUDE.md`。
5. 不初始化 Git，不生成 `acu/config.yaml`、`acu/constitution.md` 或 `acu/agents/` 约定层，不生成业务脚手架。完成后请在 Agent 中运行 `/acu-init`；它也会补齐项目级安装本来会创建的目录骨架与受管区块。使用 `--global` 的安装只写用户级技能目录，不写当前项目的任何文件；之后在仓库里运行 `/acu-init` 会补齐目录骨架、`acu/agents/` 与 ACU 受管区块。

受管区块使用以下标记，正文其余内容保持不变，重复运行不会出现重复区块：

```html
<!-- acu-workflow:start -->
## ACU 工作流
...
<!-- acu-workflow:end -->
```

### 更新已安装的技能

```bash
acu update
acu update --agent claude-code
acu update --global
```

`acu update` 只刷新当前作用域中已存在的 ACU 技能与受管入口指引，保留 `acu/config.yaml`、`acu/constitution.md`、`acu/changes/`、`acu/archive/` 的内容；遗留 `acu/specs/` 只读不动。命令可重复运行。带 `--agent` 时只处理指定平台。若没有找到任何已安装的 ACU 技能，它提示后以退出码 1 结束。

## 七个平台的目录映射

平台级位置相对项目根目录；用户级位置相对当前用户主目录（`~` 由当前系统用户的主目录解析）。表内“官方资料”指向各平台的公开文档。

| 平台标识 | 平台 | 项目级目录 | 用户级目录 | 官方资料 |
|---|---|---|---|---|
| `dsh` | DeepSeek Harness | `.agents/skills/` | `~/.agents/skills/` | [Agent Skills 标准](https://agentskills.io/) |
| `claude-code` | Claude Code | `.claude/skills/` | `~/.claude/skills/` | [Claude Code Skills](https://code.claude.com/docs/en/skills) |
| `codex` | Codex | `.agents/skills/` | `~/.agents/skills/` | [Codex Agent Skills](https://developers.openai.com/codex/skills) |
| `cursor` | Cursor | `.agents/skills/` | `~/.agents/skills/` | [Cursor Agent Skills](https://cursor.com/docs/skills) |
| `github-copilot` | GitHub Copilot（VS Code / CLI） | `.github/skills/` | `~/.copilot/skills/` | [GitHub Copilot：添加 Agent Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) |
| `gemini-cli` | Gemini CLI | `.agents/skills/` | `~/.agents/skills/` | [Gemini CLI Agent Skills](https://geminicli.com/docs/cli/skills/) |
| `opencode` | OpenCode | `.agents/skills/` | `~/.agents/skills/` | [OpenCode Skills](https://opencode.ai/docs/skills/) |

几个实际结果：

- `dsh`、`codex`、`cursor`、`gemini-cli`、`opencode` 在项目级与用户级都共享 `.agents/skills/`（用户级为 `~/.agents/skills/`），安装器会去重后只写一次。
- `--agent all` 在项目级写入三个目录：`.agents/skills/`、`.claude/skills/`、`.github/skills/`；在 `--global` 下写入 `~/.agents/skills/`、`~/.claude/skills/`、`~/.copilot/skills/`。
- `github-copilot` 的项目级目录与用户级目录不同：`.github/skills/` 与 `~/.copilot/skills/`。

核对时间：2026-12-23，依据各平台公开文档。平台目录可能随版本变化；如果发现变化，以平台官方文档为准，并用下面的手动复制方式安装。

## 替代方式一：`npx skills add`

仓库按开放 Agent Skills 布局发布技能：`skills/acu-<名称>/SKILL.md`，没有私有插件清单，也不需要额外构建产物即可被平台发现。因此也可以通过社区安装器安装：

```text
npx skills add <owner>/<repo>
```

把 `<owner>/<repo>` 换成承载本仓库的 GitHub 路径。使用时请注意：

- 这个安装器只负责发现并写入技能文件；它是否支持某个平台、写到哪个目录，由该工具自己的平台支持列表决定。
- 它不会创建 `acu/specs`、`acu/changes`、`acu/archive` 目录骨架，也不会写入 `AGENTS.md` / `CLAUDE.md` 的受管入口指引。这些内容会在 Agent 中运行 `/acu-init` 时补齐（它也会写入 ACU 受管区块）；也可以先运行 `acu init` 补齐骨架与指引。
- 安装后可在平台技能目录中直接看到 `acu-*/SKILL.md`；安装到 `claude-code` 时就是 `.claude/skills/acu-*/SKILL.md`。
- 不需要任何平台专属插件或 vendor manifest。

## 替代方式二：手动复制

任意一个技能目录都可以单独复制；把仓库的 `skills/acu-*`（全部十二个技能）复制到目标平台的技能目录即可。复制后的目录结构必须是 `<技能目录>/acu-init/SKILL.md` 这样，`references/` 目录也要一起复制。

macOS / Linux：

```bash
mkdir -p .agents/skills
cp -R /path/to/ai-coding-universe/skills/acu-* .agents/skills/
```

Windows PowerShell：

```powershell
New-Item -ItemType Directory -Force .agents\skills | Out-Null
Copy-Item -Recurse -Force .\path\to\ai-coding-universe\skills\acu-* .agents\skills\
```

- 手动复制只安装技能文件，不会创建 `acu/` 目录或受管入口指引；`acu/` 目录、配置、约定层、骨架与受管区块会在 Agent 中运行 `/acu-init` 后生成。
- 目标平台有用户级目录时，把文件复制到上表对应的“用户级目录”即可。
- 若平台不在七个内置平台中：找到该平台用于发现 `SKILL.md` 的技能目录，把 `skills/acu-*` 复制进去。ACU 的产物（`acu/` 下的配置、规范、提案、任务）与技能安装路径无关，换平台或改变技能目录不需要迁移它们。
- 如果某平台的默认技能目录发生变化，旧安装仍可手动迁移：把 `acu-*` 目录复制到新目录并重启 Agent 会话；已写入的 ACU 数据不受影响。`acu update` 只会刷新七个内置平台目录中的已安装技能。

## 平台兼容边界

- **Agent Skills 标准**：每个技能是带 YAML frontmatter 的 `SKILL.md` 目录，`name` 与目录同名，`description` 为中文。支持该标准并能读取技能目录的平台都可以手动复制使用。
- **`disable-model-invocation` 是最佳努力**：它不是 Agent Skills 标准的必选字段。支持它的平台（例如 Cursor）会强制技能仅供用户显式调用；不识别该字段的平台依靠技能正文“仅由用户显式调用”的约束。无论哪个平台，ACU 都要求你显式调用 `/acu-*`，Agent 不得自动推进。
- **不承诺未验证的平台**：七个内置目录映射来自各平台公开文档的核对与安装测试；安装器不会为未知平台猜测目录。其它平台请用手动复制，并查阅该平台官方文档。
- **不锁定平台内部机制**：技能正文不依赖任何平台专属 API 或插件清单；`acu` CLI 只读写仓库文件与只读 Git 查询，不调用模型、不访问网络。

## 官方资料

- [Agent Skills 开放标准](https://agentskills.io/)
- [Claude Code：Skills](https://code.claude.com/docs/en/skills)
- [Codex：Agent Skills](https://developers.openai.com/codex/skills)
- [Cursor：Agent Skills](https://cursor.com/docs/skills)
- [GitHub Copilot：Adding agent skills for GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills)
- [Gemini CLI：Agent Skills](https://geminicli.com/docs/cli/skills/)
- [OpenCode：Skills](https://opencode.ai/docs/skills/)

安装完成后，继续[快速开始](./quick-start.md)；想先看产物如何流转，可以读[完整示例走查](./example.md)。
