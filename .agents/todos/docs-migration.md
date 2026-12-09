# 文档站质量门禁与 Rspress 遗留清理

对应规范：[双语文档站与 Agent 文档入口](../specs/documentation.md)

## 未完成项

### 质量门禁增强（`docs/package.json` `check`）

- [ ] 增加 CLI reference 与 `clap` 命令面的 drift 检查。
- [ ] 增加文档内配置与 changeset 示例的真实 loader/fixture 校验。
- [ ] 评估是否将 390px/1440px 响应式 layout smoke test 纳入自动化检查。

### 旧 Rspress 遗留清理

- [ ] 确认全部事实与旧 URL 跳转覆盖后，删除 `docs/rspress.config.ts`、旧 `docs/docs/` 目录以及不再使用的 Rspress 专用组件或配置。
