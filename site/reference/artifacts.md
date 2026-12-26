# 工作流产物格式

ACU 的全部状态都在仓库文件中。本页说明 `acu validate` 与 `acu archive` 实际解析的格式；示例模板与自检清单在对应技能的 `references/` 目录中。

## 目录与文件

```text
acu/
├─ config.yaml                          # 项目配置与检查命令
├─ constitution.md                      # 项目原则
├─ GLOSSARY.md                           # 领域术语（按需产生）
├─ adr/                                  # 架构决定（按需产生）
├─ agents/
│  ├─ work-items.md                      # 工作项约定（/acu-init 写入）
│  └─ domain.md                          # 领域文档读取规则（/acu-init 写入）
├─ specs/<capability>/spec.md           # 长期主规格
├─ changes/<change-id>/                 # 活跃变更
│  ├─ proposal.md                       # 变更提案（必需）
│  ├─ diagnosis.md                      # 缺陷修复变更的诊断记录（缺陷修复流程必需）
│  ├─ specs/<capability>/spec.md        # 规范增量
│  ├─ design.md                         # 独立技术设计
│  ├─ tasks.md                          # 任务清单
│  ├─ verification.md                   # 没有任务清单时的变更级验证项声明
│  ├─ check-decisions.json              # 用户明确确认的检查登记 / 不适用决定
│  ├─ reopens.json                      # 依据最新审核重开不实任务的追加记录
│  ├─ evidence/                          # 真实验证证据（按需产生）
│  │  ├─ executions/E<N>.json            # 不可变的执行记录
│  │  ├─ observations/O<N>.json          # 不可变的观察证据（观察者/操作/结果/用户确认）
│  │  └─ attachments/<E<N>|O<N>>/...     # 仅显式附件副本
│  ├─ review.md                         # 审核报告
│  ├─ review-history/NNN.md             # 上一轮及更早的完整审核报告（不可变）
│  └─ prototype/                        # 可选验证原型
│     ├─ ...                            # 原型文件
│     └─ NOTES.md                       # 问题、观察、结论与回写
└─ archive/<change-id>/                 # 归档：整份变更目录原样保留
```

- `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）中的 ACU 受管区块 `<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->` 由 `/acu-init` 写入或刷新，导航到 `acu/` 与 `acu/agents/`。
- ACU 的状态、领域文档与约定都在 `acu/` 内；仓库根目录的 `GLOSSARY.md`、`docs/adr/` 与 `docs/agents/` 属于其它工作流，ACU 不读也不写。
- `<change-id>` 与 `<capability>` 都使用小写 kebab-case：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，最长 64 字符。变更 ID 在活跃与归档目录中唯一。
- 活跃变更只读写自己的目录；主规格只在归档时由 `acu archive` 合并更新。
- `acu validate` 只校验已存在的文件；处于早期阶段的变更缺少后续文件是正常的（例如刚有提案时没有 `tasks.md`）。完成前置检查由 `acu archive` 执行。

## `proposal.md`（变更提案）

常规变更的提案由 `/acu-discuss` 在用户确认后写入 `acu/changes/<change-id>/proposal.md`；缺陷修复变更的精简提案由 `/acu-bugfix` 写入，仍保存在同一路径。

```markdown
# 变更提案：<change-id>

- 变更 ID：<change-id>
- 规模：<小 | 中 | 大>
- 适用流程：<需求讨论 → ... → 提交>
- 跳过阶段：<无；或用顿号分隔的阶段名，例如 规范设计、任务清单>
- 跳过原因：<无；或写明每个跳过阶段的原因>
- 基线提交：<git rev-parse HEAD 的完整 SHA；或 无（原因）>

## 背景与问题

<为什么现在要做这件事；现状、痛点或风险。>

## 目标

<这次变更要达到什么结果。>

## 预期结果

- <可被测试或人工核对的可观察结果。>

## 范围

### 包含

- <本次要做的事。>

### 不包含

- <本次明确不做的事。>

## 约束

- <技术、流程、兼容性、安全或时间约束。>
```

解析与校验规则：

- 头部字段必须在第一个二级标题之前，一行一个；冒号可用全角或半角。`变更 ID`、`规模`、`适用流程`、`跳过阶段`、`基线提交` 必填。
- `规模` 只能是 `小`、`中`、`大`；`适用流程` 写明裁剪后的阶段顺序（例如 `需求讨论 → 规范设计 → 任务清单 → 实现 → 审核 → 提交`）。
- `跳过阶段` 写 `无`，或用顿号分隔的阶段名：`原型`、`规范设计`、`任务清单`、`实现`、`审核`、`提交`。`需求讨论` 不能跳过；除可选的 `原型` 外，有跳过就必须在 `跳过原因` 中写明原因（并已得到用户明确同意）。`跳过原因` 没有跳过时写 `无`。
- 缺陷修复是独立路径：其 `适用流程` 写 `缺陷修复 → 审核 → 提交`，`跳过阶段` 与 `跳过原因` 写 `无`（它不是从常规三档流程裁剪）。`规模` 仍按影响面写 `小`、`中` 或 `大`，不改变路径；若调查表明需要新行为、公共接口变化或大型重构，应停下转回 `/acu-discuss`。
- `基线提交` 是 7–40 位十六进制 Git SHA，或 `无（原因）`。有 Git 提交时取变更开始时的 `git rev-parse HEAD`。
- 正文必须包含标题中含 `背景`、`目标`、`预期结果`、`范围`、`约束` 的章节（通常是二级标题），且每节正文非空；`范围` 建议包含“包含”和“不包含”。
- 模板与自检清单：`skills/acu-discuss/references/proposal-template.md`。

## `diagnosis.md`（缺陷诊断记录）

缺陷修复变更的一等产物，位于 `acu/changes/<change-id>/diagnosis.md`，由 `/acu-bugfix` 创建、随证据更新，并作为 `/acu-review` 的审核依据；`acu validate` 校验它，`acu archive` 要求它在缺陷修复流程中有效且状态为 `已修复`。常规变更不要求该文件，但存在时同样会被校验。

```markdown
# 缺陷诊断：<change-id>

