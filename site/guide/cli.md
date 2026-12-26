# CLI 参考

`acu` 是 ACU 的轻量命令行工具，负责确定性的安装、更新、校验、状态与归档。它**不调用模型、不访问网络**，没有第三方运行时依赖，要求 Node.js 20+。技能中需要这些操作时先解析项目本地 CLI：根 `package.json` 的 `bin` 中 `acu` 入口（ai-coding-universe 自身是 `node ./dist/cli.js <子命令>`）或 `node_modules/.bin/acu`；只有本地入口不存在时才改用 `npx --yes ai-coding-universe <命令>`。不要只检查 `acu` 是否在 PATH 中。

```text
acu <命令> [选项]
acu --help
acu --version
```

| 子命令 | 作用 |
|---|---|
| `acu init` | 安装 ACU 技能、创建数据目录并写入受管入口指引 |
| `acu update` | 更新已安装的 ACU 技能与受管入口指引 |
| `acu validate` | 校验 ACU 配置、变更提案、诊断记录、规范增量、任务与审核报告 |
| `acu status` | 查看活跃变更、任务进度、迁移需求与下一步建议 |
| `acu verification --change <change-id>` | 只读输出任务完成、当前验证通过、迁移需求、证据与验证阻断的版本化状态 |
| `acu verify --change <change-id> --item <V#>` | 真实执行工具执行验证项的命令并保存可过期的执行记录 |
| `acu check-decision --change <change-id> --candidate <candidate-id> --decision <register\|not-applicable> --confirm` | 记录用户明确确认的检查登记或不适用决定；只有登记才差量修改配置 |
| `acu review-archive --change <change-id>` | 开始新一轮审核前把当前完整审核报告原样归档到 `review-history/`，不覆盖已有历史 |
| `acu reopen --change <change-id> --task <T#> --reason <text>` | 依据最新审核重开被质疑的不实任务及其已完成下游任务，追加原因与关联审核记录 |
| `acu archive <change-id>` | 归档审核通过的变更并把规范增量合并到主规格 |

`acu --help` 与 `acu help` 输出相同的中文帮助；`acu --version` 输出当前版本号（`0.1.2`）。`/acu-*` 是 Agent 里的技能入口，不是 CLI 子命令；归档只有 `acu archive`，没有 `/acu-archive` 技能。

## 退出码与输出约定

| 退出码 | 含义 |
|---|---|
| `0` | 成功 |
| `1` | 校验失败或操作被拒绝 |
| `2` | 用法错误（未知命令或选项、缺少参数、无效参数） |

普通输出为中文并写到标准输出；错误写到标准错误。`validate`、`status`、`verification`、`verify`、`observe`、`check-decision`、`review-archive`、`reopen`、`archive` 支持 `--json`：此时标准输出只有一个合法 JSON 文档，不夹带日志；失败时也输出结构化 JSON（用法错误仍写到标准错误并以 `2` 退出）。未知命令不产生任何写操作并返回用法错误。`verification` 在存在验证阻断时以 `1` 退出（仍输出完整状态，`ok` 只表示读取成功）；`verify` 在真实命令退出码非 0 或无法执行时以 `1` 退出；`observe` 在观察结果为 `failed` 时以 `1` 退出；`check-decision` 在未明确带 `--confirm` 时以用法错误 `2` 退出且不写文件。

## `acu init`

```text
acu init --agent <平台> [--agent <平台>]... [--global] [--link] [--copy] [--yes]
```

- `--agent <平台>`：平台标识（`dsh`、`claude-code`、`codex`、`cursor`、`github-copilot`、`gemini-cli`、`opencode`）或 `all`；可重复，也可用逗号分隔。非交互环境缺少 `--agent` 时退出码为 2；交互式终端会询问并可选“全部”。
- `--global`：安装到当前用户主目录下的用户级技能目录，不改当前项目的 `acu/` 目录与入口指引。
- `--copy`：默认行为，复制文件。
- `--link`：尝试创建符号链接；平台或权限不允许时回退为复制并提示。
- `--yes`：跳过“是否继续”的交互确认；它不代替缺少的 `--agent`。

示例：

```bash
acu init --agent dsh --yes
acu init --agent claude-code --agent codex --yes
acu init --agent all --yes
acu init --agent github-copilot --global --yes
```

项目级安装会写入所选平台的标准技能目录、创建 `acu/specs`、`acu/changes`、`acu/archive` 目录骨架，并写入 `AGENTS.md` 的受管区块（选择 `claude-code` 或已有 `CLAUDE.md` 时也写入 `CLAUDE.md`）。若同名位置已有非 ACU 管理的技能，则拒绝安装且不写任何文件。详细的目录映射见[跨平台安装指南](./installation.md)。

## `acu update`

```text
acu update [--agent <平台>]... [--global]
```

