# 设计：bootstrap-acu-workflow

本文件说明如何满足本次变更的规范增量。行为的最终依据是 `specs/` 下的需求；若有冲突，以规范为准。

## 1. 设计原则

- **文件即状态**：工作流的全部状态都在仓库内的 Markdown、YAML 与目录结构中；不引入数据库、服务端或会话内隐藏状态。任何新会话读取文件即可继续。
- **技能负责判断与对话，CLI 负责确定性操作**：技能是写给 Agent 的中文作业指导书；校验、状态统计、规范合并与归档由 `acu` CLI 完成。
- **零第三方运行时依赖**：发布包只依赖 Node.js 20+ 内置模块；第三方库只在开发/构建期使用并被打包进 `dist/`。
- **默认安全**：不覆盖用户正文、不提交无关文件、不强制推送、不在未经确认时进入下一阶段。
- **单一规范来源**：每条需求只在主规格或当前变更的增量中出现；归档是唯一允许改变主规格的动作。

## 2. 仓库结构

```text
ai-coding-universe/
├─ skills/
│  ├─ acu-init/SKILL.md
│  ├─ acu-discuss/SKILL.md
│  ├─ acu-spec/SKILL.md
│  ├─ acu-prototype/SKILL.md
│  ├─ acu-tasks/SKILL.md
│  ├─ acu-implement/SKILL.md
│  ├─ acu-review/SKILL.md
│  ├─ acu-commit/SKILL.md
│  ├─ acu-push/SKILL.md
│  └─ acu-help/SKILL.md
├─ src/
│  ├─ cli.ts
│  ├─ commands/          # init/update/validate/status/archive
│  └─ core/              # 解析、校验、合并、安装映射
├─ tests/
├─ site/                 # VitePress 中文文档站
├─ docs/adr/             # 本项目的架构决定
├─ acu/                  # 本项目自己使用 ACU 的工作流产物（dogfooding）
├─ AGENTS.md
├─ GLOSSARY.md
├─ package.json
└─ LICENSE
```

每个技能目录可以有自己的 `references/` 存放模板与检查表；技能正文只引用本技能目录内的文件。技能之间不直接 import，也不依赖仓库外未安装的技能。CLI 通过 `import.meta.url` 定位随包发布的 `skills/`。

`package.json` 关键内容：`name: ai-coding-universe`、`version: 0.1.0`、`type: module`、`engines.node: ">=20"`、`bin: { "acu": "./dist/cli.js" }`、`dependencies: {}`。`files` 至少包含 `dist`、`skills`、`README.md`、`LICENSE`；测试、文档站源码与仓库自身的 `acu/` 不进入 npm 包。

构建使用 TypeScript + tsup（或等价 bundler）把 CLI 与 YAML 解析代码打包到 `dist/`，`dist/cli.js` 以 `#!/usr/bin/env node` 开头。YAML 解析使用 `yaml` 库在构建时内联，保留其许可证声明；npm 包不声明运行时依赖。

## 3. 技能设计

### 3.1 入口与职责

| 技能 | 中文名 | 主要输入 | 产物 / 动作 | 确认后建议下一步 |
|---|---|---|---|---|
| `acu-init` | 初始化 | 仓库事实、用户回答 | `acu/config.yaml`、`acu/constitution.md` | `/acu-discuss` |
| `acu-discuss` | 需求讨论 | 用户想法、已有文档 | `proposal.md`（含规模与流程） | `/acu-spec`、`/acu-implement`（小改动）或 `/acu-prototype` |
| `acu-spec` | 规范设计 | 提案、术语、ADR、主规格 | 规范增量与 `design.md` | `/acu-tasks` |
| `acu-prototype` | 验证原型 | 待验证问题、已有规范/设计 | `prototype/` 与 `prototype/NOTES.md`，结论回写 | `/acu-spec`、`/acu-tasks` 或 `/acu-discuss` |
| `acu-tasks` | 任务清单 | 规范增量、设计 | `tasks.md` | `/acu-implement` |
| `acu-implement` | 实现 | 任务清单（小改动为提案） | 代码/测试、更新 `tasks.md` | `/acu-review` |
| `acu-review` | 审核 | 规范、设计、任务、改动差异 | `review.md` | `/acu-commit`（通过后） |
| `acu-commit` | 提交 | 通过的审核、任务状态 | 合并主规格、归档、本地提交 | `/acu-push`（可选） |
| `acu-push` | 推送 | 已提交的分支与远程 | 推送远程（不创建 PR/MR） | 无 |
| `acu-help` | 帮助 | 仓库状态 | 只读建议 | 无 |

