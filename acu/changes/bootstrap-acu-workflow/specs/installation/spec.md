# 安装与平台兼容 规范增量

## 新增需求

### REQ-INS-001 一键安装入口

在项目根目录执行 `npx ai-coding-universe init` 必须能够完成 ACU 的项目内安装：把十个 `acu-*` 技能复制到所选 Agent 平台的标准技能目录，创建 `acu/` 目录骨架，写入 `AGENTS.md` 的 ACU 入口指引，并提示用户下一步在 Agent 中运行 `/acu-init`。没有指定目标平台时，必须在交互式终端询问；在非交互环境中没有 `--agent` 时必须报错退出。

#### 验收场景

- 假如在一个空目录运行 `npx ai-coding-universe init --agent dsh --yes`，那么 `.agents/skills/acu-init/SKILL.md` 等十个技能目录存在，`acu/` 存在，并提示下一步 `/acu-init`。
- 假如在非交互环境只运行 `npx ai-coding-universe init`，那么退出码非零并提示需要 `--agent`。

### REQ-INS-002 支持的平台与目录

安装器必须支持下列平台标识与标准目录。`--global` 时使用对应的用户级目录，否则使用项目级目录。CLI 可以合并写同一个共享目录，但不得漏装所选平台需要的目录。

| 平台标识 | 平台 | 项目级目录 | 用户级目录 |
|---|---|---|---|
| `dsh` | DeepSeek Harness | `.agents/skills/` | `~/.agents/skills/` |
| `claude-code` | Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| `codex` | Codex | `.agents/skills/` | `~/.agents/skills/` |
| `cursor` | Cursor | `.agents/skills/` | `~/.agents/skills/` |
| `github-copilot` | GitHub Copilot（VS Code / CLI） | `.github/skills/` | `~/.copilot/skills/` |
| `gemini-cli` | Gemini CLI | `.agents/skills/` | `~/.agents/skills/` |
| `opencode` | OpenCode | `.agents/skills/` | `~/.agents/skills/` |

#### 验收场景

- 假如选择 `--agent all`，那么 `.agents/skills/acu-*`、`.claude/skills/acu-*` 与 `.github/skills/acu-*` 都存在。
- 假如选择 `--agent claude-code --global`，那么技能被复制到用户主目录下的 `.claude/skills/acu-*`，而不是项目目录。

### REQ-INS-003 默认复制与跨平台路径

安装器必须默认使用文件复制而不是符号链接，以便在 Windows 上不需要额外权限也能工作。`--global` 必须使用当前用户主目录解析 `~`。路径处理必须使用跨平台 API；安装器必须能在 Windows、macOS 与 Linux 上使用 Node.js 20+ 运行。

#### 验收场景

- 假如在 Windows 上运行安装，那么安装后的技能文件是真实文件，不依赖符号链接或管理员权限。
- 假如在 `--global` 安装后检查用户级目标目录，那么技能直接位于该目录的 `acu-*` 子目录内。

### REQ-INS-004 安装不破坏用户内容

初始化不得覆盖现有的 `AGENTS.md` 或 `CLAUDE.md` 正文。它只能插入或原地更新由明确起始/结束标记包围的 ACU 指引区块；再次运行必须幂等，不产生重复区块。对非 ACU 管理的同名文件必须拒绝覆盖并给出提示。`/acu-init` 与 `acu update` 同样不得静默覆盖用户编辑的配置、规范、提案或任务清单。

#### 验收场景

- 假如 `AGENTS.md` 已有“项目说明”段落，运行 `init` 后原文仍在，ACU 指引位于一对标记之间。
- 假如连续运行两次 `init`，那么 `AGENTS.md` 中的 ACU 区块只存在一份，技能目录内容保持正常。

### REQ-INS-005 更新命令

`acu update` 必须把已安装的 ACU 技能与 AGENTS 指引区块更新为当前 CLI 内置版本，同时保留用户的 `acu/config.yaml`、`acu/constitution.md`、`acu/specs/`、`acu/changes/`、`acu/archive/` 以及其内容不做改动（除非用户另行调用相关技能）。它必须幂等，并报告更新了哪些文件。

#### 验收场景

- 假如用户已有一个活跃变更，当运行 `acu update` 后，那么该变更的所有文件逐字节不变，而技能目录更新到当前版本。

### REQ-INS-006 与 npx skills 安装器兼容

仓库必须以 `skills/acu-<name>/SKILL.md` 的布局发布，使 `npx skills add <owner>/<repo>` 能发现全部技能；文档必须提供该替代安装方式及支持的平台说明。使用该方式安装后不需要任何私有插件清单或额外构建产物即可被平台发现。

#### 验收场景

- 假如用 `npx skills add` 安装到 Claude Code，那么 `.claude/skills/acu-*` 下可直接看到 `SKILL.md`。
- 假如直接复制仓库的任意 `skills/acu-*` 目录到 `.agents/skills/`，那么该技能仍能被 Agent 平台发现。

### REQ-INS-007 其他平台与不支持场景的说明

文档必须给出“支持所有 Agent 平台”的边界：符合 Agent Skills 标准并可读取 `SKILL.md` 的平台可以通过手动复制安装；不支持的平台或安装目录有变化时，文档要给出可执行的替代说明，而不是承诺自动安装。

#### 验收场景

- 假如用户的平台不在七个内置平台中，那么文档给出把 `skills/acu-*` 复制到该平台技能目录的通用步骤。
- 假如某平台的技能目录发生变化，那么安装说明应说明可手动复制，而不影响已写入的 ACU 产物。