刷新当前作用域中已存在的 ACU 技能与受管入口指引，保留用户的 `acu/config.yaml`、`acu/constitution.md`、`acu/specs/`、`acu/changes/` 与 `acu/archive/`。不安装新技能、不删除未知目录、不发起网络请求；重复运行幂等。带 `--agent` 时只处理指定平台；没有找到任何已安装技能时提示并以退出码 1 结束。

## `acu validate`

```text
acu validate [--change <change-id>] [--json]
```

- 默认校验 `acu/config.yaml` 与全部活跃变更；`--change <change-id>` 只校验指定变更（主规格仍做全仓库校验）。
- 校验顺序为 config → proposal → diagnosis（缺陷修复流程必需；其它流程存在时校验）→ spec deltas → tasks 与变更级验证项声明（`tasks.md`、`verification.md`，共用同一解析/校验入口）→ check-decisions / reopens（若存在，校验检查登记决定与重开记录）→ 统一验证状态（含任务完成证据）→ review（若存在）。审核报告校验会调用同一只读验证状态：逐项核对 `## 验证证据` 的状态与当前执行记录编号，`## 补充验证` 必须引用真实当前记录；结论为「通过」时任何验证阻断（缺失、未运行、失败、过期、未决检查登记、待用户确认）都会被报告为 `review.verification-blocked`。未进入审核阶段时不因未决登记缺口报错，由 `acu verification` 报告验证阻断。
- 没有 `tasks.md` 的变更（缺陷修复、跳过任务清单的小改动、无规范增量流程）通过 `acu/changes/<change-id>/verification.md` 的 `## 验证项` 区声明验证项，字段与 `tasks.md` 相同，但写 `关联任务：无`、`对应需求：无`（有规范增量则引用实际需求编号），并必须逐项写可核对的 `验收依据：` 对应到规范需求编号、提案「预期结果」原文或 `diagnosis.md` 原文；空泛或无法对应的依据报 `verification.invalid-acceptance-basis`，缺少报 `verification.missing-acceptance-basis`。`tasks.md` 已有 `## 验证项` 时又以 `verification.md` 声明会被 `verification.duplicate-declaration` 拒绝；旧 `tasks.md` 没有验证项区时可以用 `verification.md` 补录，迁移缺口随之关闭。
- 任务完成必须有可接受的成功证据：`acu validate` 对每个 `[x]` 任务检查其关联验证项是否曾取得符合声明的证据方式、结果通过、`需要用户确认：是` 时必须有用户确认观察的通过记录（`task.completed-without-verification-evidence`）。只有失败记录、未确认观察或工具执行绕过确认都不足够；但合法的“完成后输入变化导致证据过期”只让验证项当前状态变为 `stale`，仍保留任务完成事实，不报此错。
- 迁移核对是独立闸门：存在 `tasks.md` 但没有新格式 `## 验证项` 且没有 `verification.md`，或当前 `review.md` 仍是旧格式时，`acu validate` 报告 `migration.required`，消息逐项说明缺少的验证项、当前证据或新审核并引导补录，退出码为 1。旧格式任务、旧文字通过、旧自动检查与旧报告不会被自动改写或升级成当前证据；旧审核只是可读的格式兼容快照，不能继续作为当前通过依据。新格式变更不会因尚未运行验证或尚无审核被误报迁移，仍按前面的正常验证阻断处理；已归档变更不参与活跃校验。
- 任务校验拒绝依赖未完成却仍勾选为完成的下游任务（`task.completed-with-incomplete-dependency`），因此 `acu reopen` 的连带范围必须覆盖全部已完成下游；只改回上游任务而留下下游 `[x]` 的状态不能继续验收。
- 存在 `acu/changes/<change-id>/review-history/` 时，同时校验审核历史关系：当前 `review.md` 声明 `- 轮次：N`，第 1…N−1 轮完整报告必须按 `001.md`、`002.md`……保存且轮次连续；上一轮每个阻塞项必须在 `## 旧阻塞关闭核对` 中逐项写「已关闭」或「未关闭」并给出具体 `证据：`；已关闭的不得仍在当前 `## 阻塞项`，未关闭的必须保留；当前阻塞编号不得重复，新问题必须使用从未使用过的更大编号，同一问题回归沿用原编号。缺项、含糊证据、非法引用、旧轮次被改写或历史缺失分别报告稳定错误码（如 `review.missing-blocker-closure`、`review.blocker-closure-evidence-missing`、`review.invalid-blocker-reference`、`review.history-missing`、`review.history-ahead`），并要求把旧报告原文补齐到对应 `review-history/NNN.md`。`validate` 只读，不修改当前或历史报告。
- 不要求阶段完整：缺少尚未到达阶段的文件是正常的；它校验已存在文件的结构与一致性。
- 发现问题时以退出码 1 结束，并输出带文件、可得时的行号、稳定错误码与中文说明的问题。

`--json` 输出结构：

```json
{
  "version": 1,
  "ok": true,
  "issues": []
}
```

