# 双语文档站与 Agent 文档入口

本规范定义 `@semifold/docs`（[docs](../../docs)）的技术架构、双语路由、写作与术语规范、Agent 文档投影、CLI Skill 单源生成以及静态部署校验。

## 1. 技术栈与静态部署边界

- 技术栈：Next.js 16（`output: 'export'`，产物 `docs/out`）、Fumadocs Core/UI/MDX、React 19、Tailwind CSS 4、TypeScript strict mode、Bun canary（见 [docs/package.json](../../docs/package.json)）。
- 首页、页脚和简单布局优先使用 Tailwind utilities；全局 CSS 仅保留框架导入、主题 token 与确有复用价值的跨组件样式。不 fork Fumadocs 核心布局、sidebar 或 search dialog。
- 静态部署至 GitHub Pages（[.github/workflows/docs-deploy.yaml](../../.github/workflows/docs-deploy.yaml)），不依赖 Node server、cookie locale 或运行时 rewrite。
- 视觉与可访问性：所有页面包含版权与 AGPL-3.0-only 许可页脚；根 `<html>` 声明 `data-scroll-behavior="smooth"`；320px/360px/390px 移动端无整体横向溢出（代码块与宽表格容器内滚动）；使用无阴影小尺寸品牌 SVG 与官方生态图标；目标满足 WCAG 2.2 AA。

## 2. 双语路由与内容事实来源

- **唯一双语正文来源**：`docs/content/docs/en` 与 `docs/content/docs/zh`（禁止编辑旧 Rspress 目录 `docs/docs`）。
- 路由契约：英文为无前缀 canonical（`/`、`/docs/...`），中文使用相同 slug 加 `/zh`（`/zh/`、`/zh/docs/...`）；两个显式 route tree 共享同一 page renderer，Fumadocs i18n fallback 为 `null`。
- 语言切换按同 slug 显式映射，绝不产生 `/en/docs/...`；每页输出 `canonical`、`hreflang="en"`、`hreflang="zh-CN"`、`x-default` 与 `alternate`（`text/markdown`）。
- 搜索使用静态 ZBSearch（`staticGET` + `staticClient`），按当前 locale 过滤。
- **事实优先级**：已发布版本公开 CLI/配置行为 → `.agents/specs/` 规范 → 已通过的领域/fixture/CLI 测试 → Rust 类型与公开 SDK → changeset/changelog。未完成能力（如配套 Vite bundler）不得写成可用功能。
- 面向用户的公开文档默认推荐 `latest`；仅在兼容性边界标注起始版本（如 `Since v0.3.0`，不暴露 `rc` 序号）。

## 3. 信息架构与写作术语规范