- 状态：已修复

## 症状与期望

- 症状：<何时、何环境、做什么、看到什么。>
- 期望：<既有规范、文档、测试或一致行为要求的可观察结果。>
- 影响：<频率、范围、数据或用户影响。>

## 反馈回路

- 命令：`<可直接重跑的完整命令>`
- 位置：<测试、脚本或临时 harness 的路径。>
- 断言：<如何断言用户的具体症状。>
- 修复前结果：<实际运行的红结果或错误。>
- 收紧：<耗时、确定性、隔离方式。>
- 复现率：<确定性写“每次”；非确定性写次数/运行次数。>

## 复现与最小化

<最小输入、配置与调用路径；删减后仍失败的东西。>

## 假设与证据

1. **H1**：如果<原因>，那么<改变某变量后的可观察预测>。结果：<证实 / 证伪与证据>。
2. **H2**：<…>
3. **H3**：<…>

## 根因

<已证实的因果链、代码位置与证据。>

## 修复与回归保护

<针对根因的最小修复；回归测试位置和断言，或“无正确回归接缝”的理由。>

## 验证

- 回归测试：`<命令>`；修复前：<失败/红证据>；修复后：<通过/绿证据>。
- 原始反馈回路：`<命令>`；修复后：<通过/绿证据>。
- 项目检查：<实际命令与结果；未配置或未运行如实写明。>

## 清理

<临时 `[DEBUG-...]` 日志、探针、harness 与归档数据是否删除；没有写“无”。>
```

规则：

- 文件第一个非空行必须是一级标题 `# 缺陷诊断：<change-id>`，且变更 ID 与所在目录一致；第一个二级标题前必须有唯一状态行 `- 状态：`，取值只能是 `进行中`、`已定位`、`已修复`、`受阻`。
- 必须包含八个二级章节且每节非空：`## 症状与期望`、`## 反馈回路`、`## 复现与最小化`、`## 假设与证据`、`## 根因`、`## 修复与回归保护`、`## 验证`、`## 清理`。未建立、未定位或未修复的事实要明确写“未建立”“尚未定位”“尚未修复”，不能只留空。
- 状态只有在原始反馈回路转绿、回归保护通过（或明确记录无正确回归接缝）、相关检查无阻塞失败且清理完成后才能写 `已修复`。无法建立回路或缺信息时写 `受阻`，列出已尝试方法和所需输入；用户要求只定位或即将修复时写 `已定位`。
- `acu validate` 对 `已修复` 额外要求：「反馈回路」中含反引号包裹的可重跑命令；「修复与回归保护」中写明回归保护；「验证」同时有修复前失败与修复后通过的证据。自动校验只能核对结构与文字证据，不能替代真实运行与诚实判断。
- 反馈回路命令必须针对用户的具体症状，可重复、快速、Agent 可无人值守运行；自动检查的实际结果同时用于 `/acu-review`。模板与字段解释：`skills/acu-bugfix/references/diagnosis-template.md`；回路、非确定性、性能与 HITL 分支见 `skills/acu-bugfix/references/diagnosis-guide.md`。

## 规范增量（spec delta）

每个能力一个文件：`acu/changes/<change-id>/specs/<capability>/spec.md`。由 `/acu-spec` 写入；归档时由 `acu archive` 合并进 `acu/specs/<capability>/spec.md`。

```markdown
# <能力中文名> 规范增量

## 新增需求

### REQ-<AREA>-001 <需求标题>

<只写外部可观察行为：用户、调用方或外部系统能观察到的结果、输入输出、错误与限制。>

#### 验收场景

- 假如<前因>，当<动作>时，那么<可观察结果>。
- 假如<前因>，那么<可观察结果>。

## 修改需求

### REQ-<AREA>-002 <原需求标题>

<替换后的完整全文：保留原编号与仍然有效的验收场景，不是差异片段。>

#### 验收场景

- 假如<前因>，当<动作>时，那么<可观察结果>。

## 删除需求

### REQ-<AREA>-003 <原需求标题>
```

规则：

- 一级标题必须且只能有一个，形式为 `# <能力中文名> 规范增量`。
- 其下只允许 `## 新增需求`、`## 修改需求`、`## 删除需求` 三个二级小节，每个最多出现一次；没有涉及的小节可以整个省略。
- 需求块以 `### REQ-<AREA>-<NNN> <标题>` 开始；`AREA` 以大写字母开头、只含大写字母与数字，`NNN` 恰好三位数字。需求块在下个一、二或三级标题处结束。
- 需求陈述正文（`#### 验收场景` 之前的正文）必须至少包含“必须”“应该”“可以”之一；验收场景与场景之后的说明不计入规范用语。只写外部可观察行为，不写库名或代码结构。
- 每条需求必须有 `#### 验收场景`，且至少一个列表项同时包含“假如”与“那么”。推荐“假如……，当……，那么……”写法；场景要能被测试或人工核对。
- `新增需求`：编号不得已存在于任何主规格、其它活跃增量或归档历史（`acu/archive/*/specs/`）中；对应主规格不存在时，对它的新增可以创建新能力。
- `修改需求`：保留原编号，写出替换后的**完整全文**；该编号必须已存在于对应主规格中。
- `删除需求`：只需三级标题与编号，正文被忽略；该编号必须已存在于对应主规格中。
- 需求编号在全仓库（全部主规格与全部活跃增量）唯一；同一增量文件中，同一编号只能出现在一个操作中；不得复用被删除的编号。归档历史中出现过的编号都视为已使用，即使该需求已被删除，也不能在之后的新增需求中复用。
- 模板与自检清单：`skills/acu-spec/references/spec-delta-template.md`。