`ok` 为 `false` 时 `issues` 中每项包含 `code`、`file`、`message`，可得时还有 `line` 与 `changeId`；退出码为 1。

## `acu status`

```text
acu status [--change <change-id>] [--json]
```

只读地列出活跃变更（没有变更时给出下一步提示），不写任何文件。对每个变更显示标题、规模、任务进度、推断阶段、下一步建议与理由。

`--json` 成功输出的顶层字段是 `version`、`ok`、`configured`、`changes`。每个变更对象包含：

| 字段 | 含义 |
|---|---|
| `id` | 变更 ID（目录名） |
| `title` | 提案一级标题去掉“变更提案：”前缀；缺失时回退为变更 ID |
| `size` | 提案声明的规模（`小` / `中` / `大`）；未声明或非法时为 `null` |
| `stage` | 推断阶段：`初始化`、`待讨论`、`缺陷修复`、`规范设计`、`任务清单`、`需要迁移`、`实现`、`审核` 或 `提交` |
| `tasks` | 无 `tasks.md` 时为 `null`，否则为 `{ "done": 已完成数, "total": 任务总数 }` |
| `next` | 建议显式调用的入口，例如 `/acu-spec`、`/acu-implement`、`/acu-review`、`/acu-commit` |
| `reason` | 中文理由 |
| `migration` | 旧活跃变更需要补录时为 `{ version: 1, required: true, gaps }`，`gaps` 逐项给出 `code`、`artifact`、`message` 与 `verificationItems`；否则为 `null`。缺口按 `verification-items` → `current-evidence` → `review` 排列，分别指向 `/acu-tasks`、`/acu-implement`、`/acu-review`；没有任务清单的流程已用 `verification.md` 补录声明的不再报缺验证项 |

示例（`tasks` 的值为对象时）：

```json
{
  "version": 1,
  "ok": true,
  "configured": true,
  "changes": [
    {
      "id": "filter-bookmarks-by-tag",
      "title": "filter-bookmarks-by-tag",
      "size": "中",
      "stage": "提交",
      "tasks": { "done": 3, "total": 3 },
      "next": "/acu-commit",
      "reason": "审核结论为「通过」；请运行 /acu-commit 归档并在确认后创建本地提交，推送由用户另行运行 /acu-push。",
      "migration": null
    }
  ]
}
```

未配置 `acu/config.yaml` 时 `configured` 为 `false`，变更的 `stage` 为 `初始化`、`next` 为 `/acu-init`。指定了无效或不存在的 `--change` 时，`--json` 输出 `{ "version": 1, "ok": false, "code": "…", "message": "…" }`，退出码为 1。阶段推断的优先级为：未配置 → `/acu-init`；提案缺失或流程缺失 → `/acu-discuss`；旧活跃变更缺少新验证模型产物 → `需要迁移`（缺验证项 / 当前证据 / 新审核分别导向 `/acu-tasks` / `/acu-implement` / `/acu-review`）；流程含缺陷修复且 `diagnosis.md` 缺失、无效或状态不是 `已修复` → `/acu-bugfix`；流程含规范设计但无增量 → `/acu-spec`；流程含任务清单但无任务 → `/acu-tasks`；有未完成任务 → `/acu-implement`；无审核报告、结论为阻塞或报告未通过校验 → `/acu-review`；审核报告有效且结论为通过时，还必须消费与 `acu verification --json` **同一份**只读验证状态（含验证项、当前证据、检查登记、审核 verdict/round/历史引用与迁移状态）确认 `currentlyVerified` 为 true 且没有验证阻断，才给出 `/acu-commit`；存在任何验证阻断（包括审核后源码或证据变化导致证据过期、审核引用不再成立）时只建议 `/acu-review`，不得给 `/acu-commit`。小改动流程在提案后建议 `/acu-implement`，实现完成后由用户运行 `/acu-review`。缺陷修复流程有 `diagnosis.md` 但状态为 `进行中`、`已定位` 或 `受阻` 时，阶段为 `缺陷修复`、下一步为 `/acu-bugfix`；`已修复` 且审核通过后下一步为 `/acu-commit`，同样受验证阻断约束。

## `acu verification`

```text
acu verification --change <change-id> [--json]
```

只读输出指定活跃变更的验证状态，不执行命令、不写证据、不修改配置或审核结论，也不创建或改写任何文件。`--change` 必填。存在验证阻断或 `migration.required` 为 true 时仍输出完整状态并以 `1` 退出；都成立时为 `0`。需要迁移时人类可读输出包含「迁移状态：需要迁移」与逐项缺口说明。

`--json` 成功输出的顶层字段是 `version`、`ok`、`changeId`、`taskCompletion`、`currentlyVerified`、`verificationItems`、`evidence`、`checkRegistration`、`verificationBlocks`、`migration`、`review`：