- **首页定位**：聚焦“跨语言单仓库的版本与发布”，紧凑展示四个内置生态与插件扩展入口，不在首页展开各生态技术细节（由 `workspace` 模块承载），不把内部架构细节或非交互兼容写成产品主卖点。
- **模块分工**：`getting-started`、`workflow`、`workspace`、`versioning`、`automation`、`plugins`、`configuration`、`commands`、`agents`、`agent-tasks`、`concepts` 按用户任务与查询意图组织（`docs/lib/agent-docs.ts` 同步维护各分组的双语标题）；`commands` 为独立逐命令查询模块（含 `/docs/commands/reference`），侧栏与标题使用本地化任务名称，slug 与正文命令保留原文；旧 `reference/cli` 保留静态迁移页。旧 Rspress URL 均已映射到对应正式页面，清单见 [docs/migration/legacy-urls.md](../../docs/migration/legacy-urls.md) 与 [docs/lib/legacy-redirects.ts](../../docs/lib/legacy-redirects.ts)。
- **零开发上下文禁区**：公开页面、首页与 `agent-tasks/` 严禁出现内部实现与研发上下文，包括内部 crate/类型/错误变体名（`gix`、`libgit2`、`WorkspaceGraph`、`EcosystemAdapter`、`PublishPackageContext`、`DuplicatePackageId`、`Project::load`、`Forge`、`push adapter`）、仓库贡献者说明（如本仓库构建环境约束、`AGENTS.md`、PRD）、重构阶段措辞（“首个版本”“当前实现”“仍按既有”）以及内部评审辩护。
- **术语、文风与单点维护**：
  - 统一使用 `smif`（首次出现说明 `semifold` 等价长名称）；安装文档须按渠道区分二进制名（独立安装脚本仅安装 `semifold`/`semifold.exe`，npm 与 Cargo 同时提供 `smif` 与 `semifold`），且不列出不存在的分发渠道（如 PyPI）。命令、flag、配置 key 与路径保留原文。
  - 中文正文使用自然工程中文，首次出现重要概念时括注英文检索词；统一使用“一个仓库 / 整个仓库”（不用“一座仓库 / 整座仓库”）、“预演（dry-run）”（不混用“模拟运行”）、“Pull Request / PR”（不混用“拉取请求”），避免直译腔（“消费变更集”“版本修改后工作”“清单事实”“候选修改”等），也不用“用中文解释”等自我指涉表述。
  - 跨页通用说明只在一处维护并通过链接复用：GitHub 错误诊断统一维护在 `automation/github-actions.mdx`（各命令页仅说明自身致命/警告边界）；通用发布与 pre-check 细则维护在 `workflow/publish.mdx` 与 `configuration/reference.mdx`，不在各生态页重复粘贴。
  - 启用 GitHub Actions 的首次发布默认路径只展示“提交 changeset → 合入自动维护的 release PR”，并在首次运行前明确仓库 Actions 读写与建 PR 权限以及软件包仓库凭据前置条件。

## 4. Agent 文档入口与 Skill 生成

- **Markdown 投影**：
  - `/llms.txt`：单个 H1，以英文按任务分组的索引为主体，链接 `/zh/llms.txt`、`/llms-full.txt` 与 Skill。
  - `/zh/llms.txt`：单个 H1，独立索引中文页面，禁止 fallback。
  - `/llms-full.txt`：保留双语全文兼容。
  - `/markdown/{en,zh}/{slug}.md`（根页为 `index.md`）：从 Fumadocs processed Markdown 同源静态生成，保留标题、描述、语言和原网页 URL，正文相对链接解析为原网页绝对 URL（代码字面量保持原样）。
- **CLI Skill 单源生成**：
  - `docs/content/docs/{en,zh}/agent-tasks/*.mdx` 是版本相关任务指南的唯一手写来源（frontmatter 声明 `skillTask`、`skillCommands` 与摘要 `description`）。
  - 在 `docs/` 运行 `bun run generate:skill`（[docs/scripts/generate-skill.mjs](../../docs/scripts/generate-skill.mjs)）确定性生成并同步三类受控产物：
    1. `crates/semifold/assets/skill/tasks.json`
    2. `crates/semifold/assets/skill/SKILL.md`（与 [skills/semifold/SKILL.md](../../skills/semifold/SKILL.md) 一致）
    3. `crates/semifold/locales/{en,zh}.toml` 末尾的标记生成区块（指南正文同样经 `t!` 读取）
  - 禁止手改生成产物；生成器拒绝双语任务/命令不一致、相对链接和不支持的 MDX 语法，且 `--check` 只报漂移不写文件。

## 5. 验证与测试约定

- Bun 专用测试统一使用 `docs/scripts/*.test.mjs` 通过 `bun test` 运行，不混入 Next 应用的 TypeScript 编译环境。
- 无构建校验（默认开发与 CI 必跑）：在 `docs/` 运行 `bun run test:agents` 与 `bun scripts/check-locales.mjs`。
- 完整静态站点校验：`bun run docs:check`（包含 `typecheck`、安装脚本测试、agent/skill 校验、locale parity、Next 静态构建与 `check-static-output.mjs`）；因包含静态构建，本地仅在用户明确允许构建时运行，否则交由 CI。
