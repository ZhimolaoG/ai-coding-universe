# `AGENTS.md` / `CLAUDE.md` 的 ACU 受管区块

`/acu-init` 在入口文件中维护这一段 ACU 受管区块；它与 `acu init`、`acu update` 写入的是同一对起止标记，三方都从本模板渲染正文。把下面代码块的内容写入：

```markdown
<!-- acu-workflow:start -->
## ACU 工作流

本项目使用 AI Coding Universe（ACU）中文工作流，状态保存在 `acu/`：

- 项目配置：`acu/config.yaml`；项目原则：`acu/constitution.md`。
- 每次变更独立：需求与 `spec.md`、`tasks.md` 都在 `acu/changes/<change-id>/`；归档：`acu/archive/<change-id>/`。不维护或合并主规格，代码是唯一事实源。
- 领域术语：`acu/GLOSSARY.md`；架构决定：`acu/adr/`。
- Agent 约定：`acu/agents/work-items.md`（工作项约定）、`acu/agents/domain.md`（领域文档读取规则）。

本包提供的入口技能：{{ENTRY_SKILLS}}。

只在用户显式调用对应的 `/acu-*` 入口技能时进入阶段；每个阶段结束都要展示摘要、等待用户确认，不要自动进入下一阶段。

运行 ACU 命令（`validate`、`status`、`archive`）前，先解析本地 CLI；不要只检查 `acu` 是否在 PATH 中：

1. 查看根 `package.json` 的 `bin` 字段中名为 `acu` 的入口。若声明了，就按该路径直接运行（ai-coding-universe 仓库自身是 `node ./dist/cli.js <子命令>`）；入口是构建产物但当前不存在时，先按项目说明构建，不要改用 npx。
2. 若不存在上一步的入口，检查 `node_modules/.bin/acu`（Windows 下为 `node_modules/.bin/acu.cmd`）；存在就直接运行它。
3. 只有以上本地入口都不存在时，才回退到 `npx --yes ai-coding-universe <子命令>`。

优先使用本地 CLI，避免重复下载，并确保校验的是当前仓库对应的版本。
<!-- acu-workflow:end -->
```

## 写入规则

- `AGENTS.md` 总写；已有 `CLAUDE.md` 时也写 `CLAUDE.md`；两个都不存在时创建 `AGENTS.md`。
- 受管区块由 `<!-- acu-workflow:start -->` 与 `<!-- acu-workflow:end -->` 圈定，标记外正文逐字节保持不变。
- 已有同一对标记时只替换标记之间的内容；没有标记时追加到文件末尾，并与上文空一行。
- 标记缺失一半、重复或顺序颠倒时报错并停下，请用户手工修复，不要猜。
- 只保留一份受管区块；已有就原位刷新，不重复追加。
- 入口技能清单按当前已安装的 ACU 入口技能生成：`/acu-init` 把代码块里的 `{{ENTRY_SKILLS}}` 替换为当前已安装的 ACU 入口技能清单（写法如 `` `/acu-init`、`/acu-help` ``：每个名字前后加反引号，用顿号分隔）；不要原样写入占位符。
