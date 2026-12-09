# CLI、MCP、技能发现与分发

本规范定义 `crates/semifold` 终端渲染、参数与交互契约、PR comment、MCP server、离线 `smif skill` 协议以及 N-API / `@semifold/cli` 与安装脚本分发。

## 1. 终端展示与输出流边界

- 人类可读输出统一经 `Terminal` 与只读 presentation model 渲染，禁止各命令散落 `println!` 或用 `log::error!` 替代用户错误处理；两个二进制入口（`smif`、`semifold`）复用同一 CLI 执行函数。
- **输出流契约**：
  - 正常结果、静态表格、成功摘要写 `stdout`；动态进度、warning、error、debug、恢复建议写 `stderr`。
  - `indicatif` 仅作为 `Terminal` 内部 `ProgressReporter` 适配器：非 TTY / CI / 测试退化为无光标控制序列的稳定 plain 输出；遵守 `NO_COLOR`、`TERM=dumb` 与 ASCII 降级。
  - 动态区域活动时日志经统一协调输出；外部命令若任一流继承终端（inherited stdout/stderr），子进程运行期间暂停动态进度，退出后再渲染最终状态。post-version 批处理明确声明顺序执行与去重后的目标 package 列表，并通过回调逐命令上报状态。
  - 表格与键值列按 Unicode 显示宽度计算 padding，颜色在列宽计算后应用（package 强调色、version 版本色、四态语义色）。
  - 中文 CLI 文案优先使用短句、逗号或句号，避免用分号串联状态或提示（保留外部错误与协议原文除外）。
  - `--debug` 严禁打印完整配置、GitHub event、headers、环境变量、token 或命令环境。

## 2. 全局 `--dry-run`

- `--dry-run` 是所有命令共享的副作用边界：正常完成参数解析、规划、校验、模板渲染与只读查询，但禁止写/删 Semifold 管理文件、修改 registry/Forge、写 GitHub PR comment。
- 唯一例外：配置中显式声明 `dry-run = true` 的外部命令允许调用 `CommandRunner`，且报告必须区分已执行与已跳过。
- `init`、`commit`、`status --comment`、MCP 写工具与 `skill export` 均遵守该边界，并在输出开头与结尾明确标注未应用副作用。

## 3. 参数优先与无 `--non-interactive` 交互契约

- CLI 不提供 `--non-interactive` 开关。交互提示（`inquire`）仅作为参数缺省时的终端便利回退，所有交互输入必须有可发现的等价 CLI 参数。
- 参数完整时严禁读取 stdin 或打开 prompt；参数不完整且 stdin/终端不可交互时立即返回本地化错误并指出缺失项及等价参数（不等待、不静默用隐藏默认值）。布尔选项提供互斥正反参数，可空集合提供显式空参数：
  - `init`：`--target`、`--resolvers` / `--no-resolvers`、`--base-branch`、`--release-branch`、`--default-tags` / `--no-default-tags`、`--github-actions` / `--no-github-actions`、`--allow-non-root`。
  - `commit`：`--name`、可重复 `--summary` / `-m`（按序以空行拼为独立段落）、可重复 `--package PACKAGE[=LEVEL]`、`--level`、`--tag` / `--no-tag`。

## 4. `status` GitHub PR Comment

- `status --comment`（`-c`）与 `publish --github-release`（`-r`）默认均为 `true`，仅在 GitHub Actions 环境中自动生效、CI 外自动忽略，可在 CI 中显式传 `=false` 关闭。
- 独立 Markdown presentation：有发布计划时直接展示摘要与版本表（不折叠）；空计划用 note 说明合入后工作流仍会发布已准备版本。
- 通过 GitHub PR Files API 相对 base 检测并分页拉取当前 PR 引入/变更的 changeset（`.changes` / `.changesets` 根目录非 removed 的 `.md`），避免受 shallow checkout 影响或误把 base 已有 changeset 归因给当前 PR；全量 `ReleasePlan` 仍为版本表真值。
- 含稳定隐藏 marker，仅更新 Semifold 自己创建的 comment（兼容迁移旧标题）；commit SHA 输出裸文本不包反引号以便 GitHub 自动链接。
- 评论读写失败为非致命 warning（不改变退出码）：单条客户端错误保持单行；含 API 错误、权限提示或文档链接时，首行仅表达失败操作，后续事实使用缩进且带 `Error` / `Hint` / `Documentation` 语义标签。

## 5. MCP Server