每个 `SKILL.md` 的正文顺序固定为：适用条件 → 必读文件 → 步骤 → 产物模板或引用 → 阶段闸门摘要。末尾必须让 Agent 展示“完成了什么、关键决定、待确认、下一阶段建议”，然后停止等待用户。所有技能只从磁盘读取当前状态，不假设上一阶段仍在同一会话。

### 3.2 Frontmatter 与调用策略

```yaml
---
name: acu-init
description: "【仅用户显式调用】ACU 初始化：探测项目并确认技术栈、检查命令与原则，写入 acu/config.yaml 和 acu/constitution.md。"
disable-model-invocation: true
license: MIT
---
```

- 十个入口都设置 `disable-model-invocation: true`，并在 `description` 与正文中写明仅用户显式 `/acu-<name>` 调用。
- `disable-model-invocation` 不是 Agent Skills 标准字段；它只在支持它的平台被强制执行。安装文档明确说明这是最佳努力，不支持该字段的平台依靠正文约束。
- 正文目标不超过 500 行；模板与长检查表放 `references/`，例如 `references/proposal-template.md`、`references/review-checklist.md`。

### 3.3 与 CLI 的调用约定

技能中需要状态、校验、归档时，先尝试 `acu`，不存在时用：

```bash
npx --yes ai-coding-universe status
npx --yes ai-coding-universe validate
npx --yes ai-coding-universe archive <change-id>
```

若 CLI 不可用，技能按本设计和规范手工读取 Markdown 并说明没有运行自动校验。CLI 不负责对话与判断，也不调用模型。

### 3.4 各技能的关键约束

- `acu-init`：先扫描 `package.json`、锁文件、`pyproject.toml`、`Cargo.toml` 等可见事实，再向用户确认；写入前展示将写入的内容。已有配置时只做增量更新。
- `acu-discuss`：采用设计树逐轮提问（当前 frontier 全部编号问题 + 推荐答案）；提问阶段不改代码或规范；结束时写提案并等确认。创建变更时记录 `基线提交`（`git rev-parse HEAD` 或“无”），并警告已存在的未提交改动。
- `acu-spec`：先读提案、`GLOSSARY.md`、相关 ADR 和现有主规格；按能力拆增量；`design.md` 写明模块边界、接口、数据流、测试接缝、备选方案与风险；只把可验证行为写进规范。
- `acu-prototype`：先列出要回答的问题；原型只改 `prototype/`，不改产品源码、依赖与构建；`prototype/NOTES.md` 记录问题、操作步骤、观察与结论；结论需要回写。
- `acu-tasks`：每项目标一个可独立验证的垂直切片；依赖只能指向更小编号；任务要覆盖每条活跃增量需求。
- `acu-implement`：按 T1→Tn 顺序执行，验证失败不得勾选；不自动提交；遇到规范冲突停下。
- `acu-review`：可以按当前平台的子代理能力并行跑两个审查视角，否则顺序执行；不论哪种方式，报告都要包含两个视角的结论。
- `acu-commit`：调用 `acu archive` 后才暂存提交；打印将暂存文件清单并等用户确认；提交说明全中文。
- `acu-push`：只调用普通 `git push`；不调用任何 PR/MR 创建命令。
- `acu-help`：只读 `acu status` 与文件，不写文件。

