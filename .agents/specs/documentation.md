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
- **模块分工**：`getting-started`、`workflow`、`workspace`、`versioning`、`automation`、`plugins`、`configuration`、`reference` 按用户任务组织；`commands` 为独立逐命令查询模块（含 `/docs/commands/reference`），侧栏与标题使用本地化任务名称，slug 与正文命令保留原文。旧 Rspress URL 通过静态 redirect page（含 canonical、可见链接与 HTML refresh）迁移，清单见 [docs/migration/legacy-urls.md](../../docs/migration/legacy-urls.md)。
- **术语与风格**：
  - 统一使用 `smif`（首次出现说明 `semifold` 等价长名称）；命令、flag、配置 key、`PackageId` 与路径保留原文。
  - 中文正文优先用清晰中文概念，首次出现时括注英文检索词（如“变更集（changeset）”、“发布计划（release plan）”、“软件生态（ecosystem）”），不堆叠未解释英文词，也不用“用中文解释”等自我指涉表述。
  - 公开页面与任务指南直接面向开发者写操作步骤、返回结果与必要失败恢复，不混入内部实现取舍、审查推断或泛化免责套话。
  - 启用 GitHub Actions 的首次发布默认路径只展示“提交 changeset → 合入自动维护的 release PR”，并在首次运行前明确仓库 Actions 读写与建 PR 权限前置条件。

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
