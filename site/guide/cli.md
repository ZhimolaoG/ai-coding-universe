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
| `acu status` | 查看活跃变更、任务进度与下一步建议 |
| `acu verification --change <change-id>` | 只读输出任务完成、当前验证通过与验证阻断的版本化状态 |
| `acu archive <change-id>` | 归档审核通过的变更并把规范增量合并到主规格 |

`acu --help` 与 `acu help` 输出相同的中文帮助；`acu --version` 输出当前版本号（`0.1.2`）。`/acu-*` 是 Agent 里的技能入口，不是 CLI 子命令；归档只有 `acu archive`，没有 `/acu-archive` 技能。

## 退出码与输出约定

| 退出码 | 含义 |
|---|---|
| `0` | 成功 |
| `1` | 校验失败或操作被拒绝 |
| `2` | 用法错误（未知命令或选项、缺少参数、无效参数） |

普通输出为中文并写到标准输出；错误写到标准错误。`validate`、`status`、`verification`、`archive` 支持 `--json`：此时标准输出只有一个合法 JSON 文档，不夹带日志；失败时也输出结构化 JSON。未知命令不产生任何写操作并返回用法错误。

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
- 校验顺序为 config → proposal → diagnosis（缺陷修复流程必需；其它流程存在时校验）→ spec deltas → tasks（若存在，含结构化验证项及其关系）→ review（若存在）。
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
| `stage` | 推断阶段：`初始化`、`待讨论`、`缺陷修复`、`规范设计`、`任务清单`、`实现`、`审核` 或 `提交` |
| `tasks` | 无 `tasks.md` 时为 `null`，否则为 `{ "done": 已完成数, "total": 任务总数 }` |
| `next` | 建议显式调用的入口，例如 `/acu-spec`、`/acu-implement`、`/acu-review`、`/acu-commit` |
| `reason` | 中文理由 |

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
      "reason": "审核结论为「通过」；请运行 /acu-commit 归档并在确认后创建本地提交，推送由用户另行运行 /acu-push。"
    }
  ]
}
```

未配置 `acu/config.yaml` 时 `configured` 为 `false`，变更的 `stage` 为 `初始化`、`next` 为 `/acu-init`。指定了无效或不存在的 `--change` 时，`--json` 输出 `{ "version": 1, "ok": false, "code": "…", "message": "…" }`，退出码为 1。阶段推断的优先级为：未配置 → `/acu-init`；流程含缺陷修复且 `diagnosis.md` 缺失、无效或状态不是 `已修复` → `/acu-bugfix`；流程含规范设计但无增量 → `/acu-spec`；流程含任务清单但无任务 → `/acu-tasks`；有未完成任务 → `/acu-implement`；无审核报告、结论为阻塞或报告未通过校验 → `/acu-review`；审核报告有效且结论为通过 → `/acu-commit`。小改动流程在提案后建议 `/acu-implement`，实现完成后由用户运行 `/acu-review`。缺陷修复流程有 `diagnosis.md` 但状态为 `进行中`、`已定位` 或 `受阻` 时，阶段为 `缺陷修复`、下一步为 `/acu-bugfix`；`已修复` 且审核通过后下一步为 `/acu-commit`。

## `acu verification`

```text
acu verification --change <change-id> [--json]
```

只读输出指定活跃变更的验证状态，不执行命令、不写证据、不修改配置或审核结论，也不创建或改写任何文件。`--change` 必填。

`--json` 成功输出的顶层字段是 `version`、`ok`、`changeId`、`taskCompletion`、`currentlyVerified`、`verificationItems`、`verificationBlocks`：

| 字段 | 含义 |
|---|---|
| `version` | 只读状态契约版本，当前为 `1` |
| `ok` | 本次查询是否成功；不代表当前验证通过 |
| `changeId` | 被读取的活跃变更 ID |
| `taskCompletion` | `state` 为 `not-declared` / `incomplete` / `complete`，并给出 `completed`、`total` 与每项任务的 `{ id, completed, verificationItems }`；只记录任务交付事实 |
| `currentlyVerified` | 必需验证项当前是否都有适用且满足标准的验证证据；不能从任务复选框推断 |
| `verificationItems` | 按声明顺序列出 `{ id, title, requiredEvidence, passCriteria, tasks, requirements, environment, environmentPrerequisites, observationMethod, status }` |
| `verificationBlocks` | 每项为 `{ code, verificationItem, tasks, requirements, message }` 的验证阻断原因；它不同于审核报告中的阻塞项 |

`requiredEvidence` 的值是 `execution-record` 或 `observation-evidence`；当前 `status` 只可能是 `not-run`，`verificationBlocks[].code` 在当前版本是 `verification.not-run`（已有验证项但尚无证据）或 `verification.missing`（没有声明任何验证项）。当前实现只包含任务完成与验证项尚未运行的初始状态：不包含当前证据或历史引用，也不会把任务 `[x]` 当成当前验证通过。即使存在验证阻断，只要状态读取成功，退出码仍为 `0`；无效或不存在的 `--change` 以 `1` 退出并输出 JSON 错误；`tasks.md` 或验证项不合法时输出 `{ "version": 1, "ok": false, "issues": [...] }` 并以 `1` 退出，不输出半份状态。

## `acu archive`

```text
acu archive <change-id> [--json]
```

把审核通过的活跃变更归档，并把它的规范增量合并进主规格。前置条件（任一不满足就在写文件前拒绝，退出码 1）：

- `acu/changes/<change-id>/` 存在且 `acu/archive/<change-id>/` 不存在；
- `review.md` 存在、结构有效、结论为“通过”且阻塞项为“无”；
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