## 4. 产物语法

### 4.1 变更标识与提案

变更标识规则：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，最长 64 字符；在 `changes/` 与 `archive/` 中唯一。提案开头使用一行一个的字段，CLI 解析这些模式：

```markdown
- 变更 ID：bootstrap-acu-workflow
- 规模：大
- 适用流程：需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交
- 跳过阶段：无
- 基线提交：无
```

规模只能是 `小`、`中`、`大`。`适用流程` 的文字用于展示与校验；CLI 至少校验它存在、`跳过阶段` 存在。`基线提交` 为 Git SHA 或 `无`。提案正文还必须有背景、目标、预期结果、范围、约束等章节标题，`validate` 检查存在性即可。

### 4.2 需求块

需求解析器把以下内容识别为一个需求块：

- 起始行为 `### ` 后接 `REQ-[A-Z][A-Z0-9]*-\d{3}` 再接一个空格与标题；
- 需求块结束于下一个一级、二级或三级标题，或文件结束；
- 块内必须出现 `#### 验收场景` 小节；该小节至少有一个列表项同时包含“假如”与“那么”。“假如……，当……，那么……”是推荐写法，也接受自然的“假如……，那么……”简写；
- 需求正文必须包含“必须”“应该”或“可以”中的至少一个。

需求编号中的 AREA 与能力目录不强制绑定，但同一编号必须在全仓库中全局唯一，修改时保留原编号。主规格与增量中的需求块用同一个解析函数。

### 4.3 规范增量

增量文件的一级标题为 `# <能力中文名> 规范增量`。其下只能出现以下二级小节：

- `## 新增需求`
- `## 修改需求`
- `## 删除需求`

每个小节包含若干需求块。解析结果 `{added, modified, removed}`；同一个编号在一个文件中只能出现一次（跨小节也不行）。`修改需求` 必须是完整的替换全文；`删除需求` 只需标题，正文被忽略。所有增量文件读取后得到变更对主规格的操作集合。

合并算法：

1. 读 `acu/specs/<capability>/spec.md`（不存在视为空）；
2. 对新能力的 `新增需求` 建立新主规格；对已有能力先解析出所有需求块；
3. 校验每个操作的编号存在/不存在约束；
4. 在内存中生成新主规格：保留已有顺序，`修改` 原位替换，`删除` 移除，`新增` 按增量顺序追加；
5. 全部文件验证通过后，用“临时文件 + rename”写入每个受影响的主规格；若任一步失败，恢复原始字节；
6. 最后用 rename 把变更目录移动到 `acu/archive/<change-id>/`；若移动失败，恢复主规格文件。

新主规格的标题取增量 H1 去掉末尾“ 规范增量”。已存在则保留原标题。主规格不保留增量操作小节。

### 4.4 任务清单

任务行语法：`- [ ] **T<N>** 描述` 或 `- [x] **T<N>** 描述`。每个任务下必须有三个子项：

```markdown
  - 对应需求：REQ-ART-001、REQ-ART-002
  - 依赖：T1、T2
  - 验证：可运行命令或人工可核对的步骤
```

解析规则：`T<N>` 为正整数；任务编号不可重复；每条 `对应需求` 拆出的 ID 必须存在于该变更的规范增量中（删除的需求不可引用）；依赖只能是编号更小的已存在任务；因此依赖图天然无环。任务编号的排序决定依赖顺序，但编号大的任务不能依赖编号更大的任务。`validate` 还检查所有活跃新增/修改需求至少被某任务引用（若有 `tasks.md`）。

### 4.5 审核报告

`review.md` 顶部是一级标题，之后立即出现一行：

```markdown
- 结论：通过
```

