# /acu-commit 检查清单

本清单由 `/acu-commit` 在动手前和提交前后逐项核对；任何一项不满足都停止并说明原因，不得绕过审核或伪造完成状态。所有判断从磁盘读取，不依赖上一阶段会话。

## 1. 开始前：前置闸门（只读检查）

- [ ] 用户显式调用了 `/acu-commit`；多个活跃变更时已先让用户确认 `<change-id>`。
- [ ] 当前目录是 **Git 仓库**：`git rev-parse --is-inside-work-tree` 输出 `true`。不是 Git 仓库时停止，说明原因，不归档。
- [ ] `acu/changes/<change-id>/review.md` 存在且有效：有一级标题与唯一结论行，包含规范轴、质量轴、已配置检查、补充验证、验证证据、外部与观察验收、阻塞项、建议项；`acu validate --change <change-id>` 通过。
- [ ] 重新调用 `acu verification --change <change-id> --json`（本地 CLI 优先，只有本地入口不存在时才回退 npx）：退出码 0、`currentlyVerified` 为 true、`verificationBlocks` 为空。任一验证项缺失、未运行、失败、过期、外部前提缺失、待用户确认或存在未决检查登记时停止，不得归档或提交。
- [ ] `review.md` 的结论为「通过」，且 `## 阻塞项` 为「无」；结论为「阻塞」、结论缺失、通过但仍有阻塞项、已配置检查或验证项失败、`verificationBlocks` 非空时停止。不得只改结论或删除阻塞项来绕过审核。
- [ ] `## 验证证据` 逐项列出的当前状态与当前执行记录编号（也可能是观察记录 `O#`）和 `acu verification` 输出一致；`## 补充验证` 只引用真实、当前适用的执行记录；`## 外部与观察验收` 逐项记录环境前提状态、观察者与 `O#`/`E#` 当前证据，代理观察与用户观察、用户确认状态均如实区分。证据或配置在审核后改变、或当前证据编号改变时停止，重新 `/acu-review`，不得手写通过或改写证据。
- [ ] 外部或观察验收不能由本地测试桩、手写通过或风险接受替代；其必需义务只能来自已确认规范的修改，提交阶段不得自行删除验证项、改写环境前提或代替用户确认签收。
- [ ] 审核只写 `review.md`；发现任务、证据、配置或实现需要修改时停止并回到相应阶段，不在提交阶段代改。
- [ ] 缺陷修复流程的 `diagnosis.md` 存在且有效，状态为「已修复」，反馈回路、回归保护与验证证据完整；否则停止并建议继续 `/acu-bugfix`，不得伪造或改写状态。
- [ ] 读取 `proposal.md` 的「适用流程」：包含「任务清单」时必须有 `tasks.md`；只要 `tasks.md` 存在，所有任务都必须是 `- [x]`，不得还有 `- [ ]` 或未勾选的复选框。任务未完成时列出任务编号并停止，回到 `/acu-implement`。
- [ ] 已阅读 `acu/config.yaml` 与 `acu/constitution.md`，知道要实际运行哪些最终检查。

## 2. 最终检查（必须实际运行并记录结果）

