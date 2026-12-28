# Layer 产物与检查报告协议 v1

工作台 v4.0.0 新增按路径保存的 `payload.files`，沿用 `schemaVersion: 1`。在「检查」中点「导出含源码的检查记录」。只有当前查看的版本和检查所属候选一致，且运行状态为 `ready`，才附带源码。其余情况可以「导出检查」，报告中的 `artifact` 为 `null`。

```bash
npm run verify -- docs/sample-report.json
npm run verify -- /path/to/layer-report.json
```

第一条命令检查仓库内的 [v1 线上历史样本](../docs/sample-report.json)。第二条命令的路径换成自己的 JSON 文件。退出码 0 表示报告通过当前规则，1 表示记录无效或运行未确认通过。校验器不执行报告里的源码。

## 怎样读报告

| 对象 | 关键字段与语义 |
| --- | --- |
| [导出包](../lib/report.ts) | `runId` 标识一次运行，`attempt` 标识最后一次尝试，`artifactId` 指向对应候选。另含运行状态、场景、模型返回的 token 合计、耗时、可选产物及各次检查 |
| [Artifact](artifact.schema.json) | `kind` 为 `webapp`，`id` 是保存的候选 ID，`parentId` 是基准版本 ID，首版为 `null`。`payload` 保存该快照的应用源码 |
| [Check](check.schema.json) | 每项绑定 `runId`、`artifactId`、`attempt`。来源为 `server`、`browser` 或 `fixture`。结果为 `pass`、`fail` 或 `unknown`。可附预期、实测值，`evidenceRefs` 当前为空数组 |

[产物协议](artifact.schema.json)通过 `oneOf` 区分三种互斥的源码结构。

| 版本 | `payload` 的结构 |
| --- | --- |
| v4 React 工程 | `files` 以 `src/` 下的相对路径为键，值为完整源码字符串。必须含 `src/App.jsx` 和 `src/styles.css`。`html`、`css`、`js` 三个顶层字段固定为空字符串 |
| v3 React 工程 | `react.app`、`react.view`、`react.logic`、`css` 分别对应 `src/App.jsx`、`src/components/View.jsx`、`src/logic.js`、`src/styles.css`。`html` 和 `js` 为空字符串 |
| 旧 HTML 工程 | 非空 `html`、`css`、`js` 三段源码 |

追改时的 `files` 和 `remove` 描述模型提出的增量修改。Worker 合并后，报告中的 `payload.files` 保存该版本**全部应用源码**，不含删除清单。要获取入口、依赖清单和构建配置，请用「导出 React ZIP」。新版校验器兼容旧报告，旧版校验器需更新才能读取 v4 载荷。

以咖啡点单为例，录制回放的来源是 `browser`，规则名为「录制 · 用例 ID」，预期和实测值可同时为 `¥25`。导出包不含完整录制步骤、会话 Cookie 或对话，但源码、观测及报错里仍可能出现用户输入。对外提供前请审阅。

## 校验范围

[命令行校验器](../scripts/verify.mjs)检查结构和 ID 关联，确保不同尝试不复用候选。若附带 v4 源码，校验器还会按当前[文件规则](../lib/file-policy.ts)和[依赖目录](../lib/catalog.mjs)静态核对模块图。它不构建工程，也不重放浏览器操作。判定通过时只看最后一次尝试，要求状态为 `ready`、所列检查全部通过，并具备结构、渲染、异常检查及对应日志场景的必需观测。早期失败记录可用于追溯修复过程。

保存新版本时，Worker 还会按[项目中的录制用例](../lib/acceptance.ts)核对是否缺项和实际文字是否相符。导出包中的 `recordedRules` 仅包含最后一次回放的规则名与预期。校验器逐一核对它们与实测值，能发现漏项或错值。若清单和检查被同时修改，离线报告无法独立确认项目原有的用例，也无法证明观测值真实。Remix 直接复制源码，没有新验收记录，仅凭副本的 `ready` 状态不能通过离线校验。

## 复用检查协议

为其他产物定义独立的载荷结构，沿用运行、尝试、候选及父版本的关联。用独立规则计算预期值，有原始证据时填入 `evidenceRefs`，无法观测时保留 `unknown`。扩展校验器时可参考[合成样本和故障对照](../tests/fixtures)，同时验证正确实现能通过、已知错误能被发现。