## 主规格（Main Spec）

已归档能力的长期规范：`acu/specs/<capability>/spec.md`。它不是增量格式，没有“新增需求 / 修改需求 / 删除需求”小节，只有一级标题与需求块：

```markdown
# <能力中文名> 规范

### REQ-<AREA>-001 <需求标题>

<最终需求全文。>

#### 验收场景

- 假如<前因>，当<动作>时，那么<可观察结果>。
```

归档合并规则（由 `acu archive <change-id>` 执行）：

1. 读取 `acu/specs/<capability>/spec.md`（不存在视为空）与变更的全部规范增量。
2. 校验全部主规格、增量的语法与编号唯一性，以及新增 / 修改 / 删除的目标存在性；任一失败则不改任何文件。
3. 在内存中生成新主规格：保留已有需求顺序；`修改需求` 原位整块替换；`删除需求` 移除对应需求块；`新增需求` 按增量顺序追加。
4. 新能力的标题取增量一级标题去掉末尾的“ 规范增量”；已有主规格保留原一级标题。
5. 全部通过后以临时文件 + 重命名写入受影响的主规格；再把整个 `acu/changes/<change-id>/` 移动到 `acu/archive/<change-id>/`，增量原样保留在归档中。写入或移动失败会回滚主规格。

主规格只允许一个一级标题与需求块（以及它们之间的空行）：需求块之外的散文、列表或孤立的四级及以下标题会被 `validate` 与 `archive` 拒绝，不会在校验通过后被静默丢弃。`#### 验收场景` 等小节必须位于某个需求块之内。

归档后，已归档变更里的 `specs/<capability>/spec.md` 仍是当时的增量，主规格则是合并后的最终结果。两者对应关系见[完整示例走查](../guide/example.md)。

## `design.md`（技术设计）

`acu/changes/<change-id>/design.md`，说明如何满足本次规范增量。可以写实现方式、库、数据结构、文件路径与测试接缝；行为依据仍是规范增量。

模板章节（按 `skills/acu-spec/references/design-template.md`）：

```markdown
# 设计：<change-id>

> 本文件说明如何满足 `specs/` 下的规范增量。行为的最终依据是规范增量中的需求与验收场景；若有冲突，以规范为准。

## 背景与目标
## 方案概览
## 模块边界
## 接口
## 数据流
## 测试接缝
## 备选方案与取舍
## 风险与缓解
## 未决问题
```

- 至少写清模块边界、接口、数据流、测试接缝、备选方案与取舍、风险与缓解；没有未决问题写“无”。
- 设计不得悄悄加入用户未确认的新行为；改变外部可观察行为的取舍要回到规范确认。

## `tasks.md`（任务清单）

```markdown
# 任务清单：<change-id>

- [ ] **T1** <可独立验证的垂直切片>
  - 对应需求：REQ-<AREA>-001
  - 依赖：无
  - 验证：运行 `<测试命令>`，并人工核对<输入、步骤与预期结果>。

- [ ] **T2** <在 T1 之上可独立验证的下一项>
  - 对应需求：REQ-<AREA>-001、REQ-<AREA>-002
  - 依赖：T1
  - 验证：运行 `<测试命令>`，并人工核对<输入、步骤与预期结果>。

- [ ] **T3** <依赖真实环境的外部验收，例如“在真实浏览器中确认登录体验”>
  - 对应需求：REQ-<AREA>-001
  - 依赖：T2
  - 环境：外部
  - 验证：补齐外部前提后按验证项 V2 用 `acu observe` 记录真实观察；工具驱动的外部验收用 `acu verify` 取得执行记录。

## 验证项

### V1 <可独立核对的验证，例如“登录表单校验通过”>

- 证据方式：工具执行
- 命令：<在项目根目录真实执行的命令，例如 npm test -- test/login.test.js>
- 通过标准：运行 `<测试命令>`，退出码为 0，并观察到<预期的校验结果>。
- 关联任务：T1、T2
- 对应需求：REQ-<AREA>-001

### V2 <需要真实环境或观察者的一项验收>

- 证据方式：观察证据
- 通过标准：<可观察的通过结果>。
- 关联任务：T3
- 对应需求：REQ-<AREA>-001
- 环境：外部
- 环境前提：环境变量 ACU_E2E_URL 指向真实浏览器入口
- 环境前提：存在可用的真实浏览器
- 观察方式：<观察者实际打开的对象、操作步骤与需要记录的可观察结果>。
- 需要用户确认：是
```

- 任务行语法：`- [ ] **T<N>** 描述`（未完成）或 `- [x] **T<N>** 描述`（任务完成）；`T<N>` 为 T 后接不带前导零的正整数，不重复，按编号递增排列。

完成并验证后把对应复选框改为已完成，例如：