- 传输层启动前不严格加载 `Project`；handler 持有固定范围 `ProjectLocator` 与无状态 `SemifoldService`，每次工具调用刷新项目，使配置错误成为结构化 tool error 而非启动失败或进程退出。`-C` / `--project-root`（保留 `--cd` 别名）限定仓库目录，严禁调用 `set_current_dir()`。
- 仅声明已实现的 `tools` capability，server version 取自真实 package version；`stdout` 仅承载 MCP frame，日志写 `stderr`。
- 四个结构化 CRUD 工具（均返回 JSON `structuredContent`，失败返回 `isError = true` 含稳定 `code` 与本地化 `message`，并在 handler 边界捕获可 unwind panic 转为 `INTERNAL_ERROR`）：
  - `get_changeset`（可选 `id`，缺省按 id 排序返回全部）
  - `create_changeset`（无隐藏默认 tag；同名同内容幂等返回 `existing`，内容冲突返回 `CHANGESET_CONFLICT`）
  - `update_changeset`（固定 `id` 全量替换，需匹配 SHA-256 `revision`，不提供局部 patch 或 rename）
  - `delete_changeset`（固定 `id`，需匹配 `revision`）
- 同一 MCP server 内写操作串行化，锁中毒自动恢复；原子写/替换确保失败不残留临时 `.md` 文件。全局 `--dry-run` 下验证全部规则并返回 `planned`、不写盘。

## 6. 离线技能发现（`smif skill`）

- 提供 `smif skill list`、`smif skill get <task>`、`smif skill export --output <dir>`，支持 `--language en|zh`（缺省时将系统中文 locale 归一为 `zh`，其余为 `en`）。
- 所有 `skill` 子命令（`list`、`get`、`export`）均在项目发现之前执行：离线、无配置 I/O、无 hook、无需 Git 或初始化。
- 成功时 `stdout` 输出单个 JSON 对象 `{ protocolVersion: 1, cliVersion, language, data }`（不混入 banner 或样式）；错误沿用 CLI `stderr` 与非零退出码：
  - `list`：`data` 为 `[{ task, summary }]`；
  - `get`：`data` 为 `{ task, commands, instructions }`（`instructions` 合并共享规则与所选任务指南，`commands` 为可用于 `<command> --help` 的命令路径）；
  - `export`：`data` 为 `{ output, files: ["SKILL.md"], written }`（`output` 为规范绝对路径，dry-run 时 `written: false`）。
- `export` 仅写入显式输出目录，要求父目录存在且输入与规范路径为有效 Unicode，拒绝覆盖已有路径（含悬空符号链接）；写入失败保留已建目录与部分写入文件供排查，不递归删除。
- 仓库分发的 [skills/semifold/SKILL.md](../../skills/semifold/SKILL.md) 仅保留单文件发现入口（不再附带 references），内嵌任务资产与 locale 区块由文档单源生成（见 [双语文档站与 Agent 入口](documentation.md#4-agent-文档入口与-skill-生成)）。

## 7. N-API（`@semifold/cli`）与官网安装脚本

- `semifold-napi`（[crates/semifold-napi](../../crates/semifold-napi)）使用 N-API 8 同步导出 CLI 入口与退出码；`@semifold/cli`（[packages/cli](../../packages/cli)）提供 `smif` 与 `semifold` bin，直接转发 `process.argv.slice(2)` 给 napi-rs 生成的 loader，不维护第二套 target 加载逻辑。
- 六个支持 target（macOS / Linux glibc / Windows 的 x64 与 arm64）声明在 [packages/cli/package.json](../../packages/cli/package.json)；**不提交**生成的 `npm/` 临时平台目录，也不加入 workspace 或 changeset。
- `@semifold/cli` 通过 `depends-on = ["semifold"]` 与 Rust CLI 联动版本，并以 `semifold:post-version` script 在版本写入后重新生成 loader。CI 发布流水线（[.github/workflows/semifold-ci.yaml](../../.github/workflows/semifold-ci.yaml)）在发布前必须显式运行 `create-npm-dirs`、`artifacts`、`check:artifacts`、`check:packs`，并在 `prepublishOnly` 使用 `napi prepublish -t npm --no-gh-release`（GitHub Release 仍由 Semifold 统一管理）。
- **官网 Unix / Windows 安装脚本**（[docs/public/install/install.sh](../../docs/public/install/install.sh)、[docs/public/install/install.ps1](../../docs/public/install/install.ps1)）：仅安装 `semifold` / `semifold.exe`（`smif` 与 `semifold` 双二进制由 npm `@semifold/cli` 与 `cargo install semifold` 提供，无 PyPI 分发包）；支持可选版本（兼容 `X.Y.Z` 与 `vX.Y.Z`）及独立安装目录（默认 `$HOME/.local/bin`）；未传版本时动态查询 GitHub Releases 中最新稳定 `semifold-vX.Y.Z` 标签（**禁止**使用仓库级 `/releases/latest` 或硬编码 fallback 版本）；解析或下载失败必须中止，不得把错误响应写入可执行文件。测试见 `docs/scripts/install.test.mjs` 与 `install.ps1.tests.ps1`。