- [ ] 在项目根目录逐项运行 `acu/config.yaml` 中已配置且非空的 `checks.test`、`checks.typecheck`、`checks.lint`、`checks.build`。
- [ ] 先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`），运行 `acu validate --change <change-id>`；只有本地入口不存在时才回退到 `npx --yes ai-coding-universe validate --change <change-id>`。不要只检查 `acu` 是否在 PATH 中。结果通过。
- [ ] 记录每项检查的确切命令与结果：通过/失败、退出码、关键输出或失败位置。可用如下证据格式：

  ```text
  - `npm test`：通过（退出码 0）。
  - `npm run typecheck`：通过（退出码 0）。
  - `npm run lint`：通过（退出码 0）。
  - `npm run build`：通过（退出码 0）。
  ```

- [ ] 配置中没有的检查项写「未配置」，不得用别的命令冒充，不得编造结果或通过证据。
- [ ] 任一检查失败时立即停止：不得归档、不得暂存、不得提交；报告失败并建议修复后重新检查与复审（更新 `review.md`）。
- [ ] 最终检查不改写实现、配置、任务、证据或审核报告；若检查或任何输入变化使证据过期或当前证据编号改变，停止并要求用户重新 `/acu-review`。

## 3. 归档（`acu archive <change-id>`）

- [ ] 归档前再次运行 `acu verification --change <change-id> --json` 与 `acu validate --change <change-id>`：最新审核通过、`currentlyVerified` 为 true 且没有验证阻断；否则停止。
- [ ] 前置闸门与最终检查全部通过后，先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口或 `node_modules/.bin/acu`），运行 `acu archive <change-id>`；只有本地入口不存在时才回退到 `npx --yes ai-coding-universe archive <change-id>`。不要只检查 `acu` 是否在 PATH 中。
- [ ] 退出码为 0；归档失败时停止，不得暂存或提交，不得手工继续掩盖失败。
- [ ] 归档后 `acu/changes/<change-id>/` 已不存在，`acu/archive/<change-id>/` 存在，归档中的原规范增量仍可读。
- [ ] 受影响的主规格 `acu/specs/<capability>/spec.md` 已合并：新增按增量顺序追加、修改原位整块替换并保留编号、删除的块被移除，主规格不含「新增需求 / 修改需求 / 删除需求」操作小节，只有一个一级标题。
- [ ] 归档后再次运行 `acu validate`（或 `acu validate --change` 核对其它活跃变更）应通过；已归档的变更不再作为活跃变更校验。

### CLI 不可用时的回退

只有本地 CLI 入口与 `npx --yes ai-coding-universe` 都确实不可用时才手工归档：按设计文档 4.3，先在内存中读取全部主规格与规范增量并完成新增/修改/删除的存在性校验；新增追加、修改原位替换、删除移除；新能力标题取增量 H1 去掉「 规范增量」，已有主规格保留原标题；主规格只保留一个 H1 与需求块；全部结果校验通过后才用临时文件加 rename 写入，失败则恢复原字节；最后把整个变更目录移入 `acu/archive/<change-id>/`。完成后必须明确告诉用户「未运行 acu validate」且本次未使用 CLI 完成归档校验；如果无法可靠完成或结果无法验证，就停止，不得假装归档成功。

## 4. 查看 Git 状态与差异

- [ ] 运行 `git status --porcelain` 查看全部未提交改动（已修改、已删除、未跟踪、已暂存）。
- [ ] 运行 `git diff`（以及需要时的 `git diff --stat`、`git diff --cached`）查看具体差异；对照提案的基线提交与审核报告的审核范围，判断哪些属于本次变更。
- [ ] 本次变更通常包括：`acu/archive/<change-id>/`（新增）、`acu/changes/<change-id>/`（删除/移动）、`acu/specs/<capability>/spec.md`（修改），以及提案、任务、设计、审核覆盖到的实现源码与测试。
- [ ] 识别并排除用户无关的未提交改动（其它需求、临时笔记、构建产物、密钥、本地配置等）：不暂存、不提交、不改写、不回退。
- [ ] 暂存区若已有无关内容，先请用户处理，不擅自 `git reset` 或覆盖；无法判断归属的文件先问用户。

## 5. 展示并取得用户明确确认

- [ ] 生成**中文提交说明**（见 `commit-message-template.md`），逐项说明归档、主规格合并、实现与最终检查结果。
- [ ] 展示完整的**文件清单**：将暂存/提交的新增、修改、删除文件；同时列出被明确排除的无关改动。
- [ ] 展示最终检查的实际命令与结果，以及计划执行的精确 `git add` / `git commit` 命令。
- [ ] 等待用户**明确确认**（例如回复“确认提交”）；未确认前不得执行 `git add` 或 `git commit`。用户要求修改时重新展示并再次确认。

## 6. 提交命令顺序（仅在确认后）

1. 核对确认后的文件清单，只对清单内文件执行 `git add -- <路径...>`；归档移动用显式路径 `git add -A -- acu/changes/<change-id> acu/archive/<change-id>` 暂存旧路径的删除与新路径的新增。不得用 `git add -A`、`git add .`、`git add -u` 吞并无关改动。
2. 运行 `git diff --cached --name-status` 核对暂存内容与确认清单完全一致；不一致就停止，不提交确认范围之外的文件。
3. 执行 `git commit -m "<中文提交说明>"`（多行可用多个 `-m`）。默认一次变更一个提交；只有用户明确要求时才拆分。
4. 提交后运行 `git log -1 --stat`（或 `git show --stat --oneline HEAD`）与 `git status --porcelain`：确认提交只含清单内文件、提交说明为中文、无关改动仍在工作区、活跃目录已移走且归档记录已进入提交。
5. **不执行 `git push`**；不自动调用 `/acu-push`；禁止强制推送：不得使用 `--force`、`--force-with-lease` 或等价行为，不修改历史、不合并、不删除分支，也不建议用户强制覆盖远程历史。
6. 提交成功后向用户展示阶段闸门摘要，并建议由用户另行显式运行 `/acu-push`（是否推送由用户决定）。

## 7. 禁止事项速查

- 不自动提交；未获得用户明确确认不得暂存或提交。
- 不绕过审核：不改写 `review.md` 的结论或阻塞项，不伪造任务完成状态。
- 不编造最终检查结果；未配置的检查写「未配置」，失败的检查不得写成通过。
- 不使用 `git add -A` / `git add .` / `git add -u` 一次吞并全部改动（归档移动只允许带明确路径的 `git add -A -- acu/changes/<change-id> acu/archive/<change-id>`）。
- 不提交用户无关的未提交改动；不覆盖、不回退、不改写用户的无关改动。
- 不执行 `git push`，不自动调用 `/acu-push`，禁止 `--force`、`--force-with-lease`。
- 不使用 `--amend`、`--no-verify` 绕过检查或钩子；钩子失败时报告原因并停止。
- 不归档未通过审核或任务未全部完成的变更；不在 `acu archive` 失败后继续提交。
