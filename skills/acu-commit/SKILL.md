---
name: acu-commit
description: "【仅用户显式调用】ACU 归档与提交（/acu-commit）：先重新调用 acu verification 核对最新审核通过且没有验证阻断（验证项缺失、未运行、失败、过期或未决登记都会停止），确认任务全部完成（流程含任务清单时）、缺陷修复的诊断记录已修复（缺陷修复流程时）、最终检查通过且位于 Git 仓库，再调用 acu archive 把规范增量合入主规格并归档变更；随后展示将暂存的文件清单与全中文提交说明，等用户明确确认后只提交本次变更相关的代码与工作流文件，创建一个本地提交，不自动推送，提交后建议由用户另行运行 /acu-push。"
disable-model-invocation: true
license: MIT
---

# ACU 归档与提交（/acu-commit）

仅由用户显式输入 `/acu-commit` 时执行。本阶段在审核通过后，用 `acu archive <change-id>` 把规范增量合入主规格并把整个变更目录移入归档，然后在用户明确确认提交说明与文件清单后创建**一个本地 Git 提交**。推送不属于本阶段：不执行 `git push`，不自动调用 `/acu-push`。

本阶段**不自动提交**：用户尚未确认前，不得执行 `git add`、`git commit`，也不得修改审核结论或伪造任务完成状态。

## 适用条件

- 用户显式调用 `/acu-commit`，且明确希望归档并提交某个已通过审核的活跃变更。
- 适用：`review.md` 存在且有效结论为「通过」、`acu verification --change <change-id> --json` 显示 `currentlyVerified` 为 true 且 `verificationBlocks` 为空、适用流程要求的任务已全部完成、适用流程为缺陷修复时 `diagnosis.md` 有效且状态为 `已修复`、最终检查通过、当前目录是 Git 仓库。
- 不适用 / 立即停止并说明原因：`review.md` 不存在、结构无效、结论为「阻塞」或仍有阻塞项；最新审核报告与当前验证状态不一致（证据、配置或输入在审核后变化）；`acu verification` 报告任何验证阻断（缺失、未运行、失败、过期或未决检查登记）；适用流程包含「任务清单」却缺少 `tasks.md`，或任务清单中还有 `- [ ]` / 未完成项；缺陷修复流程缺少、无效或尚未修复的 `diagnosis.md`；最终检查失败；不是 Git 仓库；`acu archive` 失败。上述任一情况都不得绕过审核，不得伪造完成状态，不得继续归档或提交。
- 存在多个活跃变更且用户未指明时，先列出全部 `<change-id>` 与标题，请用户选择；得到明确回答前只读。

## 必读文件

每次从磁盘读取当前状态，不假设上一阶段仍在同一会话：

1. `acu/config.yaml` 与 `acu/constitution.md`：最终检查命令 `checks.test`、`checks.typecheck`、`checks.lint`、`checks.build` 与项目约定。
2. `acu/changes/` 下的活跃变更与 `proposal.md`：确认目标 `<change-id>`、规模、适用流程（是否包含「任务清单」）、范围、预期结果、基线与跳过阶段；若有多个活跃变更先让用户选择。
3. 选定变更的 `review.md`：核对唯一结论行与「## 阻塞项」，并逐项核对「## 验证证据」「## 补充验证」「## 已配置检查」与实际验证状态一致；同时回看 `specs/<capability>/spec.md`、`design.md`、`tasks.md`、`prototype/NOTES.md` 与 `diagnosis.md`（若有）。缺陷修复流程还要核对诊断状态为 `已修复`、回归保护与验证证据完整。
4. 相关主规格 `acu/specs/<capability>/spec.md`：了解归档将更新哪些能力；不改写它们，合并由 `acu archive` 完成。
5. Git 状态与差异：先确认是 Git 仓库，再用只读命令查看 `git status --porcelain`、`git diff`、`git diff --cached`、`git log --oneline -5`；对照提案的 `基线提交` 与审核报告的范围，识别哪些改动属于本次变更、哪些是用户无关的未提交改动。
6. 提交说明模板与检查清单：`references/commit-message-template.md`、`references/commit-checklist.md`。

## 步骤

### 1. 验证全部前置闸门（任一不满足就停止）

