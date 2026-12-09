# 变更日志收集与模板渲染

本规范定义 `semifold-changelog` 的元数据收集、两阶段模板渲染、默认格式与 release marker 读写契约。

## 1. 职责拆分与元数据收集

- Changelog 生成拆分为两层：
  1. **元数据收集**：通过 `gix` 与可选 `ForgeClient` 收集每个 changeset 的 `CommitContext`（`sha`、7 位确定性 `short_sha`、`author` 姓名、可选 `web_url`，**严禁暴露 author email**）与 `PullRequestContext`；GitHub PR 查询失败时记录结构化诊断并降级为 `pull_request = None`，不中断 `version`。
  2. **纯模板渲染**：接收不可变 `ChangelogContext`，不持有 Git 句柄、HTTP/Forge 客户端或全局配置。
- `PackageChangesetContext` 在收集层通过 `[tags]` 将 package 条目上的 tag 解析为最终展示栏目 `section`（未指定或未配置 tag 时归入 `Changes`）；bump 不进入 changelog context。
- `ChangesetContext.summary` 保留原文；`summary_paragraphs` 按一个或多个空行划分段落并保留段内物理行顺序。

## 2. 两阶段模板渲染（`[changelog]`）

- 配置支持 workspace 级可选字符串模板 `[changelog].template`（整块 package release block）与 `[changelog].changeset-template`（单条 `PackageChangesetContext`）；首版不支持模板文件或 package 级覆盖。
- 缺省任一字段时回退到内置默认模板；`smif init` 显式写入与运行时 fallback 同源的默认模板，避免两份默认值漂移。
- **两阶段渲染**：
  1. 单条阶段：以 `release`、`package`、`section`、`changeset` 为根变量渲染每条 changeset；
  2. 整体阶段：按 `section` 与 changeset ID 稳定顺序聚合 renderer 内部视图 `sections[*].{name, entries}`（其中 `entries[*]` 包含原始 `changeset`、`section` 与预渲染 `content`），再以 `release`、`package`、`changesets`、`dependency_updates`、`sections` 为根变量渲染整体 release block。用户若直接遍历 `changesets` 则视为显式绕过 `changeset-template`。
- 在 `prepare_release`（含 `version --dry-run`）中以 MiniJinja strict undefined 模式各编译一次并复用于全部包；编译错误、未定义变量、空单条输出、空整体输出或输出含保留 marker 均在任何文件写入前返回带 package、changeset（适用时）、模板类型和位置的结构化错误。

## 3. 内置默认格式

- **单条 changeset**：独立 Markdown 列表项；同一段内物理换行规范化为单个空格，续段以空行分隔并缩进 4 空格保留在同一列表项内；空行不生成纯空格伪段落；首段末尾附 commit / PR 元数据；有续段时在末段后留一个空行再接下一列表项。
- **依赖传播条目**：由 `ReleaseReason::DependencyPropagation` 进入发布闭包的包，由默认整体模板渲染为独立 `### Dependencies` 区段（如 `- Update <pkg> to <version>.`），不伪装为用户 changeset，也不使用 changeset tag。

## 4. Semifold Release Marker 与兼容读写

- `CHANGELOG.md` 骨架与历史归 Semifold 管理，模板只产出本次 release block。新建文件以 `# Changelog` 开头；已有文件必须有唯一可定位的根标题，新 block 插在根标题之后并保留全部历史。
- 保留 marker 格式：

```markdown
<!-- semifold:release version=1.2.0 -->
...
<!-- semifold:release:end -->
```

- **写入兼容策略**：仅当配置了任一自定义模板或目标文件已包含 Semifold marker 时，为新 block 包裹 marker；从未启用模板且无 marker 历史的文件保持无 marker 原格式以保证字节兼容。文件一旦出现 marker，即使后续移除自定义模板也持续为新 block 写入 marker。
- **读取策略（`read_latest_changelog`）**：优先解析第一组完整 marker 并返回去除 marker 后的正文；无 marker 的旧文件回退到 `# Changelog` + 首个 `## ` 标题解析。marker 缺失配对、嵌套、重复开启或版本无效必须返回解析错误，不得猜测恢复。
