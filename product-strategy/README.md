# 技册 Skillbook · 产品与商业化分析（摘要）

> 编写日期：2026-11-28。外部数据的访问日期均为 2026-11-28。「估算」表示推算，「待核实」表示只找到二手来源。
> 本目录只属于 allen7wang/skillshare 这个 fork，不代表上游 [runkids/skillshare](https://github.com/runkids/skillshare) 的观点。
> 详细内容：[产品分析](product-analysis.md) · [商业化分析](commercialization.md)

## 一句话定位

Allen 私有工作台里的「技能同步管理前端」：在任何浏览器中查看和整理自己同步到各 AI CLI 的 skills、agents 和规则。它是开源 skillshare 的个人部署分支，不是独立产品。

## 目标用户

- **主要用户**：Allen 本人。同时使用 Claude Code、Codex 等多个 AI CLI，在工作台「技册」卡片中访问，只能经 tailnet 进入。
- **潜在用户**：跨工具、跨电脑维护 skills 的开发者和小团队。这部分用户由上游的 CLI 和桌面 App 直接服务。

## 当前阶段

| 项目 | 状态 |
| --- | --- |
| 上游 | runkids/skillshare：v0.33.0（2026-11-26），3,393 star，MIT 许可。另有桌面 App skillshare-app |
| Fork | 基于上游 2026-10-27 的 `d70d276b`（约 v0.27.0），**比上游多 10 个提交、少 339 个提交** |
| Fork 独有内容 | GitHub Pages 网页运行包：控制台连接已部署的 HTTPS 服务，需要 CORS；同时发布文档站。共改动 36 个文件，包括 9 份 README 和 11 个语言文件 |
| 工作台 | 「技册 Skillbook」卡片，版本标为 fork。卡片注明「本地保护操作需原服务界面」 |

## 关键结论

1. **Fork 的价值上限是结构性的。** 上游有意把 MCP、Hooks、Plugins 和重启升级限制为本地或同源访问，这是防 DNS 重绑定攻击的设计。远程控制台只能做其中一部分，而且不应该绕过这层保护。
2. **维护成本在快速上升。** 上游两周内发了 12 个版本，fork 已落后 339 个提交。Fork 改动了 9 份 README 和 11 个语言文件，上游每次改文案都会产生冲突。
3. **工具本身无法收费。** 同类工具（vercel-labs/skills、rulesync、Ruler、上游 skillshare）都是 MIT 许可、免费。愿意付费的只有团队治理层面，例如 Tessl 的团队版每月 $100。
4. **标准正在收敛。** Codex、Cursor、Copilot 和 Gemini CLI 都开始读取 `.agents/skills` 目录，「同步」这件事本身的痛点会逐渐变小。价值正转向审计和团队分发。
5. **上游的贡献路径很清楚。** 新功能先提 issue 和 proposal，拿到 `approved` 标签后由维护者实现。AI 辅助的贡献可以接受，但提交者必须能解释每一行代码。

## 推荐模式

**作为内部工具使用，向上游提案，并缩小 fork 的改动面，最终取消 fork。**

- 工具本身不做商业化。
- 如果要变现，可以考虑两个方向：
  - 「PM 工作流 skills 内容包」；
  - 小团队 AI 编码环境落地咨询。
- 两个方向都直接基于上游，不依赖 fork。

## 接下来三件事

1. **缩小改动面后同步到 v0.33.0。** 撤回对 8 份翻译版 README 和官网的改动，只在 README.md 保留入口。网页运行包相关代码集中在少数文件中。
2. **按上游 CONTRIBUTING 提交 issue 和 proposal**，主题是「可配置服务地址的静态控制台（Pages 模式）」。获批后由维护者实现，fork 随之归档。
3. **两周用量盘点。** 统计远程控制台、本地控制台、CLI 和桌面 App 各自的使用次数。如果远程控制台用得很少，就停用网页运行包。
