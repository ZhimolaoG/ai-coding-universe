# `acu/config.yaml` 模板与字段说明

`acu/config.yaml` 是 ACU 唯一的项目配置。它必须是合法 YAML，顶层是映射；所有值都由用户确认后写入，不编造未发现的命令或结果。

## 字段

| 字段 | 是否必需 | 规则 |
|---|---|---|
| `version` | 必需 | 整数 `1`（不能是字符串或其它数字） |
| `language` | 必需 | 非空字符串，例如 `zh-CN` |
| `project.name` | 必需 | 项目名称，非空字符串 |
| `project.summary` | 必需 | 一句话项目摘要，非空字符串 |
| `checks` | 可选 | 映射；可含 `test`、`typecheck`、`lint`、`build`，存在时必须是非空字符串。没有的命令直接省略该键，不要写 `""` 或 `null` |
| `conventions` | 可选 | 字符串数组，每条是一条约定的简洁陈述 |

未知的顶层字段不参与校验；若要扩展，先在对话中说明并取得用户确认，避免与后续 ACU 版本冲突。命令里含冒号、`#` 等 YAML 特殊字符时，用引号包住整个命令。

## 完整示例（按项目事实增删）

```yaml
version: 1
language: zh-CN
project:
  name: example-project
  summary: 一个用于演示 ACU 配置的示例项目。
checks:
  test: npm test
  typecheck: npm run typecheck
  lint: npm run lint
  build: npm run build
conventions:
  - 所有文档使用中文
  - 行为变更先写失败测试
  - 一个提交只对应一个已确认的变更
```

## 最小合法示例

```yaml
version: 1
language: zh-CN
project:
  name: example-project
  summary: 一个用于演示最小 ACU 配置的示例项目。
```

## 生成时注意

- `checks` 只记录当前经用户确认、项目中真实存在的检查命令；当前没有或尚未确认的检查直接省略该键，不写空字符串、`null`，也不写进 `project.summary` 或 `conventions` 当作长期结论。检查配置是会随实现变化的当前事实，后续阶段每次从真实项目（`package.json`、`Makefile` 等）重新读取；已有并经确认的命令仍按原规则逐项写入对应键，不要因为某项缺失而省略其它已确认的命令。
- 先用 `package.json` 的 `scripts`、`Makefile`、`pyproject.toml`、`Cargo.toml` 等事实推断候选命令，再由用户确认。不要为了填满四个检查项而写入不存在的命令。
- 语言字段使用 BCP 47 风格标签（如 `zh-CN`、`en-US`），与 `language` 字段本身保持英文标识。
- 更新模式先展示现有完整内容，只改用户确认的行；保留其它键、注释和顺序。不要自动重排或规范化整份 YAML。
- 写完后按 `AGENTS.md` 受管区块的本地 CLI 规则运行 `validate`；只有本地入口不存在时才用 `npx --yes ai-coding-universe validate` 回退。如实报告结果；CLI 不可用时说明本次未运行自动校验。