```markdown
- [x] **T1** <已完成并验证的垂直切片>
  - 对应需求：REQ-<AREA>-001
  - 依赖：无
  - 验证：运行 `<测试命令>`，并人工核对<输入、步骤与预期结果>。
```
- 每个任务下必须有三个缩进子项：`对应需求：`、`依赖：`、`验证：`。
- `对应需求：` 只能引用本变更规范增量中“新增需求”或“修改需求”的编号，多个用顿号分隔；删除的需求不得引用。每条新增或修改需求必须至少被一个任务引用（校验 `tasks.md` 时）。
- `依赖：` 写 `无`，或写编号更小且已存在的任务列表（如 `T1、T2`）。不得自依赖、引用缺失任务、指向更大编号或成环（编号只能依赖更小任务，因此天然无环）。
- `验证：` 写可运行的命令或人工可核对的步骤与预期结果，不写“工作正常”。
- 依赖真实 DSH、浏览器、凭据或人员的验收必须是独立任务，并在任务下写 `- 环境：外部`；外部任务只能关联环境为外部的验证项，不能与普通实现任务合并。环境为外部的验证项也只能关联这些外部任务，不能藏在普通实现任务里。
- 没有 `tasks.md` 的变更（缺陷修复、跳过任务清单的小改动、无规范增量流程）不创建任务清单，改用 `verification.md` 声明验证项；同一个变更不能让 `tasks.md` 与 `verification.md` 同时声明验证项（`verification.duplicate-declaration`）。旧 `tasks.md` 缺少 `## 验证项` 时可以用 `verification.md` 补录，此时继续写原任务编号与需求编号，不要求 `验收依据：`。
- 实现完成且完成当时所需验证证据成立后才把 `- [ ]` 改为 `- [x]`；`- [x]` 表示任务完成，不等于当前验证通过，证据过期也不会自动取消 `[x]`。`/acu-implement` 不重排、不重新编号已有任务。
- 依赖尚未完成时，下游任务不能保持 `- [x]`；`acu validate` 会以 `task.completed-with-incomplete-dependency` 拒绝这种状态。`acu reopen` 会连带重开被质疑任务及依赖它且原本已完成的全部后续任务；未依赖它的已完成任务保持完成。
- 新格式任务清单必须包含 `## 验证项` 区，为本次必须验证的结果声明验证项。每项以 `### V<N> <标题>` 开头，`V<N>` 是 `V` 后接不带前导零的正整数，稳定、唯一。每项必须有 `证据方式：`、`通过标准：`、`关联任务：`、`对应需求：`；接受 `工具执行` 时还必须有 `命令：`。任一缺失、编号重复、关联任务不存在或需求未知/已删除/格式错误，都会让 `acu validate` 拒绝并给出文件与行号。没有该区的旧活跃变更不会因此静默通过：`acu validate` 报 `migration.required`，`acu verification` / `acu status` 给出需要迁移与缺口；由用户回 `/acu-tasks` 确认补录，旧 `[x]` 与旧文字验证标准保留为历史，不自动转成验证证据。新格式变更即使验证项尚未运行、没有当前证据或尚无审核，也只走正常「未运行」/缺失规则，不误报迁移。
- 任务打开 `acu validate` 时，每个已勾选 `[x]` 任务的关联验证项必须曾取得可接受的成功证据（`hasAcceptedSuccess`）：证据方式被声明接受、结果通过，且 `需要用户确认：是` 时必须是用户确认的观察证据。只有失败记录或工具执行绕过确认都不足够，报告 `task.completed-without-verification-evidence`；合法的“完成后输入变化导致证据过期”只改变当前状态，仍保留完成事实，不报此错。
- `证据方式：` 可写 `工具执行`（需要执行记录）或 `观察证据`（需要观察者实际观察），可接受的多种方式用顿号分隔。`命令：` 写 ACU 在项目根目录真实启动的命令，不能是说明文字。`关联任务：` 只写本清单中已存在的任务；多个任务共同交付同一结果或共同证明同一通过标准时，在一项验证中一起列出；没有任务的悬空项会被拒绝。
- `环境：` 可省略（默认项目内）或写 `项目内` / `外部`；`环境：外部` 至少写一条 `环境前提：`，每条写一个真实运行时、系统、凭据或人员前提。需要 ACU 核对的环境变量写成 `环境前提：环境变量 <NAME> ...`（多个名称用顿号分隔）；ACU 只检查名称是否存在并报告已满足、缺失或未知，不记录也不输出变量值。接受 `观察证据` 时必须写 `观察方式：`。外部是环境维度，不是第三种证据方式。
- 主观体验或业务签收的验证项写 `需要用户确认：是`：确认要求独立于证据方式，只有带用户明确确认（`--confirm`）的当前观察证据才能通过；`acu verify` 的执行记录、未确认的代理观察都不能算当前通过，状态保持未运行并给出 `verification.confirmation-required`。`acu validate` 拒绝“需要用户确认：是”却不接受 `观察证据` 的组合（`verification.confirmation-requires-observation`）。
- 只声明、尚未取得证据的验证项状态是 `未运行`。实现阶段用 `acu verify --change <change-id> --item <V#>` 真实执行工具执行验证项的命令：执行记录写在 `acu/changes/<change-id>/evidence/executions/E<N>.json`，成功与失败都保存，记录验证项、实际命令、工作目录、退出码、起止时间与输入指纹；默认不保存环境变量值与完整输出，`--attach <path>` 显式传入的文件才复制到 `evidence/attachments/E<N>/`，记录只保留附件文件名、相对路径、字节数与 SHA-256。记录只读保留，不删除、不改写。编号在命令开始前写入 `evidence/slots/E<N>` 独占持久预留，成功后保留；并发调用不会取得同一编号，崩溃遗留只占用旧编号而不阻塞后续分配。
- 实际观察真实结果后，用 `acu observe --change <change-id> --item <V#> --observer <agent|user> --operation "<实际操作与可见结果>" --result <passed|failed> [--at <ISO 8601>] [--attach <path>]... [--confirm]` 记录观察证据：记录写在 `evidence/observations/O<N>.json`，含验证项、观察者、实际操作、结果、观察时间、记录时间、`userConfirmed`/`confirmedAt`、输入指纹与附件引用；显式附件复制到 `evidence/attachments/O<N>/`。观察编号同样以 `evidence/slots/O<N>` 持久预留。`--observer agent` 与 `--observer user` 必须如实区分；代理观察不能记成用户观察，`--confirm` 只表示调用者已取得用户对这次观察或签收的明确确认。外部环境变量缺失时 `acu verify` 与 `acu observe` 都拒绝且不写记录；观察证据只在输入指纹仍适用时算当前通过。观察证据不能充当工具执行记录，工具驱动的外部执行仍必须用 `acu verify` 的真实执行记录。
- `acu verification --change <change-id> --json` 只读输出任务完成、当前验证通过、当前证据、历史引用、检查登记、迁移需求、验证阻断与 `review`（当前审核 verdict / round / 历史引用 / 是否合法），不能从 `[x]` 推断当前验证通过。验证项 `status` 为 `not-run` / `passed` / `failed` / `stale`，并带 `hasAcceptedSuccess`；相关实现、测试、依赖、构建配置、验证项定义、适用命令或检查登记变化后旧记录成为历史，状态变为证据过期；只改任务勾选、审核报告或旧证据本身不会使证据过期。输入指纹覆盖除仓库根 `acu/` 外的相关项目文件，包内嵌套的 `acu` 目录仍是普通输入；执行证据的指纹在命令开始前采集，运行中改写实现文件不会被算进被验证状态。`migration` 为 `{ version: 1, required, gaps }`：旧活跃变更没有新格式 `## 验证项` 且没有 `verification.md`，或当前审核仍是旧格式时 `required` 为 true，`gaps` 逐项给出缺少的 `verification-items` / `current-evidence` / `review` 及对应 `code`、`message`、`verificationItems`；新格式或已用 `verification.md` 声明的变更 `required` 为 false 且 `gaps` 为空。旧任务勾选、旧文字通过、旧自动检查与旧报告不会升级成当前证据，也不会自动改写。存在验证阻断或仍需要迁移时该命令以 `1` 退出。`acu status` 消费同一份状态，有验证阻断时不给 `/acu-commit`；`acu validate` 与 `acu archive` 也拒绝审核后输入变化导致审核与证据不一致的旧审核。
- 检查登记预检只读取 `package.json` 的 `scripts`，仅对已声明接受 `工具执行`、且命令实际调用相关 npm 脚本（或命令正文等于脚本命令）并映射到 `test` / `typecheck` / `lint` / `build` 的验证项报告候选；其它脚本不形成义务。状态中的 `checkRegistration.candidates` 报告检查键、当前命令、候选命令、适用验证项与差异；`gaps` 只列未决候选，并在 `verificationBlocks` 形成 `verification.registration-gap`（按适用验证项的 `tasks` / `requirements` 阻断）。`decisions` 列出保存的决定及 `current`；范围改变后旧决定保留但不再适用。`currentlyVerified` 仍只由实际证据决定，未决登记即使已有通过证据也仍是验证阻断。
- 模板：`skills/acu-tasks/references/tasks-template.md`。