- 确认目标 `<change-id>`；多个活跃变更且用户未指明时，等用户选择后再动手。
- **Git 仓库**：运行 `git rev-parse --is-inside-work-tree`，输出不是 `true` 时停止，说明 `/acu-commit` 只创建本地 Git 提交，并建议用户先初始化/进入 Git 仓库；此时不要归档。
- **审核结论**：读取 `acu/changes/<change-id>/review.md`，先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口，ai-coding-universe 自身是 `node ./dist/cli.js`；或 `node_modules/.bin/acu`），运行 `acu validate --change <change-id>`；只有本地入口不存在时才回退到 `npx --yes ai-coding-universe validate --change <change-id>`。不要只检查 `acu` 是否在 PATH 中。然后复核审核报告结构合法。只有 `- 结论：通过` 且 `## 阻塞项` 为「无」才能继续；结论不是「通过」、缺少审核报告、报告无效、仍有阻塞项、已配置检查失败或验证证据有阻断时，**立即停止**，指出原因并建议回到 `/acu-implement` 或缺陷修复变更的 `/acu-bugfix`（或受影响的更早阶段）修复，再由用户重新运行 `/acu-review` 复审并更新 `review.md`。**不得绕过审核**，不得自行改写结论或阻塞项，不得伪造审核通过。
- **同一验证状态复核**：继续前必须再调用 `acu verification --change <change-id> --json`（本地 CLI 优先，只有本地入口不存在时才回退到 `npx --yes ai-coding-universe verification --change <change-id> --json`）。要求退出码 0、`currentlyVerified` 为 true 且 `verificationBlocks` 为空；任何一个验证项缺失、未运行、失败、过期、外部前提缺失（`verification.prerequisites-missing`）、待用户确认（`verification.confirmation-required`）或存在未决检查登记都视为验证阻断，**立即停止**，不得归档或提交。外部或观察验收不能用风险接受、测试桩或手写通过替代，其必需义务只能通过修改已确认的规范移除；提交阶段不得自行删除验证项、改写环境前提或代替用户确认签收。若 `review.md` 引用的验证项状态或当前执行记录编号（也可能是观察记录 `O#`）与当前状态不一致，也说明审核后证据、配置或输入已变化，必须重新 `/acu-review`，不得改写 `review.md` 或伪造证据。
- **迁移闸门**：同一状态若 `migration.required` 为 true，或 `acu validate --change <change-id>` 报 `migration.required`，或 `acu archive` 返回 `archive.migration-required`，说明当前**需要迁移**：旧活跃变更缺少新验证模型产物，**立即停止**，不得归档、暂存或提交。逐项展示 `migration.gaps`：缺验证项回 `/acu-tasks` 由用户确认补录；缺当前证据回 `/acu-implement` 用 `acu verify`、`acu observe` 或真实外部验收取得新证据；缺新审核回 `/acu-review` 先原样保留旧报告再写新格式报告。旧 `[x]`、旧文字通过、旧自动检查、旧报告与旧结论不会升级为当前证据，不得自动补录、改写旧产物或把旧结论改成通过；等迁移核对不再要求迁移且验证状态、最新审核都重新成立后才继续。
- **任务完成**：若提案的「适用流程」包含「任务清单」，`acu/changes/<change-id>/tasks.md` 必须存在；只要 `tasks.md` 存在（无论流程是否列出任务清单），其中每个任务都必须是 `[x]`，全部完成，不得有 `- [ ]` 或未勾选复选框。没有任务清单的流程（缺陷修复、跳过任务清单的小改动等）使用 `verification.md` 的变更级验证项，不要求也不得伪造 `tasks.md`。`acu validate` 还会拒绝“任务已勾选完成但关联验证项从未取得可接受成功证据”（`task.completed-without-verification-evidence`）；合法的完成后输入变化导致证据过期仍保留完成状态，只需重新取证，不要自行取消勾选。发现未完成项时列出任务编号并**停止**，建议继续 `/acu-implement`；不得代替用户勾选，不得伪造完成状态。
- **缺陷修复完成**：若提案的「适用流程」包含「缺陷修复」，`acu/changes/<change-id>/diagnosis.md` 必须存在且校验有效，状态必须是「已修复」；未修复或受阻时**停止**并建议继续 `/acu-bugfix`，不得改写状态或跳过修复证据。
- **最终检查通过**：按下一步实际运行全部已配置检查；任一失败就停止，不得归档，不得提交。
- 任一前置不满足时只输出诊断与建议，不写文件、不暂存、不提交，也不要静默继续。