或 `- 结论：阻塞`。必须包含二级标题 `## 规范轴`、`## 质量轴`、`## 自动检查`、`## 阻塞项`、`## 建议项`。`## 阻塞项` 下写 `无` 或阻塞项列表；`## 建议项` 下写 `无` 或建议列表。解析器读到“通过”且阻塞项不是“无”时报告错误。自动检查部分必须写出运行的命令与结果（或说明未配置）。

复审时覆盖 `review.md` 为最新一次报告；归档读取的就是当前文件中的结论。

### 4.6 `config.yaml`

```yaml
version: 1
language: zh-CN
project:
  name: ai-coding-universe
  summary: 一套中文优先、跨 Agent 平台的 AI 编程工作流。
checks:
  test: npm test
  typecheck: npm run typecheck
  lint: npm run lint
  build: npm run build
conventions:
  - 所有文档使用中文
```

`version` 必须为整数 1；`language` 为非空字符串；`project.name` 与 `project.summary` 非空；`checks` 的四个键都可缺省，存在时必须是非空字符串；`conventions` 若存在必须为字符串数组。CLI 用 `yaml` 的解析结果做校验，不向用户输出英文异常原文，而是转成中文错误。

## 5. CLI 设计

### 5.1 命令与退出码

```text
acu init [--agent <id>]... [--global] [--link] [--yes]
acu update [--agent <id>]... [--global]
acu validate [--change <change-id>] [--json]
acu status [--change <change-id>] [--json]
acu archive <change-id> [--json]
acu help | --help
acu --version
```

退出码：0 成功；1 校验失败或操作被拒绝；2 用法错误。所有命令默认把中文写到 stdout；错误写 stderr。`--json` 时 stdout 只有一个合法 JSON 文档，不夹日志。

`validate` 检查所有活跃变更（或 `--change` 指定变更），顺序为 config → proposal → spec deltas → tasks → review（若存在）。每个问题包含变更 ID、文件相对路径、行号（可得时）、稳定错误码与中文说明。没有活跃变更也可对 config 做校验并成功。`validate` 不要求阶段完整：处于早期阶段的变更缺少后续文件是正常的；它校验已存在文件的结构与一致性。`archive` 才执行完成前置检查。

`status` 从文件推断阶段并给出建议，不写文件。阶段推断优先级：无配置 → 需 `/acu-init`；存在待做规范（流程含 spec 且无增量）→ 建议 `/acu-spec`；流程含 tasks 且无 tasks.md → `/acu-tasks`；有任务未完成 → `/acu-implement`；无审核或结论阻塞 → `/acu-review`；审核通过 → `/acu-commit`。小改动流程在提案后建议 `/acu-implement`，实现完成后由用户运行 `/acu-review`。`--json` 示例字段：`{ version: 1, changes: [{ id, title, size, stage, tasks: { done, total } | null }] }`。

`archive` 检查：存在活跃变更；`review.md` 结论通过；若流程含任务，必须存在 tasks.md 且全部 `[x]`；对每个增量做合并预检；然后按 4.3 执行。归档成功后打印合并了哪些能力、移动到哪里。若 `acu/archive/<id>` 已存在则拒绝。

### 5.2 状态与职责边界

`src/core/` 暴露不依赖 CLI 参数的纯函数：解析 proposal、解析 requirement、解析 tasks、合并 delta、计算 status。`src/commands/` 只处理参数、文件系统、终端输出与退出码。测试优先在命令 API 的最高接缝（临时目录里调用 CLI 入口或导出 execute 函数）做端到端断言，核心解析函数再做单元测试。不得把判断逻辑复制进技能文本之外的第二份数据。

CLI 不调用模型、不访问网络。使用 `node:fs`、`node:path`、`node:child_process`（仅 git 状态查询）等内置模块。读 Git 只调用 `git rev-parse`、`git status --porcelain` 这类只读命令；`/acu-commit` 与 `/acu-push` 的 git 操作由技能在用户确认后执行，也可由设计内约定的 CLI 子命令辅助，但不得自动运行。