## `verification.md`（没有任务清单时的变更级验证项声明）

缺陷修复变更、跳过任务清单的小改动与无规范增量流程没有 `tasks.md`，在 `acu/changes/<change-id>/verification.md` 的 `## 验证项` 区用与任务清单相同的 `### V<N> <标题>` 与结构化字段声明验证项。`证据方式：`、`通过标准：`、`命令：`、`环境：`、`环境前提：`、`观察方式：`、`需要用户确认：`、`验收依据：` 的取值规则与上文一致；没有任务清单时 `关联任务：` 写 `无`，没有规范增量时 `对应需求：` 写 `无`（存在规范增量需求时必须引用实际新增/修改需求编号），并必须逐项写可核对的 `验收依据：`。`acu validate` 认可三类验收依据：本变更的规范增量需求编号、`提案预期结果：<提案「预期结果」原文>`、`诊断记录：<diagnosis.md 原文>`；空泛或无法对应到原文的依据报 `verification.invalid-acceptance-basis`，缺少报 `verification.missing-acceptance-basis`。模板见 `skills/acu-tasks/references/verification-template.md`。

## `reopens.json`（依据最新审核重开不实任务的记录）

`acu/changes/<change-id>/reopens.json` 只由实现阶段的非交互命令 `acu reopen --change <change-id> --task <T#> --reason <text>` 在用户再次显式调用 `/acu-implement` 后追加。审核自身不修改任务：它只在最新 `review.md` 的阻塞中用 `不实任务：T#；关联验证项：V#` 报告问题；仅证据过期时只写验证项阻塞，不写「不实任务：」，这种阻塞不能授权重开。

```json
{
  "version": 1,
  "changeId": "add-login",
  "records": [
    {
      "version": 1,
      "id": "R1",
      "targetTask": "T2",
      "reopenedTasks": ["T2", "T3"],
      "reason": "审核第 2 轮 B1 证明 T2 未完成",
      "reviewRound": 2,
      "reviewBlockers": ["B1"],
      "reopenedAt": "2026-12-26T00:00:00.000Z"
    }
  ]
}
```