### 2. 运行最终检查并记录结果

- 在项目根目录逐项**实际运行** `acu/config.yaml` 中已配置的 `checks.test`、`checks.typecheck`、`checks.lint`、`checks.build`（只运行存在且非空的命令）。记录每项的确切命令与结果：通过/失败、退出码、关键输出或失败位置。CLI 自检也属于最终检查：`acu validate --change <change-id>` 必须通过。
- 配置中没有的检查项如实写「未配置」，不得用别的命令冒充，**不得编造结果或通过证据**；不得跳过已配置的检查。
- 任一已配置检查**失败**时：如实报告失败与关键输出，**立即停止**，不得归档、不得暂存、不得提交；建议修复后重新运行检查并复审，使 `review.md` 反映最新结果。不要改写 `review.md` 自己宣布通过。
- 最终检查只运行命令、不修改实现、配置、任务、证据或审核报告；如果检查或任何改动使证据不再当前适用，必须停止并让用户重新运行 `/acu-review`，不能用旧审核记录进入归档。
- 将检查记录保留在阶段闸门摘要/提交确认信息中，供用户核对。

### 3. 归档：运行 `acu archive <change-id>`

- 归档前再次运行 `acu verification --change <change-id> --json` 与 `acu validate --change <change-id>`，确认最新审核仍通过、`currentlyVerified` 为 true 且没有验证阻断；证据或配置在审核后改变、或证据记录编号改变时停止，不得归档。
- 前置全部通过后，先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口，ai-coding-universe 自身是 `node ./dist/cli.js`；或 `node_modules/.bin/acu`），运行 `acu archive <change-id>`；只有本地入口不存在时才回退到 `npx --yes ai-coding-universe archive <change-id>`。不要只检查 `acu` 是否在 PATH 中。这条命令会校验审核、任务与缺陷诊断（若适用）、在内存中合并所有规范增量、把主规格原子写入并按能力追加/原位修改/删除需求，再把整个 `acu/changes/<change-id>/` 移入 `acu/archive/<change-id>/`。
- 检查退出码与中文输出：只有退出码 0 才算归档成功。**归档失败就停止**：不得暂存、不得提交，不得手工继续或用 `git add`/`git commit` 掩盖失败；按中文错误修复后请用户重新运行 `/acu-review`（若涉及审核）或回到受影响阶段，然后再次显式调用 `/acu-commit`。
- 若 CLI 完全无法运行（本地 CLI 入口与 `npx --yes ai-coding-universe` 都不可用）：可按设计文档的合并规则手工完成归档，并明确告知用户「未运行 acu validate」且本次未使用 CLI 完成归档校验；无法可靠完成全部校验时就停止，不得假装已归档或已通过。手工步骤与核对项见 `references/commit-checklist.md`。
- 归档成功后立即查看 `git status --porcelain` 与 `git diff`：确认活跃目录已消失、归档目录存在且保留原规范增量，主规格只有最终需求。若输出与预期不符，停止并向用户报告，不提交。

### 4. 查看 Git 状态与差异，确定本次提交范围

- 用 `git status --porcelain`、`git diff --stat`、`git diff` 查看未提交改动；用 `git diff --cached` 查看暂存区是否已有用户预先暂存的其它内容。
- **只提交本次变更相关的代码与工作流文件**：归档产生的 `acu/archive/<change-id>/` 新文件、`acu/changes/<change-id>/` 的删除、被合并的 `acu/specs/<capability>/spec.md`，以及提案/任务/设计/review 覆盖到的本次实现源码与测试。可以与本次变更一起提交的还包括本次变更直接新增或修改的配置、文档等，只要它们在审核范围内。
- **不吞并用户未提交改动**：与本次变更无关的已修改、已暂存、未跟踪文件（例如别的需求、临时笔记、构建产物、密钥或本地配置）不暂存、不提交、不改写、不回退。若暂存区已有无关内容，先请用户处理，不要擅自 `git reset` 或覆盖。
- 无法判断某个文件是否属于本次变更时，先向用户说明你的判断与依据并请用户确认；不要猜测后一起提交。
- 提交范围确认后，列出精确的文件清单（新增 / 修改 / 删除 / 重命名），并标出被明确排除的无关改动。

### 5. 生成中文提交说明并请求确认

