# `AGENTS.md` / `CLAUDE.md` 的 ACU 受管区块

`/acu-init` 在入口文件中维护这一段 ACU 受管区块；它与 `acu init`、`acu update` 写入的是同一对起止标记。把下面代码块的内容写入：

```markdown
<!-- acu-workflow:start -->
## ACU 工作流

本项目使用 AI Coding Universe（ACU）中文工作流，状态保存在 `acu/`：

- 项目配置：`acu/config.yaml`；项目原则：`acu/constitution.md`。
- 主规格：`acu/specs/<能力>/spec.md`；活跃变更：`acu/changes/<change-id>/`；归档：`acu/archive/<change-id>/`。
- 领域术语：`acu/GLOSSARY.md`；架构决定：`acu/adr/`。
- Agent 约定：`acu/agents/work-items.md`（工作项约定）、`acu/agents/domain.md`（领域文档读取规则）。

本包提供的入口技能：`/acu-init`、`/acu-discuss`、`/acu-spec`、`/acu-prototype`、`/acu-tasks`、`/acu-implement`、`/acu-review`、`/acu-commit`、`/acu-push`、`/acu-help`。

只在用户显式调用对应的 `/acu-*` 入口技能时进入阶段；每个阶段结束都要展示摘要、等待用户确认，不要自动进入下一阶段。
需要校验或查看状态时运行 `acu validate`、`acu status`；没有本地 `acu` 时使用 `npx --yes ai-coding-universe <子命令>`。
<!-- acu-workflow:end -->
```

## 写入规则

- `AGENTS.md` 总写；已有 `CLAUDE.md` 时也写 `CLAUDE.md`；两个都不存在时创建 `AGENTS.md`。
- 受管区块由 `<!-- acu-workflow:start -->` 与 `<!-- acu-workflow:end -->` 圈定，标记外正文逐字节保持不变。
- 已有同一对标记时只替换标记之间的内容；没有标记时追加到文件末尾，并与上文空一行。
- 标记缺失一半、重复或顺序颠倒时报错并停下，请用户手工修复，不要猜。
- 只保留一份受管区块；已有就原位刷新，不重复追加。
- 入口技能清单按当前已安装的 ACU 入口技能生成；上面的十个是当前包的标准清单。
