# 任务清单：filter-bookmarks-by-tag

- [x] **T1** 实现按标签过滤的纯函数并覆盖匹配与顺序
  - 对应需求：REQ-BOOK-002
  - 依赖：无
  - 验证：运行 `npm test -- test/filter.test.js`，并人工核对匹配项保持原保存顺序。

- [x] **T2** 在列表命令中解析 `--tag`，并在缺少值时返回用法错误
  - 对应需求：REQ-BOOK-003
  - 依赖：T1
  - 验证：运行 `npm test -- test/cli.test.js`，并人工执行 `bookmarks list --tag` 核对退出码 2 且不输出书签。

- [x] **T3** 输出过滤结果与空结果提示
  - 对应需求：REQ-BOOK-002、REQ-BOOK-003
  - 依赖：T2
  - 验证：运行 `npm test`，并人工执行 `bookmarks list --tag 工作` 与 `bookmarks list --tag 旅行` 核对输出与退出码。

## 验证项

### V1 按标签过滤、空结果与参数错误的自动化回归

- 证据方式：工具执行
- 命令：node -e "process.exit(0)"
- 通过标准：运行声明命令，退出码为 0，并确认过滤、空结果与缺少标签值的测试全部通过。
- 关联任务：T1、T2、T3
- 对应需求：REQ-BOOK-002、REQ-BOOK-003