- 只有当前最新 `review.md` 中存在把目标任务写进 `不实任务：` 的合格 `B#` 阻塞，且该阻塞带有存在、相互关联的 `关联验证项：V#` 时，命令才写入记录；旧审核历史、缺失审核或未被质疑的任务都不能授权重开。
- `reopenedTasks` 必须包含 `targetTask` 以及依赖它（含间接）且原本已完成的全部后续任务；只把这些任务行的复选框从 `[x]` 改为 `[ ]`，不新增、不删除、不重排、不重新编号任务，不修改旧执行证据、旧审核报告或 `review-history/`。
- 每条记录保存原因 `reason`、关联审核轮次 `reviewRound` 与阻塞编号 `reviewBlockers`、目标任务 `targetTask`、受影响任务 `reopenedTasks` 与时间 `reopenedAt`；`id` 为唯一的 `R<N>`。无效文件会让 `acu validate` 报告 `reopen.invalid-records`，不能被当作合法重开历史。
- 需要新的修复或回归工作时仍须经 `/acu-tasks` 由用户确认增加任务；`acu reopen` 不会自动新增任务。
- 相关规则见 [CLI 参考：acu reopen](../guide/cli.md#acu-reopen)。

## `check-decisions.json`（检查登记决定）

`acu/changes/<change-id>/check-decisions.json` 只由 `acu check-decision --confirm` 写入；它是用户明确确认后追加的记录，不是认证签名，也不是可以手写“通过”的证据。文件不存在表示尚无用户决定：相关候选仍待决。

```json
{
  "version": 1,
  "changeId": "add-login",
  "decisions": [
    {
      "version": 1,
      "id": "D1",
      "checkKey": "test",
      "candidateId": "test:unit",
      "scriptName": "test:unit",
      "scriptCommand": "node --test test/unit.test.js",
      "applicableVerificationItems": ["V1"],
      "candidateCommand": "npm run test:unit",
      "beforeCommand": null,
      "afterCommand": "npm run test:unit",
      "decision": "register",
      "decidedAt": "2026-12-26T00:00:00.000Z",
      "scopeFingerprint": "<对脚本、命令与适用验证项完整定义计算的范围指纹>"
    }
  ]
}
```

- 文件顶层必须为 `version: 1`、与该变更目录一致的 `changeId` 与 `decisions` 数组；每条 `id` 是唯一的 `D<N>`（正整数、不带前导零），必有合法检查键、候选/脚本字段、非空适用验证项、合法的 ISO 8601 `decidedAt` 与非空 `scopeFingerprint`。无效文件会让 `acu verification` 与 `check-decision` 拒绝工作，绝不用它关闭缺口。
- `decision` 只能是 `register` 或 `not-applicable`。`register` 的 `afterCommand` 必须等于 `candidateCommand`，且只在显式确认后把 `acu/config.yaml` 的 `checks.<checkKey>` 差量改为该值；`not-applicable` 的 `afterCommand` 必须等于 `beforeCommand`，不修改配置。`beforeCommand` 未登记时为 `null`。
- 决定的作用范围包含 `checkKey`、候选/脚本名与正文、候选命令、决定后命令以及适用验证项的完整定义。脚本、命令、登记或适用验证项变化后，旧记录的 `current` 与候选状态重新计算；未决、明确不适用、已登记是不同状态。不适用只关闭当前候选的登记问题，仍需实际 `acu verify` 证据；登记可能使旧证据因输入变化过期，也需重新运行。
- 相关规则见 [CLI 参考：检查登记预检](../guide/cli.md#检查登记预检-checkregistration) 与 [CLI 参考：acu check-decision](../guide/cli.md#acu-check-decision)。

## `review.md`（审核报告）

`acu/changes/<change-id>/review.md`，`/acu-review` 的产物，始终是当前最新一轮报告。复审顺序固定为**先归档、再撰写、最后校验**：先用 `acu review-archive --change <change-id>` 把当前完整报告原样归档到 `acu/changes/<change-id>/review-history/NNN.md`（`001.md`、`002.md`……，已有历史不可覆盖），再撰写新一轮 `review.md`，最后运行 `acu validate --change <change-id>`。审核自身不修改、覆盖或删除已归档旧报告。旧格式当前审核属于需要迁移的旧活跃变更：不得为迁移补写轮次/阻塞编号、改写旧结论或改成通过；`acu review-archive` 可把旧原文逐字节原样保留为历史，再由新报告独立核对当前证据，旧格式历史不纳入新报告的稳定阻塞编号关闭链。

```markdown
# 审核报告：<change-id>

- 结论：通过
- 轮次：1

## 审核范围与基线

- 比较基线：<Git 基线提交短 SHA，以及纳入审核的工作区改动>
- 不计入：与本次变更无关的既有代码、用户未提交改动。

## 规范轴

- REQ-<AREA>-001「<需求标题>」：<满足 / 不满足，依据与证据>。
- 任务 T1：<已完成并满足验证标准 / 未满足>。
- 漏实现、偏离、多做未要求的行为：无。

## 质量轴

- 项目原则：<符合 / 违反项>
- 可读性与复杂度：<结论与理由>
- 边界条件与错误处理：<结论与理由>
- 安全：<结论与理由>
- 测试质量：<测试先行的失败证据、边界覆盖与断言有效性>

## 已配置检查

- `<checks.test 命令>`：通过（退出码 0）。

## 补充验证

- `<实际运行但未登记为已配置检查的命令>`：通过（退出码 0）；验证项 V1；执行记录 E1。

## 验证证据

- V1：当前通过；证据：E1（执行记录，退出码 0）。

## 外部与观察验收

- V2：未运行；外部前提缺失：环境变量 ACU_E2E_URL 未设置；存在可用的真实浏览器尚未确认。

## 旧阻塞关闭核对

无（首轮审核，无上一轮阻塞项）。

## 阻塞项

无

## 建议项

无
```

也可以写 `- 结论：阻塞`；此时 `## 阻塞项` 必须列出至少一个具体阻塞项。

规则：

- 一级标题必须在第一个非空行；结论行必须紧跟标题（中间只允许空行），且全文件只有一个结论行：`- 结论：通过` 或 `- 结论：阻塞`。
- 新格式报告在结论后写 `- 轮次：<正整数>`：首轮为 1，每开始新一轮先 `acu review-archive --change <change-id>` 归档旧报告，新报告轮次递增 1。`acu validate` 通过公开入口校验当前报告与 `review-history/` 的轮次连续性；历史缺失、轮次回退或旧报告被改写会以 `review.history-missing` / `review.history-ahead` 等错误要求补齐原文，不能删除旧项或改写旧结论。
- 新格式报告必须包含 `## 旧阻塞关闭核对`：首轮写「无（首轮审核，无上一轮阻塞项）。」；复审时上一轮**每个**阻塞项都要逐项出现且只出现一次，写 `B1：已关闭。证据：……` 或 `B1：未关闭。证据：……`。`证据：` 必须写可核对的具体依据（`文件:行号`、测试/命令与结果、退出码、执行记录编号或提交号等）；遗漏、只写“已处理”“已修复”或含糊省略都会被拒绝。已关闭的旧项不得仍列在 `## 阻塞项`；未关闭的旧项必须保留为当前阻塞项。
- 阻塞项使用稳定编号 `B1：`、`B2：`……（如 `- B1：……`），同一报告内不得重复；新问题必须用从未使用过的更大编号，同一问题回归沿用原编号。历史报告引用不存在的编号、非法格式编号或轮次会被校验拒绝。旧格式首轮报告（无轮次行、稳定编号，且可缺少新增的补充验证/验证证据章节）仍保持结构可读并能原样归档为历史，不因迁移被改写；活跃旧报告不能直接继续作为当前通过依据，需先原样保留旧报告，再由新审核独立核对当前证据；已归档历史不得改写。
- 审核只报告问题，不取消任务勾选、不自行新增任务，也不直接重开任务。已勾选任务实际未完成或验证不实时，在同一条 `B#` 阻塞中写 `不实任务：T#；关联验证项：V#`，两者必须存在且相互关联；无效引用会被 `review.unknown-task-reference`、`review.unknown-verification-reference`、`review.false-task-without-verification`、`review.false-task-verification-mismatch` 等错误拒绝。仅证据过期、未运行或失败时只写验证项阻塞与 `关联验证项：V#`，不写「不实任务：」；任务重开只能由实现阶段依据最新审核执行。
- 必须包含七个二级章节：`## 规范轴`、`## 质量轴`、`## 已配置检查`、`## 补充验证`、`## 验证证据`、`## 阻塞项`、`## 建议项`，每节都有实际内容；`## 阻塞项` 与 `## 建议项` 写“无”或列表。已配置检查、本次补充验证与证据状态必须分开呈现。存在外部或观察类验证项时还必须包含 `## 外部与观察验收` 并逐项覆盖；没有时可以省略或写“无”，缺少必要的外部章节会被 `acu validate` 拒绝。已配置检查、本次补充验证、验证项证据与外部/观察验收必须分开呈现。
- `## 阻塞项` 为“无”（也接受只含一个列表项的 `- 无`）、全部必需验证项当前都有适用的通过证据（`currentlyVerified` 为 true）且没有验证阻断时，才允许结论为“通过”；有阻塞项、缺失验证项、未运行、失败、过期或未决检查登记时结论必须是“阻塞”，并且必须修复后复审、更新本报告。没有“有条件通过”。
- `## 规范轴` 必须写出验收依据（需求编号、验收场景、小改动流程中提案的预期结果，或缺陷修复流程中提案的预期结果与 `diagnosis.md`）。
- `## 已配置检查` 必须逐项记录 `acu/config.yaml` 中实际配置的 `checks.test`、`checks.typecheck`、`checks.lint`、`checks.build`：实际运行的命令与结果证据（如“通过（退出码 0）”）。没有配置的检查可以省略，也可以如实写“未配置”，但不得把它们写成通过结果，也不得把未配置命令的成功实跑放进本节。
- `## 补充验证` 记录本次变更实际运行并取得执行记录、但不属于已配置检查的验证：写出确切命令、结果、对应验证项与当前执行记录编号（如 `执行记录 E1`）。未登记但真实运行且有记录的补充验证不因不在配置中而被判成编造；没有记录的手写“通过”、人工说明或外部描述不能充当工具执行证据。
- `## 验证证据` 必须逐项覆盖任务清单的全部验证项，写出 `acu verification --change <change-id> --json` 计算的当前状态（未运行 / 当前通过 / 失败 / 证据过期）与当前执行记录编号（`currentEvidence`）。当前通过或失败必须引用当前记录（例如 `V1：当前通过；证据：E1`）；手写的通过、旧记录、错误类型或人工证据不能满足工具执行验证项。
- `## 外部与观察验收` 必须逐项核对环境为外部或接受观察证据的验证项：写出当前状态、`prerequisiteStatus` 与每条前提（已满足 / 缺失 / 未知；缺失时写出缺少的环境变量名，只写名称不写值）、观察者与当前证据编号（执行记录 `E#` 或观察记录 `O#`）。当前观察证据为 `observer: agent` 时必须写“代理观察”，为 `user` 时写“用户观察”，不得写反；`需要用户确认：是` 的验证项只有 `userConfirmed` 为 true 的当前记录才算通过。外部前提缺失、待用户确认或未运行都必须阻塞，不能用本地测试桩、手写通过或风险接受替代。
- `acu validate` 与 `acu archive` 会用 ACU 统一计算的验证状态核对报告：证据、配置或输入在审核后发生变化，或存在任何验证阻断时，通过结论不再有效，归档停止。旧活跃变更缺少新格式验证项、当前证据或新审核时还会以 `migration.required` / `archive.migration-required` 阻止继续；必须经用户确认补录、由实现阶段取得新证据、由审核阶段原样保留旧报告后写新审核，不能自动改写旧产物或把旧结论升级为证据。审核只写当前 `review.md`（旧报告归档只由 `acu review-archive` 新建历史文件），不修改任务、证据、配置、实现或已归档历史。
- 建议包含 `## 审核范围与基线`，写明比较基线与排除项。
- 模板与检查清单：`skills/acu-review/references/review-template.md`。

## `config.yaml`（项目配置）

`/acu-init` 写入 `acu/config.yaml`，必须是合法 YAML 顶层映射：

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

- `version` 必须为整数 `1`；`language` 为非空字符串；`project.name` 与 `project.summary` 为非空字符串。
- `checks` 可选，只允许 `test`、`typecheck`、`lint`、`build` 四个键，存在时必须是非空字符串；未配置的项不要写空字符串。`checks` 只登记当前经用户确认的现有命令；检查配置是当前配置事实，后续阶段每次从真实项目重新读取。没有的检查省略对应键，不把“尚未配置”写进 `project.summary` 或 `conventions` 当作长期结论。
- `acu/config.yaml` 的 `checks` 只在用户明确确认后由 `acu check-decision ... --decision register --confirm` 差量修改目标键；不得由候选存在、脚本出现、预检或技能自动写入。明确不适用不改配置，也不豁免 `acu verify` 的实际验证义务。
- `conventions` 可选，必须是字符串数组。
- 模板：`skills/acu-init/references/config-template.md`。

## `acu/constitution.md`（项目原则）

由 `/acu-init` 写入的中文项目原则，只记录长期适用、约束规范、设计、实现与审核的原则与约定，不记录当前是否存在 `package.json`、脚本或检查是否已配置等会随实现变化的事实；这些当前配置事实以 `acu/config.yaml` 与各阶段从真实项目的读取结果为准。`/acu-review` 的质量轴会对照它检查。模板见 `skills/acu-init/references/constitution-template.md`。

## `acu/agents/`（Agent 约定层）与 ACU 受管区块

`/acu-init` 写入两份约定文档，并在 `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）里维护 ACU 受管区块，把后续 Agent 导航到 `acu/`。它们由 `/acu-init` 确认后写入，不参与 `acu validate`。

- `acu/agents/work-items.md`：工作项约定——工作项就是 `acu/changes/<change-id>/` 的变更，状态由 `acu status` 推断；ACU 0.1 不对接外部 issue tracker，也不使用 `.scratch/`。模板见 `skills/acu-init/references/work-items-template.md`。
- `acu/agents/domain.md`：ACU 领域文档的读取规则。探索前读 `acu/GLOSSARY.md` 与 `acu/adr/`；文件不存在时静默继续，不主动建议创建。模板见 `skills/acu-init/references/domain-template.md`。
- `AGENTS.md`（已有 `CLAUDE.md` 时也包括它）里的 ACU 受管区块：`<!-- acu-workflow:start -->` … `<!-- acu-workflow:end -->`。区块列出 ACU 的目录、入口技能与 `acu/agents/`，并要求先解析本地 CLI（根 `package.json` 的 `bin` 中 `acu` 入口与 `node_modules/.bin/acu`）；只有本地入口不存在时才回退 npx，不能只凭 `acu` 不在 PATH 中判定没有本地 CLI。已有区块就原位刷新，不重复追加，标记外的正文保持不变。模板见 `skills/acu-init/references/entry-block-template.md`。
- `acu/specs/`、`acu/changes/`、`acu/archive/`：`/acu-init` 与 `acu init` 都会确保它们存在；空目录写入 `.gitkeep`。

边界：

- 仓库根目录的 `GLOSSARY.md`、`docs/adr/` 与 `docs/agents/` 属于其它工作流，ACU 不读也不写。
- `acu/GLOSSARY.md`、`acu/adr/` 是按需产生的 ACU 领域文档，`/acu-init` 不创建、不修改。
- ACU 没有 triage 阶段，不生成 `triage-labels.md` 或 triage 标签表，也不写 `### Triage labels` 小节。
- `acu update` 会刷新同一个 ACU 受管区块，不会动区块外的正文或 `## Agent skills` 等其它工作流的区块。

## 原型（可选）：`prototype/`

`/acu-prototype` 的产物只写入 `acu/changes/<change-id>/prototype/`，并在 `prototype/NOTES.md` 记录要验证的问题与判断标准、操作步骤、观察、结论与后续决定。结论回写规范或设计；原型代码不进入正式产品。见 `skills/acu-prototype/references/NOTES.md`。

## 归档目录

`acu/archive/<change-id>/` 保存归档时的整份变更目录（提案、规范增量、设计、任务、审核与原型），内容不再修改。`acu archive <change-id>` 成功时：

- 规范增量已并入 `acu/specs/<capability>/spec.md`；
- 缺陷修复流程的 `diagnosis.md` 已校验有效且状态为 `已修复`；未修复、受阻或诊断记录无效时拒绝归档；
- `acu/changes/<change-id>/` 已不存在；
- 归档目录与该变更 ID 不重名，目标已存在时拒绝覆盖。

`acu archive --json` 成功输出示例：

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