| 字段 | 含义 |
|---|---|
| `version` | 只读状态契约版本，当前为 `1` |
| `ok` | 本次查询是否成功；不代表当前验证通过 |
| `changeId` | 被读取的活跃变更 ID |
| `taskCompletion` | `state` 为 `not-declared` / `incomplete` / `complete`，并给出 `completed`、`total` 与每项任务的 `{ id, completed, verificationItems }`；只记录任务交付事实 |
| `currentlyVerified` | 必需验证项当前是否都有适用且满足标准的验证证据；不能从任务复选框推断 |
| `verificationItems` | 按声明顺序列出 `{ id, title, requiredEvidence, passCriteria, command, tasks, requirements, environment, environmentPrerequisites, observationMethod, requiresUserConfirmation, prerequisites, prerequisiteStatus, status, currentEvidence, evidenceHistory, hasAcceptedSuccess }`：`status` 为 `not-run` / `passed` / `failed` / `stale`，`currentEvidence` 是当前证据记录编号（执行记录 `E#` 或观察记录 `O#`）或 `null`，`evidenceHistory` 是该验证项全部记录编号（含过期的历史）；`hasAcceptedSuccess` 表示是否曾取得可接受的成功证据（不看当前是否过期），任务完成校验使用；`prerequisites` 逐条给出 `{ text, envVariables, status, missing }`，`status` 为 `satisfied` / `missing` / `unknown`，`missing` 只列缺失的环境变量名；`prerequisiteStatus` 汇总为 `none` / `satisfied` / `missing` / `unknown` |
| `evidence` | 按时间顺序列出全部证据记录摘要。执行记录为 `{ id, kind: "execution-record", verificationItem, command, workingDirectory, exitCode, signal, outcome, startedAt, endedAt, inputFingerprint, inputFingerprintVersion, attachments, failureReason, applicable, current }`；观察证据为 `{ id, kind: "observation-evidence", verificationItem, observer, operation, outcome, observedAt, recordedAt, userConfirmed, confirmedAt, inputFingerprint, inputFingerprintVersion, attachments, applicable, current }`。`applicable` 表示输入指纹仍与当前工作状态一致且外部环境前提未缺失，`current` 表示它是当前证据 |
| `checkRegistration` | `{ candidates, gaps, decisions }`：只针对接受工具执行且有相关脚本的已声明验证项列出检查登记候选，并报告仍未关闭的缺口与保留的用户决定（详见下节） |
| `verificationBlocks` | 每项为 `{ code, verificationItem, tasks, requirements, message }` 的验证阻断原因；它不同于审核报告中的阻塞项。登记缺口另带 `registrationCandidate`，其 `verificationItem` 为 `null`，只用 `tasks` 与 `requirements` 关联适用验证项 |
| `migration` | `{ version: 1, required, gaps }`。旧活跃变更的任务清单没有 `## 验证项` 且没有变更级 `verification.md` 声明，或当前审核仍是旧格式时 `required` 为 true；`gaps` 逐项给出 `{ code, artifact, message, verificationItems }`，`code` 为 `migration.verification-items-missing`、`migration.current-evidence-missing` 或 `migration.new-review-missing`。新格式变更、没有任务清单但已用 `verification.md` 声明的变更，以及没有旧格式痕迹的变更 `required` 为 false 且 `gaps` 为空；普通未运行、失败或过期仍只形成原有验证阻断 |
| `review` | `{ exists, valid, verdict, round, legacyFormat, history }`：当前审核报告的结论、轮次、格式兼容标记、是否通过结构与证据校验，以及 `history`（`{ round, file }` 历史轮次引用）。由 ACU 在与验证状态一起计算一次；工作台直接消费，不自行解析 `review.md` |

`requiredEvidence` 的值是 `execution-record` 或 `observation-evidence`。`verificationBlocks[].code` 为 `verification.not-run`（尚未取得当前证据）、`verification.failed`（当前证据是失败结果）、`verification.stale`（有旧记录但输入指纹已变化）、`verification.prerequisites-missing`（声明的环境变量缺失，消息列出变量名）、`verification.confirmation-required`（需要用户确认的验收尚无用户确认的观察；工具执行记录不能绕过确认要求）、`verification.registration-gap`（仍有未决检查登记缺口）或 `verification.missing`（没有声明任何验证项）。任务 `[x]` 不能推断当前验证通过；证据过期只改变当前状态并保留历史记录，不自动取消任务勾选。验证项声明可以来自 `tasks.md` 的 `## 验证项` 区，也可以来自没有任务清单时的 `verification.md`；两者同一校验模型，`acu validate` 拒绝同一变更两处同时声明。`currentlyVerified` 只表示必需验证项当前是否有适用且满足标准的验证证据，不包含检查登记是否已决；只要 `verificationBlocks` 非空（包括仅有未决登记缺口、外部前提缺失或待用户确认），任务就不能标为完成，命令也以 `1` 退出。读取成功时 `ok` 为 `true`，即使存在验证阻断也仍输出完整状态。`acu status` 与审核/归档使用同一份状态；验证阻断时不得给 `/acu-commit`。