## 6. 安装与平台目录

### 6.1 平台映射

安装器内置以下映射（项目级目录相对项目根，用户级目录相对 `os.homedir()`）：

| id | 项目级目录 | 用户级目录 |
|---|---|---|
| `dsh` | `.agents/skills` | `.agents/skills` |
| `claude-code` | `.claude/skills` | `.claude/skills` |
| `codex` | `.agents/skills` | `.agents/skills` |
| `cursor` | `.agents/skills` | `.agents/skills` |
| `github-copilot` | `.github/skills` | `.copilot/skills` |
| `gemini-cli` | `.agents/skills` | `.agents/skills` |
| `opencode` | `.agents/skills` | `.agents/skills` |

同一个目标目录被多个平台共享时只写一次。用户级目录使用 `~/.agents/skills` 等路径（DSH 的 `<agentsHome>/skills` 与默认 `~/.agents` 一致）。默认复制，`--link` 才尝试符号链接；Windows 上不默认链接。

### 6.2 `init` 写入流程

1. 解析参数与当前目录，计算所选平台的去重目标目录；没有 `--agent` 且为 TTY 时用中文交互选择（可选“全部”），非 TTY 且无 `--agent` 则退出 2。`--yes` 只跳过“是否继续”的确认，不代替缺少的必填参数。
2. 把每个 `skills/acu-*` 目录从包内复制到目标目录下的 `acu-*`。若已存在同名 ACU 技能，覆盖（这些目录是 ACU 管理的）；若同名位置有非 ACU 管理的文件（例如没有 `name: acu-*` 的 `SKILL.md`），拒绝并提示。
3. `acu/config.yaml` 与 `acu/constitution.md` 由 `/acu-init` 生成；`init` 只确保 `acu/specs`、`acu/changes`、`acu/archive` 目录存在（空目录用 `.gitkeep` 保留），不写业务文件或配置内容。
4. 管理 `AGENTS.md` 中的受管区块；若选中的平台含 `claude-code` 或 `CLAUDE.md` 已存在，也写入同样的受管区块到 `CLAUDE.md`。受管区块必须用：

   ```html
   <!-- acu-workflow:start -->
   ## ACU 工作流
   ...
   <!-- acu-workflow:end -->
   ```

   已存在标记时替换标记之间的内容；不存在时在文件末尾追加。正文其余内容逐字节保持。`AGENTS.md` 不存在时创建它；`CLAUDE.md` 只在上述条件满足时创建/修改。
5. 不自动初始化 Git。提示下一步：“在 Agent 中运行 `/acu-init`”；同时告知已安装的平台与文件位置。

`init` 可重复运行：技能目录刷新、AGENTS 区块替换均为幂等；不会动 `acu/config.yaml`（若已存在）、`constitution.md`、`specs/`、`changes/`、`archive/`。

### 6.3 `update`

`update` 扫描当前作用域（项目或 `--global`）内的七个标准目录：凡是存在 `acu-*` 技能目录的位置，就把当前包内对应技能复制覆盖；跳过不存在的位置。含 `--agent` 时只处理该平台。AGENTS/CLAUDE 的受管区块按标记更新。它不读不写用户的 `acu/` 数据文件，不执行 `git init`，不发起网络请求。输出更新文件摘要并以 0 退出；没有找到任何已安装技能时提示并退出 1。

## 7. 安全、兼容性与失败处理

- **冲突拒绝**：规范目标文件或归档目录冲突、review 未通过、任务未完成时，命令在写入任何文件前失败（或全部回滚）。
- **回滚**：规范合并先计算全部新内容并保存原字节，写失败时恢复；移动前再次确认目标不存在。
- **不覆盖用户内容**：`init` 只改受管技能目录与受管区块；配置、原则、规范、提案只由对应技能在用户确认后修改。
- **平台漂移**：安装目录映射来自各平台公开文档（2026-12-23 核对）；文档给出源链接与手动复制步骤。CLI 不承诺在测试环境未覆盖的平台上执行端到端验证。
- **无 CLI 回退**：技能手工完成校验/归档时明确告知“未运行 acu validate”；不得声称自动校验通过。
- **不联网**：CLI 与技能不访问网络；`npx` 的包下载发生在 CLI 之外。
- **Windows**：路径使用 `path.join`、`fileURLToPath`；默认复制，不依赖符号链接与管理员权限；测试覆盖 Windows 与 Linux。

