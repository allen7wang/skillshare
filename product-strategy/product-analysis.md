# 技册 Skillbook · 产品分析

> 编写日期：2026-11-28。外部数据的访问日期均为 2026-11-28。「估算」表示推算，「待核实」表示未找到一手来源。返回 [摘要](README.md)。

## 1. 问题与使用场景

同时使用多个 AI 编码工具（Claude Code、Codex、Cursor、OpenCode 等）时，skills、agents、规则、MCP 和 hooks 会出现四个问题：

- **重复维护**：同一份代码审查清单要在每个工具的目录里各放一份，改一次就要同步多处。
- **跨机器漂移**：换一台电脑，环境就不一样了。
- **安全**：从网上装的 skill 可能带有提示注入或恶意脚本。
- **团队分发**：新成员要从聊天记录里复制指令。

场景：

| 场景 | skillshare 的做法 |
| --- | --- |
| 一处修改，多个工具生效 | `skillshare sync` 用符号链接把源目录分发到各个工具。内置 79 个目标定义（`internal/config/targets.yaml`、`internal/sync/`） |
| 在工具里新写的 skill 收回源目录 | `skillshare collect`（`cmd/skillshare/collect.go`） |
| 换电脑 | 通过 Git 远端 push / pull（`internal/git/`） |
| 安装前检查安全性 | 静态、数据流、跨 skill、完整性、元数据等多个分析器；发现严重问题时阻止安装（`internal/audit/`、`cmd/skillshare/audit.go`） |
| 更新时保护本地修改 | `check --diff` 显示安装后的改动，`update` 默认跳过已修改的 skill（`cmd/skillshare/check_diff.go`） |
| MCP、Hooks、Plugins、记忆 | `internal/mcp/`、`internal/hooks/`、`internal/plugin/`、`internal/memory/` |
| 图形界面 | Web 控制台（`internal/server/`、`ui/`）、终端 TUI（`cmd/skillshare/*_tui.go`）、上游桌面 App |

## 2. 用户画像

| 画像 | 描述 | 核心需求 | 与 fork 的关系 |
| --- | --- | --- | --- |
| **A. Allen（内部）** | 产品经理，同时使用多个 AI CLI，工作台中有 18 个项目 | 在任何设备上看到自己的 skills，随手整理 | Fork 的唯一用户 |
| **B. 多工具开发者** | 每天在 2 个以上 AI 编码工具之间切换 | 一次修改到处生效，换电脑能带走 | 上游 CLI 和桌面 App 已满足 |
| **C. 团队负责人** | 5–30 人，团队成员用不同的工具 | 统一分发、上线前审计、新人入职 | 上游项目模式已部分满足；治理层面是付费机会 |

## 3. 核心功能与差异化

### 3.1 上游能力（fork 在 v0.27.0 左右的水平）

- **同步方式**：符号链接加双向同步（sync / collect），不生成副本。这是它和 rulesync 这类生成式工具最大的区别。
- **管理范围**：skills、agents、规则或指令、MCP、hooks、plugins、记忆，支持全局和项目（`.skillshare/`）两种范围。
- **安全审计**：安装和更新前自动审计，可配置阈值（`internal/config/audit_threshold_test.go`），在 CI 中可用 `setup-skillshare` Action。
- **安全边界**：MCP 设置只接受用 localhost 或 IP 访问的控制台，用来防止 DNS 重绑定攻击（`internal/server/handler_restart_upgrade.go` 中的 `mcpRequestAllowed`）。重启和升级要求同源访问。
- **上游后续新增，fork 尚未包含**：
  - v0.28–v0.33 共十几个版本，包括自定义主题、项目模式下的 Codex hooks 信任、MiniMax Code 目标等。

### 3.2 Fork 独有内容（36 个文件）

| 类别 | 文件 |
| --- | --- |
| 网页运行包 | `ui/src/components/PagesConnection.tsx`（填写服务地址）、`ui/src/lib/pagesService.ts`、`ui/src/api/http.ts`（API 基础地址）、`ui/src/App.tsx`、`ui/src/lib/basePath.ts`、`ui/vite.config.ts` |
| 测试 | `PagesConnection.test.tsx`、`pagesService.test.ts` |
| 文案 | 11 个 `ui/src/i18n/locales/*.json`，9 份 `README*.md` |
| 发布 | `.github/workflows/publish-web.yml`、`.github/pages.json`、`scripts/github-pages.py`、`website/` 下 2 个文件 |