**外部环境前提**：`环境前提：` 中形如 `环境变量 <NAME>`（多个名称用顿号分隔）的声明由 ACU 检查当前进程环境中是否存在该变量（空值视为缺失），只报告变量名与已满足 / 缺失 / 未知，**绝不记录或输出变量值**。没有声明环境变量的文字前提在真实验收发生前是 `unknown`，由实际执行或观察见证；`acu verify` / `acu observe` 遇到缺失的环境变量会在执行前拒绝（`verification.prerequisites-missing`），不写记录。外部验收依赖真实 DSH、浏览器、凭据或人员时必须是独立任务：任务行下写 `环境：外部`，该任务只能关联环境为外部的验证项，反之亦然；违反会被 `acu validate` 以 `verification.external-task-required` / `verification.external-task-mismatch` 拒绝。

### 检查登记预检（`checkRegistration`）

- **只寻找相关脚本候选**：读取 `package.json` 的 `scripts`，仅对接受 `工具执行` 且声明了命令的验证项查找被其命令实际调用（`npm test`、`npm t`、`npm run <脚本>`、`npm run-script <脚本>`）或命令正文与脚本命令相同的脚本。脚本名还要能映射到四个检查键之一（`test` / `typecheck` / `lint` / `build`，允许 `test:unit`、`test-*`、`type-check`、`lint:*`、`build:*` 这类前缀别名）。其它脚本、未被已声明验证引用的脚本、没有脚本对应或只接受观察证据的验证项不会形成候选或义务；候选存在本身也不是错误，未决才是验证阻断。
- `candidates` 按检查键与候选标识排序，每项为 `{ id, checkKey, scriptName, scriptCommand, currentCommand, candidateCommand, applicableVerificationItems, difference, status, scopeFingerprint }`。`id` 是 `package.json` 中的脚本名，也是 `check-decision --candidate` 的取值；`currentCommand` 是 `acu/config.yaml` 的 `checks[checkKey]`，未登记为 `null`；`candidateCommand` 是规范入口（`test` 为 `npm test`，其它脚本为 `npm run <脚本名>`）；`applicableVerificationItems` 是实际引用该脚本的验证项编号；`difference` 为 `{ kind, beforeCommand, afterCommand }`，`kind` 为 `unregistered`（未登记）、`command-mismatch`（已登记但命令不一致）或 `none`。`status` 为 `pending`（未决）、`not-applicable`（当前范围已明确判不适用）或 `registered`（当前配置命令与候选一致）。`scopeFingerprint` 是对脚本名与正文、候选/当前命令以及适用验证项完整定义的指纹。
- `gaps` 是 `candidates` 中 `status` 为 `pending` 的子集；每个缺口在 `verificationBlocks` 另有一条 `verification.registration-gap`，阻断其适用验证项所关联的全部任务。
- `decisions` 按保存顺序列出用户决定，每项是完整决定记录再加 `current`。`current` 为 `true` 仅表示该决定的范围指纹仍等于当前候选范围；脚本、检查命令、登记命令或适用验证项任何一处改变后旧决定保留为历史但 `current` 变为 `false`，候选重新评估（不适用会重新成为未决缺口，不覆盖新差异）。
- 预检只读，不执行命令、不写配置、决定或证据文件。没有相关脚本时三个列表都是空数组；这一扩展仍是本页所述的 `version: 1` 状态契约，旧字段保持原义。

无效或不存在的 `--change` 以 `1` 退出并输出 JSON 错误；`tasks.md`、验证项或执行记录不合法时输出 `{ "version": 1, "ok": false, "issues": [...] }` 并以 `1` 退出，不输出半份状态。

## `acu verify`

```text
acu verify --change <change-id> --item <V#> [--attach <path>]... [--json]
```

真实启动指定验证项声明的 `- 命令：`（在项目根目录经系统 shell 运行）。成功命令以 `0` 退出，失败命令以 `1` 退出；**成功与失败都会写入一份执行记录**，记录保存验证项、实际命令、工作目录、退出码、信号、结果、起止时间、输入指纹、输入指纹版本、附件与失败原因码，不保存环境变量值与完整输出。只有显式 `--attach <path>`（可重复）指向的普通文件才会被读入并复制到 `acu/changes/<change-id>/evidence/attachments/E<N>/`；记录只保存附件文件名、副本相对路径、字节数与内容 SHA-256。

