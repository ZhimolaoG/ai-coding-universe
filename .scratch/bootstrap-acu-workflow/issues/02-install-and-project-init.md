# 02: 一键安装与项目初始化

**What to build:** 新用户能在项目根目录运行 `npx ai-coding-universe init` 安装 ACU：把包内的 `acu-*` 技能复制到所选 Agent 平台的标准技能目录，创建 ACU 数据目录骨架，写入受管入口指引；之后在 Agent 中运行 `/acu-init`，通过对话确认技术栈、检查命令与约定，生成项目配置和项目原则。重复运行初始化和 `acu update` 不得破坏用户已有内容。

**Blocked by:** 01 — 可构建、可测试的 `acu` CLI 底座

**Status:** resolved
**Resolved in:** integration/acu-bootstrap @ a2ca2df（含 code review 修复）

- [x] 在空目录运行 `npx ai-coding-universe init --agent dsh --yes`，能安装包内全部 `acu-*` 技能，创建 ACU 数据目录，并在 `AGENTS.md` 写入受管区块后提示下一步 `/acu-init`。
- [x] `--agent all` 覆盖 DSH、Claude Code、Codex、Cursor、GitHub Copilot、Gemini CLI、OpenCode 的文档化技能目录；共享目录只写一次；`--global` 使用用户级目录；非交互且缺少 `--agent` 时以退出码 2 失败。
- [x] 默认以复制方式安装，`--link` 才尝试符号链接；Windows 上不要求管理员权限或符号链接。
- [x] 重复运行 `init` 和运行 `acu update` 都幂等：只刷新 ACU 管理的技能与受管区块，不改变用户的配置、原则、规范、提案、任务和归档；不覆盖非 ACU 管理的同名文件。
- [x] 受管 `AGENTS.md` 区块保留原文并只在起止标记之间更新；选择 Claude Code 或已存在 `CLAUDE.md` 时同样写入受管区块。
- [x] `/acu-init` 技能可见并只由用户显式调用：它询问技术栈、测试、类型检查、lint、构建命令与约定，写出合法的项目配置和项目原则；目录不是 Git 仓库时先询问是否 `git init`；不生成业务脚手架；再次运行进入更新模式。
- [x] `acu validate` 能检查项目配置的基本结构，对非法 YAML 或缺字段给出中文错误和非零退出码。
- [x] 所有已加入包内的 `acu-*` 技能通过技能契约检查：`name` 与目录一致、中文 `description`、设置 `disable-model-invocation: true`。