**结论：**

- Fork 唯一的差异是「从工作台用浏览器远程访问控制台」。
- 受上游安全边界限制，远程只能做 skills 浏览和整理这类操作。MCP、Hooks、Plugins 仍然必须回到原服务界面。工作台卡片已经如实标注了这一点。

## 4. 竞品对比

| 产品 | 许可 / 热度 | 平台 | 覆盖范围 | 价格 |
| --- | --- | --- | --- | --- |
| **skillshare（上游）+ Skillshare App** | MIT，3,393 star；App 48 star | CLI：macOS / Linux / Windows；桌面 App | skills、agents、规则、MCP、hooks、plugins；符号链接；审计 | 免费 |
| **vercel-labs/skills + skills.sh** | MIT，41,164 star | CLI（`npx skills`）+ 网页目录 | 以安装和发现 skill 为主 | 免费 [1] |
| **rulesync** | MIT，1,660 star | CLI | 规则、MCP、命令、子 agent、skills、hooks、权限；可在工具之间互相转换，支持 20 多个工具 | 免费 [2] |
| **Ruler** | MIT，3,002 star | CLI | 合并规则并写入各个 agent；`--skills` 分发 skill；提供 CI 校验 | 免费 [2] |
| **Tessl Registry** | 商业 SaaS | Web + CLI | skill 包管理、安全评分、策略、审计日志、SSO | 免费版；团队版每月 $100（不按席位）；企业版询价（二手来源）[3] |

star 数为 GitHub API 在 2026-11-28 的读数。

**原生收敛：** Codex、Cursor、Copilot、VS Code 和 Gemini CLI 都读取 `.agents/skills` 目录；Cursor 还提供了 `/migrate-to-skills`（二手来源 [1]）。工具之间的「格式差异」正在消失，同步工具的护城河会转向审计、团队分发和多机管理。

## 5. 现状评估（fork）

| 维度 | 评估 |
| --- | --- |
| 成熟度 | 上游测试很充分：fork 中有 669 个 Go 测试文件、99 个前端测试文件。上游发版极快，2026-11-11 到 11-26 共 12 个版本。 |
| 同步债 | 落后 339 个提交（任务简报写的是约 318，2026-11-28 实测为 339）。改动散布在 36 个文件里，其中 README 和 i18n 是上游的高频修改区，冲突概率高。 |
| 技术债 | `http.ts` 的 API 基础地址和 `App.tsx` 外层组件是侵入式改动。上游重构路由或 API 层时会直接冲突。 |
| 安全 | 远程控制台需要开放 CORS，服务地址存在浏览器 `localStorage` 中。fork 保留了上游的本地保护。暴露面靠 tailnet 限制。上游后续的审计改进 fork 都还没有。 |
| 依赖风险 | 上游是单一维护者主导，新功能由维护者亲自实现（见 CONTRIBUTING）。路线图不受外部控制。 |

## 6. 路线图建议（围绕 fork 的去留）

| 时间 | 做什么 | 怎么验证 |
| --- | --- | --- |
| **3 个月** | ① 撤回 8 份翻译版 README 和官网的改动，同步到 v0.33.0。② 按 `proposals/TEMPLATE.md` 提交「Pages 模式」提案。③ 用量盘点。 | 同步耗时少于 30 分钟；提案拿到 `approved` 标签；远程控制台每周使用 ≥ 3 次 |
| **6 个月** | 提案获批：等上游实现后归档 fork。未获批：把网页运行包改成独立仓库 `skillshare-web` 中的补丁，从上游标签构建，fork 只保留 CI。 | Fork 改动面 ≤ 5 个文件，或者为 0 |
| **12 个月** | 把精力从「工具」转向「内容」：把自己的 PM 工作流整理成 skills 包（例如本目录这套产品分析结构），通过 skillshare 或 skills.sh 发布。 | 安装量和 star 数（见商业化实验 4） |

## 来源

[1] Agent Skills 标准与采用情况（二手汇总）：https://www.paperclipped.de/en/blog/agent-skills-open-standard-interoperability/ ；https://agentscamp.com/guides/skills/agent-skills-open-standard
[2] developertoolkit.ai，《One Rules Source for Every Agent: AGENTS.md, Ruler and rulesync》：https://developertoolkit.ai/en/ecosystem/frameworks/rules-sync/
[3] Tessl 定价（二手汇总，待核实）：https://stackpick.net/pricing/tessl/ ；https://agentskillsmarketplace.dev/