记录写在 `acu/changes/<change-id>/evidence/executions/E<N>.json`，独占创建，已有记录不删除也不改写。证据编号在命令开始前用独占创建写入 `acu/changes/<change-id>/evidence/slots/E<N>` 持久预留；两个并发 `acu verify` 会取得不同编号，成功提交后预留保留（没有附件也不复用该编号），历史记录与旧附件目录仍计入占用。崩溃遗留的预留只占用旧编号，后续调用继续向上分配，不会被永久阻塞。附件只落在该编号的独立目录，附件名按大小写不敏感方式重新查重（包括已落盘文件），使用独占创建，冲突时改用唯一名称；写入失败只清理本次调用实际创建的文件并释放自己的预留，绝不删除历史记录、历史附件、其它预留或本次未创建的文件。输入指纹在命令开始前采集并绑定被执行的输入：命令运行中改写的实现文件不会被当作被验证状态，运行后输入变化会让 `acu verification` 把状态标为 `stale` 并阻断。输入指纹覆盖除**仓库根** `acu/` 记账目录外的相关项目文件（实现、测试、依赖、构建配置等；包内嵌套的 `acu` 目录仍是普通实现输入）、该验证项定义、适用命令与项目已登记检查命令；修改任务勾选、审核报告或新旧执行记录不会使指纹变化。`acu observe` 与 `acu verify` 共用附件读取、记录构造、两类证据预检、持久独占编号预留与失败清理流程。

`--json` 时成功和失败命令都输出 `{ version, ok, changeId, verificationItem, outcome, exitCode, evidence }`：`outcome` 为 `passed` 或 `failed`，`ok` 只在命令退出码为 `0` 且确实落盘时为 `true`，`evidence` 是完整执行记录。未知验证项、只接受观察证据的验证项、缺少命令或不可读附件不会启动命令，输出 `{ version: 1, ok: false, code, message }` 并以 `1` 退出。非 JSON 模式继承子进程的标准输出与标准错误，只把结果摘要写到标准输出。

环境为外部且声明的环境变量缺失时，`acu verify` 以 `verification.prerequisites-missing` 拒绝且不启动命令、不写记录；本地测试桩的成功退出码不能代替真实外部验收。工具驱动的外部执行仍然只通过真实执行记录取得证据。

## `acu observe`

```text
acu observe --change <change-id> --item <V#> --observer <agent|user> --operation <text> --result <passed|failed> [--at <ISO 8601>] [--attach <path>]... [--confirm] [--json]
```

记录一次真实观察：`--observer` 必填且只能是 `agent`（代理实际观察）或 `user`（用户实际观察），`--operation` 写实际打开的对象、操作与可见结果，`--result` 如实写 `passed` 或 `failed`，`--at` 可指定观察时间（省略时为当前时间）。只有声明接受「观察证据」的验证项才能记录；只接受工具执行的验证项会被 `verification.item-not-observable` 拒绝。观察记录写在 `acu/changes/<change-id>/evidence/observations/O<N>.json`，含验证项、观察者、实际操作、结果、`observedAt`、`recordedAt`、`userConfirmed`、`confirmedAt`、输入指纹与附件；显式 `--attach <path>`（可重复）的普通文件才复制到 `evidence/attachments/O<N>/`，记录只保留文件名、副本相对路径、字节数与 SHA-256。已有记录独占保留，不删除、不改写。

- `--confirm` 记录调用者已经从用户取得对这次观察或签收的明确确认（不询问用户、不推断同意）；验证项声明 `需要用户确认：是` 时，只有 `userConfirmed` 为 `true` 的当前观察记录才算当前通过，确认要求独立于证据方式：`acu verify` 的执行记录即使退出码为 0 也不能让这样的验证项通过，只能作为历史/补充记录，状态仍给出 `verification.confirmation-required`；`acu validate` 也会拒绝“需要用户确认：是”却不接受观察证据的组合（`verification.confirmation-requires-observation`）。仅由代理观察且没有用户确认的记录保留为历史，状态仍是 `not-run`；观察者字段不得把代理观察记成用户观察。`acu observe` 与 `acu verify` 共用附件读取、两类证据记录预检、持久独占编号预留与失败清理流程。
- 环境为外部且声明了缺失的环境变量时，`acu observe` 以 `verification.prerequisites-missing` 拒绝且不写记录。补齐环境后真实观察，当前状态才由 `not-run` 变为 `passed`；相关输入或验证项定义变化后旧观察记录保留为历史、状态变为 `stale`。
- `--json` 成功和失败结果都输出 `{ version, ok, changeId, verificationItem, outcome, evidence }`，`evidence` 是完整观察记录；`ok` 只在结果为 `passed` 且确实落盘时为 `true`。用法/引用错误不写任何文件并给出稳定错误码（例如 `verification.item-not-found`、`observation.invalid-time`、`evidence.attachment-unreadable`）。

## `acu check-decision`

```text
acu check-decision --change <change-id> --candidate <candidate-id> --decision <register|not-applicable> --confirm [--json]
```

这条**非交互**命令只记录调用者已经从用户取得的明确确认，不询问用户、不调用模型、不推断同意，也不自动确认。`--confirm` 必须显式出现：缺少时以用法错误 `2` 退出，不写任何文件；没有决定或用户拒绝确认时，不调用本命令，让预检继续把候选报告为未决缺口，不能因此把任务或验证写成通过。调用前应先用 `acu verification --change <change-id> --json` 向用户展示检查键、当前命令、候选命令、适用验证项与确切差异。

