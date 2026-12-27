# Layer · AI 应用工坊

[打开在线工作台](https://layer-build-studio.bws52673.chatgpt.site) · [设计与取舍](docs/design.md) · [验证记录与测试方法](docs/verification.md) · [可迁移的检查协议](contracts/README.md)

用自然语言生成一个可以当场操作的小应用，继续提出修改，再决定保留哪一版。无需注册。可以查看源码、下载单文件 HTML，或导出带有实际观测值的 JSON 检查记录。

**试用建议**　打开首页，选择「API 日志分析」并发送。示例只是可编辑的需求文本，每次都会向模型请求新代码。也可以直接输入「做个分账器，可调整总金额、人数和小费比例，人数为 0 时提示」。

## 两轮看出差别

1. 在第一版筛选 `checkout`。示例中会剩下 3 行，其中 2 行为 5xx，失败率为 66.7%。
2. 在对话中点「添加请求去重开关」并发送。在新版里重新选择 `checkout` 并打开开关。A 的最新事件成功，B 的最新事件失败，结果应变成 2 行、50.0%。
3. 打开「检查」，看倒序日志、跨服务同名请求和空数组的观测值。切到「源码」可复制 HTML。
4. 打开「历史版本」预览 v1，点「恢复此版本」后刷新。从 v1 继续改配色，会得到以 v1 为父版本的 v3。v2 仍可查看。

手机上用底栏在「对话」和「工作区」间切换。项目通过当前浏览器的匿名 Cookie 找回。请使用虚构数据，勿输入真实日志、密钥或个人信息。

## 本地运行

已用 Node.js 24 和 npm 验证。请使用 Node.js 22.13 以上版本，推荐 24。无需开通线上数据库。离线测试无需模型密钥。

```bash
git clone https://github.com/7913ASD/layer-ai-studio.git
cd layer-ai-studio
npm ci
npm test
npm run verify -- docs/sample-report.json
npm run typecheck
npm run lint
cp .env.example .dev.vars
```

在本地 `.dev.vars` 中填写自己的 `DEEPSEEK_API_KEY`。留空也能启动、运行测试和验证错误处理。应用不会用静态页面冒充生成。

```bash
npm run build
npm run db:local
npm start
```

按终端提示打开本地地址。`npm run db:local` 向空的本地 D1 应用初始迁移，**只需执行一次**。本地状态位于 `.wrangler/state`。之后修改代码可以用 `npm run dev` 热更新，或重新 build 后 start。修改数据结构时同步更新 `db/schema.ts` 并通过 `npm run db:generate` 生成新迁移。

## 生成和验收

```mermaid
flowchart LR
  U[React 工作台] -->|需求与基准版本| W[Worker]
  W -->|预占额度| S[(D1)]
  W -->|结构化生成| M[DeepSeek]
  M --> V[结构检查]
  V -->|候选| I[隔离预览]
  I -->|启动观测和场景用例| G{结果核对}
  G -->|通过且修订号一致| S
  G -->|首次可修复错误| W
  G -->|未确认或再次失败| K[保留旧版]
  S -->|当前快照| U
```

- **生成**　React、TypeScript 和 Vinext 提供单页工作台。Worker 使用 DeepSeek Chat Completions 的 JSON 输出，返回标题、摘要及独立的 HTML、CSS、JS 片段。追改从当前版本读取源码，恢复旧版后不会把撤销的版本继续带入模型上下文。
- **检查**　服务端检查字段、资源和文档结构。浏览器在单独的 iframe 里观察页面渲染和启动错误。只有从 API 日志示例开始的项目才运行约定的业务用例。普通项目的三项检查不能证明业务逻辑全部正确。
- **修复**　格式错误、截断、启动错误或业务断言失败，最多再请求一次。未能完成观测时仅重试浏览器检查。鉴权失败、上游限流和超时直接停止。修复前后用不同的候选 ID，结果分别保留。
- **提交**　通过后将不可变快照写入 D1，使用批量事务、当前修订号和候选 ID 保护版本指针。恢复只移动指针并增加修订号。相同请求 ID 返回原来的运行记录，掉线后可从已保存的候选继续检查。生成请求超过 120 秒会在后续读取时标记为中断。
- **持久化**　项目、对话、检查与可用版本在服务端保存。工作台读取最近 100 轮记录。匿名 Cookie 有效期 30 天，可从首页删除项目。清理 Cookie 或换设备会失去入口。生成页内的业务输入和临时状态不会随版本保存。

## 目录

| 路径 | 内容 |
| --- | --- |
| [app/page.tsx](app/page.tsx)、[lib/use-studio.ts](lib/use-studio.ts) | 首页、预览、源码、检查、历史和断线恢复 |
| [worker/index.ts](worker/index.ts)、[lib/service.ts](lib/service.ts) | 同源 API、访客归属、运行状态、事务和配额 |
| [lib/provider.ts](lib/provider.ts) | 模型指令、输出解析、服务错误与用量 |
| [lib/preview.ts](lib/preview.ts) | 沙箱文档、私有消息通道、交互动作与预期结果 |
| [db](db)、[drizzle](drizzle) | Drizzle 表定义与 SQL 迁移。运行时使用 D1 参数化 SQL |
| [contracts](contracts)、[tests](tests) | 可导出的协议、离线断言、负对照、服务端测试 |

## 运行边界

**访问与数据。** 写请求检查同源，服务器只存随机 Cookie 的摘要。知道项目 URL 不代表可以访问。需求、基准代码和必要的修复反馈会发送到 DeepSeek。生成代码只在浏览器执行，服务端不运行用户脚本。预览使用仅启用 `allow-scripts` 的 iframe，宿主设置 CSP 限制外链、网络、嵌套页面和表单。浏览器反馈只用于当前会话的质量提示，无法独立证明安全性。沙箱不能彻底防止资源耗尽或自身导航。下载后的 HTML 脱离 iframe，运行前请审阅代码。

**费用。** 服务端使用 `DEEPSEEK_API_KEY`，默认模型为 `deepseek-flash`，可用 `DEEPSEEK_MODEL` 覆盖。单次最大输出 4096 tokens，超时 50 秒。每个匿名会话每 10 分钟固定窗口 5 次，全站每日 40 次（UTC），累计 100 次。每次请求模型前原子预占额度，自动修复也计入。可通过 `LAYER_DAILY_LIMIT` 和 `LAYER_TOTAL_LIMIT` 修改，设为 0 可停止新调用。次数上限不等于金额上限。达到上限后已有版本仍可查看。密钥只放 Worker Secret 或本地忽略文件。

**部署。** 线上使用 Sites 的 Vinext 脚手架、Worker 和 D1。独立仓库不绑定已有托管项目。重新部署需绑定名为 `DB` 的 D1，依序应用 `drizzle/` 中的 SQL 并配置自己的服务端密钥。仓库中的 `.openai/hosting.json` 只声明绑定类型。脚手架相关构建和本机预览入口位于 `scripts/`。

**取舍。** 首版聚焦原生 JS 小应用。单文件让预览、复制、下载与回退使用同一份代码，也限制了网络访问、外部包和生成后端的能力。接下来最值得做的是增加可复用的交互测试模板，以及在独立执行环境里复核高风险产物。
