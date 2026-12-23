# 01: 可构建、可测试的 `acu` CLI 底座

**What to build:** 建立 ACU 的第一个可运行工程骨架。用户拿到仓库后可以安装开发依赖、构建 TypeScript CLI、运行测试与检查，并通过可执行文件 `acu` 看到中文帮助和版本号；任何未知命令都必须安全失败。这张票为后续所有用户可见行为提供构建与测试基础。

**Blocked by:** None (can start immediately)

**Status:** resolved
**Resolved in:** integration/acu-bootstrap @ a2ca2df（含 code review 修复）

- [x] npm 包名为 `ai-coding-universe`，提供可执行文件 `acu`，要求 Node.js 20+，发布包没有第三方运行时依赖。
- [x] 可以完成构建，并通过测试、类型检查和 lint。
- [x] `acu --help` 输出中文命令概览（列出 init、update、validate、status、archive）；`acu --version` 输出版本号。
- [x] 未知子命令或用法错误输出中文提示，退出码为 2，且不修改任何文件。
- [x] 提供可复用的临时项目目录测试夹具，后续命令可以用同一最高接缝做行为测试。
- [x] 从构建产物运行 CLI 不需要网络，也不调用模型。