- 按 `references/commit-message-template.md` 生成**中文提交说明**：首行为中文主题（可带 `feat:` / `fix:` / `docs:` 等类型前缀），正文用条目说明归档了哪个 `<change-id>`、合并了哪些能力与规范变化、实现了什么、最终检查结果；不得写未发生的改动或夸大的检查结果。
- 向用户展示：完整的待暂存/提交文件清单（并说明哪些无关改动被排除）、中文提交说明全文、最终检查的实际命令与结果、归档后的主规格与归档位置，以及将执行的精确 `git add -- <本次相关文件...>` 与 `git commit` 命令。展示后**等待用户明确确认**（例如用户回复“确认提交”）；**未确认前不得执行 `git add` 或 `git commit`**，也不得自动提交。
- 用户要求修改提交说明或文件清单时，先修改并重新展示，再次等待明确确认。

### 6. 用户明确确认后才暂存并创建本地提交

- 仅在用户明确确认后，按已确认的清单执行 `git add -- <本次相关文件...>`。归档移动涉及旧目录删除与新目录新增时，用显式路径的 `git add -A -- acu/changes/<change-id> acu/archive/<change-id>` 让删除与新增一起进入暂存区；其它文件逐个列出路径。**不得使用 `git add -A`、`git add .` 或 `git add -u` 一次吞并全部改动**（上面带显式路径的 `git add -A --` 仅用于该变更的归档移动）。
- 暂存后运行 `git diff --cached --name-status`，逐项核对暂存清单与用户确认的清单完全一致；出现确认范围以外的文件时**停止**，向用户报告，不得直接提交或悄悄扩大范围。
- 确认无误后执行一次 `git commit -m "<中文提交说明>"`（多行说明可用多个 `-m` 或消息文件）。**默认一次变更一个提交**；只有用户明确要求拆分为多个提交时，才按用户指定的拆分方案提交。
- 不添加未经用户确认的文件或签名，不使用 `--amend`、`--no-verify` 绕过钩子；钩子或提交失败时如实报告并停止，由用户决定下一步。
- 提交成功后运行 `git log -1 --stat`（或 `git show --stat --oneline HEAD`）与 `git status --porcelain` 核对：确认只提交了清单内文件、提交说明为中文、用户无关改动仍原样留在工作区。若仍有应提交的本次相关文件遗漏，先报告并等用户确认，不要自动追加提交。
- **不执行 `git push`**，不自动调用 `/acu-push`，**禁止强制推送**（`--force`、`--force-with-lease` 或等价行为）；不修改历史、不合并、不删除分支。提交是本地操作，远程分支不应因此变化。

## 产物模板与引用

- 中文提交说明模板与正反例：`references/commit-message-template.md`。
- 归档前检查、最终检查证据格式、暂存范围规则、提交命令顺序、提交后核对与 CLI 不可用时的回退：`references/commit-checklist.md`。
- 本阶段产物：一个本地 Git 提交（包含 `acu/specs/` 主规格合并、`acu/changes/<change-id>/` → `acu/archive/<change-id>/` 的移动，以及本次实现文件）；不修改审核结论，不创建远程推送。

## 阶段闸门摘要

提交完成或需要用户确认时，向用户展示以下四部分，然后**等待用户确认**；**不要自动调用** `/acu-push`，也不要执行任何推送：

- 完成了什么：目标 `<change-id>`、归档位置 `acu/archive/<change-id>`、合并了哪些能力与主规格、最终检查的实际命令与结果（含未配置项）、本地提交的 SHA 与提交说明（若已提交）；若仍在确认前，则展示待暂存的完整文件清单与中文提交说明。
- 关键决定：哪些文件属于本次变更、哪些无关未提交改动被排除并仍留在工作区、为什么这样生成提交说明、是否拆分提交（默认一次变更一个提交）。
- 待确认事项：尚未确认的提交说明或文件清单、未配置的检查、任何无法判断归属的文件或失败项；存在前置条件不满足时说明原因与应回退的阶段。
- 下一阶段建议：本地提交完成后，建议**由用户另行显式运行 `/acu-push`** 完成推送（是否推送由用户决定）；不要自动调用 `/acu-push`，也不要在本阶段执行 `git push`。若前置失败或用户尚未确认，给出应回到的阶段或需要补充的内容，等待用户决定。