- `--decision register`：仅在明确确认后把 `checks.<checkKey>` 设置为候选命令。只差量修改这一个配置值，保留其它键、顺序、注释与原有换行风格；其它语义变化会在写入前被拒绝。登记会改变验证输入指纹，相关旧执行证据可能因此变为 `stale`，必须重新预检并重新运行 `acu verify` 取得当前证据。
- `--decision not-applicable`：只记录用户明确判定当前候选不适用；不修改 `acu/config.yaml`，只关闭该候选在当前范围的登记问题，不解除验证项的证据义务，不能跳过 `acu verify`。不把一次不适用当作永久项目豁免；后续脚本、命令、登记或验证项改变时它自动失效。
- 每次决定追加在 `acu/changes/<change-id>/check-decisions.json`：`{ version: 1, changeId, decisions }`，每条为 `{ version, id, checkKey, candidateId, scriptName, scriptCommand, applicableVerificationItems, candidateCommand, beforeCommand, afterCommand, decision, decidedAt, scopeFingerprint }`。`id` 为 `D1`、`D2`……；`beforeCommand` 是决定前配置值（未登记为 `null`），`afterCommand` 是决定后配置值（登记为候选命令；不适用时与 `beforeCommand` 相同）；`decidedAt` 是 ISO 8601 时间。决定文件只保存记录，不是认证签名。
- 决定只对当前范围有效。候选不存在、已经登记一致、同范围已判不适用、配置/任务/决定文件无效、写入失败等都在写入前或失败路径拒绝并返回 `1`，不改其它文件；可从不适用改判为登记，追加新记录而不改写历史。

`--json` 成功输出 `{ version: 1, ok: true, changeId, configChanged, decision }`，`decision` 是新增的决定记录；`configChanged` 只有登记且实际写入配置时为 `true`。拒绝时输出 `{ version: 1, ok: false, code, message, changeId }`（例如 `registration.candidate-not-found`、`registration.no-gap`、`registration.already-decided`、`registration.write-failed`），校验问题输出 `{ version: 1, ok: false, issues }`（例如 `registration.invalid-decisions`）。非 JSON 模式输出中文决定摘要。

## `acu review-archive`

```text
acu review-archive --change <change-id> [--json]
```

开始新一轮审核前**先归档、再撰写、最后校验**。这条命令把当前 `acu/changes/<change-id>/review.md` 的完整原文逐字节移动到 `acu/changes/<change-id>/review-history/NNN.md`（第 1 轮为 `001.md`，第 2 轮为 `002.md`……），成功后当前 `review.md` 暂时不存在，等待审核阶段撰写下一轮；旧报告是当前最新结论，后续命令仍只读取 `review.md`。

- 只归档当前报告并新建下一份历史文件；目标已存在、轮次与历史不连续、当前报告结构/编号/关闭核对不合法、历史缺失或目录不可读时拒绝且不修改任何文件；绝不覆盖已有历史。
- 归档前只按报告自身格式、稳定阻塞编号和已归档轮次的关系校验，不按当前验证状态重验历史结论——旧报告保留当时的结论、阻塞项和证据快照。当前 `review.md` 是旧格式旧活跃变更时，不补写轮次、不把旧阻塞编号或旧“通过”升级成新格式；`acu review-archive` 可以直接把这份旧报告逐字节**原样**保留到下一份 `review-history/NNN.md`，随后由新报告独立核对当前证据。已归档历史不得改写。
- 新报告要求 `- 轮次：N`、稳定阻塞编号 `B1：`/`B2：`……与 `## 旧阻塞关闭核对`：上一轮每个未关闭阻塞都以 `已关闭` 或 `未关闭` 出现并写 `证据：`；只写“已处理”、空泛描述、遗漏、重复编号或引用上一轮不存在的编号都会被 `acu validate` 拒绝。只读保留的旧格式历史报告没有稳定编号，不与新报告建立逐项关闭核对链；从新报告开始的新阻塞仍使用稳定编号与完整关闭核对。历史缺失时校验会要求把对应轮次完整报告原文补齐到 `review-history/NNN.md`，不能删除旧项或改写旧结论。

`--json` 成功输出 `{ version: 1, ok: true, changeId, archivedRound, archivedFile, nextRound }`，例如 `archivedRound: 1, archivedFile: "acu/changes/<change-id>/review-history/001.md", nextRound: 2`。失败时输出 `{ version: 1, ok: false, code, message, changeId, issues? }`（例如 `review-archive.missing-review`、`review-archive.invalid-report`、`review-archive.target-exists`），退出码为 1。

## `acu reopen`

```text
acu reopen --change <change-id> --task <T#> --reason <text> [--json]
```