## 8. 测试策略

使用 Vitest（或 Node 内置测试运行器 + 等价 TS 支持）作为开发依赖，临时目录由 `fs.mkdtemp` 创建并在结束后清理。最高接缝测试覆盖：

1. `skills-format`：遍历所有 `skills/acu-*/SKILL.md`，断言 frontmatter、名称目录一致、description 长度与中文字符、`disable-model-invocation: true`、主线技能存在。
2. `validate`：缺验收场景、非法需求编号重复、非法规模、tasks 依赖不存在/违反小编号/循环、未覆盖需求、review 结论缺失或“通过但仍有阻塞项”。
3. `archive`：新增、修改、删除三类合并；新增已存在/修改不存在时失败且主规格逐字节不变；成功时移动目录并保留增量；归档目录冲突拒绝。
4. `init`：每个平台目录映射；`--agent all` 创建三种目录；`--global` 指向临时 HOME；重复运行幂等；AGENTS.md 正文不变、区块不重复；非交互且无 `--agent` 退出 2；`--link` 分支（平台允许时）。
5. `update`：只更新技能与区块，`acu/changes` 中的文件逐字节保持不变。
6. `status`：不同阶段建议、2/5 任务进度、无活跃变更提示、`--json` 可解析。
7. 文档检查：站内链接检查（VitePress build 或专门脚本）、README 包含十个技能名。
8. Git 集成测试（检测到 git 时）：`--global` 与 init 不改 git 配置；归档不改 Git 历史；技能层提交约定用测试替身或手工 fixture 验证。

CI 在 `ubuntu-latest` 与 `windows-latest` 上用 Node 20 与当前 LTS 跑 `npm test`、`npm run typecheck`、`npm run lint`、`npm run build` 与文档站构建。每项失败阻断发布。

## 9. 文档与发布

文档站使用 VitePress，源码在 `site/`，nav 包含：快速开始、工作流总览、命令参考（十个技能）、产物格式、跨平台安装、完整示例走查、致谢。示例走查用一个虚构中等变更展示各阶段输入输出与确认点。构建产物部署到 GitHub Pages；`README.md` 在真正部署成功前只放占位链接或省略线上链接，发布后更新为实际 URL。

CI 工作流至少包括 `ci.yml`（push/PR，测试与构建）、`pages.yml`（main 上构建部署文档站）、发布脚本说明（npm publish 需用户凭据，通过 `npm publish` 或带 OIDC 的发布工作流执行）。`LICENSE` 为 MIT；致谢写明 Matt Pocock Skills、OpenSpec、GitHub Spec-Kit 的启发与链接。

## 10. 主要风险与取舍

| 风险 | 取舍 |
|---|---|
| YAML 解析增加打包复杂度 | 构建时内联 `yaml`，运行时依赖仍为零；保留许可证声明 |
| 用户平台目录变化 | 文档引用各平台公开文档，提供手动复制；不把七个平台全部写成永久保证 |
| 规范合并破坏主规格 | 预检全部增量、内存生成、写前备份、失败回滚，并加合并测试 |
| 流程过重 | 三档裁剪已写入需求与技能；小改动不走规范/任务阶段 |
| 模型不遵守“仅用户调用” | 在支持平台用 frontmatter 强制，其他平台在正文与文档中声明限制 |
| 文档声称已发布但实际未发 | README 的线上链接只在部署成功后更新（REQ-DOC-006） |
