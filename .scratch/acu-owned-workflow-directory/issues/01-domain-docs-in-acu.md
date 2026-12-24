# 01: 领域文档归位到 acu/ 自有目录

**What to build:** 所有 ACU 入口技能与参考模板在需要领域文档时只认 ACU 自己的 `acu/GLOSSARY.md` 与 `acu/adr/`，不再读仓库根目录的 `GLOSSARY.md`、`docs/adr/`；这两个 ACU 文档不存在时仍静默继续。根目录的文档继续归其它工作流所有，ACU 不读也不写。

**Blocked by:** None (can start immediately)

**Status:** resolved
**Resolved in:** integration/acu-owned-workflow-directory @ fdfeb61

- [x] ACU 的入口技能（discuss、spec、prototype、tasks、implement、review、init）与参考模板中，领域文档引用都指向 `acu/GLOSSARY.md` 与 `acu/adr/`，不再出现读取根目录 `GLOSSARY.md` / `docs/adr/` 的指令。
- [x] `acu/GLOSSARY.md`、`acu/adr/` 不存在时技能静默继续，不报错、不主动创建。
- [x] 技能契约测试与相关文档断言同步更新并通过，`npm run check:skills` 通过。