这条**非交互**命令由用户再次显式调用 `/acu-implement` 后的实现阶段使用，依据当前**最新** `review.md` 重开不实任务，不询问用户、不调用模型。审核只报告问题：它不得取消任务勾选或自行新增任务；发现已勾选任务实际未完成或验证不实时，只在同一条 `B#` 阻塞中写 `不实任务：T#；关联验证项：V#`（任务与验证项必须存在且相互关联），校验会以 `review.unknown-task-reference`、`review.unknown-verification-reference`、`review.false-task-without-verification`、`review.false-task-verification-mismatch` 等错误拒绝无效引用。仅证据过期、未运行或失败时只写验证项阻塞与 `关联验证项：V#`，不写「不实任务：」。

- 必须存在当前 `review.md`，且其中至少一条 `B#` 阻塞把 `--task` 写进 `不实任务：`；旧审核历史、缺失审核或未被最新审核质疑的任务都不能授权重开。`--reason` 非空并写入记录。
- 重开范围由依赖图确定：目标任务，以及依赖它（含间接）且原本已完成的所有后续任务；未依赖它的已完成任务保持完成，前置依赖不被重开。命令只把这些任务行的 `[x]` 改为 `[ ]`，不新增、不删除、不重排、不重新编号任务。
- 记录追加在 `acu/changes/<change-id>/reopens.json`：`{ version: 1, changeId, records }`，每条为 `{ version: 1, id, targetTask, reopenedTasks, reason, reviewRound, reviewBlockers, reopenedAt }`；`id` 为 `R1`、`R2`……，`reviewRound`/`reviewBlockers` 指向作为依据的最新审核轮次与阻塞编号。旧证据、旧审核与 `review-history/` 原样保留；记录结构不合法会让 `acu validate` 报告 `reopen.invalid-records`。
- 仅证据过期不自动取消任务完成，也不能作为重开依据：没有「不实任务：」时命令以 `reopen.task-not-challenged` 拒绝且不修改任何文件。需要新的修复或回归工作时，仍经用户的 `/acu-tasks` 阶段确认增加任务，`acu reopen` 不会自动新增。

`--json` 成功输出 `{ version: 1, ok: true, changeId, record }`；拒绝时输出 `{ version: 1, ok: false, code, message, changeId, issues? }`（例如 `reopen.review-missing`、`reopen.task-not-found`、`reopen.task-not-challenged`、`reopen.task-not-completed`、`reopen.review-invalid`、`reopen.write-failed`），退出码为 1；缺少 `--change`/`--task`/`--reason` 或编号不合法时是用法错误 `2`。

## `acu archive`

```text
acu archive <change-id> [--json]
```

把审核通过的活跃变更归档，并把它的规范增量合并进主规格。前置条件（任一不满足就在写文件前拒绝，退出码 1）：

- `acu/changes/<change-id>/` 存在且 `acu/archive/<change-id>/` 不存在；
- 不缺少新验证模型产物：旧活跃变更需要迁移时以 `archive.migration-required` 拒绝，先按迁移缺口补录、重验、保留旧报告并写新审核，不能直接归档或改写旧产物绕过；
- `review.md` 存在、结构有效、结论为“通过”且阻塞项为“无”；
- 当前 `review.md` 与 `review-history/NNN.md` 的轮次、旧阻塞关闭核对、稳定编号关系全部合法（历史缺失或旧项遗漏都拒绝归档）；
- 审核报告与 ACU 统一计算的当前验证状态一致（`currentlyVerified` 为 true 且没有验证阻断）；证据、配置或输入在审核后变化时会以 `archive.verification-blocked` 拒绝；
- 缺陷修复流程的 `diagnosis.md` 存在、结构有效且状态为“已修复”；
- 适用流程包含“任务清单”时存在 `tasks.md`；只要 `tasks.md` 存在，其中每个任务必须已完成（`[x]`）；
- 全部主规格与增量通过语法、编号唯一性与新增 / 修改 / 删除目标校验。

成功后：修改或新增受影响的 `acu/specs/<capability>/spec.md`（新增追加、修改原位替换、删除移除），再把整个 `acu/changes/<change-id>/` 移动到 `acu/archive/<change-id>/`。任一写入或移动失败都会恢复主规格并清理新建的空目录。

`--json` 成功输出：

```json
{
  "version": 1,
  "ok": true,
  "changeId": "filter-bookmarks-by-tag",
  "archivedTo": "acu/archive/filter-bookmarks-by-tag",
  "capabilities": ["bookmarks"],
  "mainSpecs": ["acu/specs/bookmarks/spec.md"]
}
```

失败时输出 `{ "version": 1, "ok": false, "code": "…", "message": "…", "issues": [...] }`（`issues` 仅在有问题明细时出现），退出码为 1。

## 相关文档

- [跨平台安装指南](./installation.md)
- [工作流产物格式](../reference/artifacts.md)
- [完整示例走查](./example.md)
- [十一个命令参考](../reference/skills/index.md)
