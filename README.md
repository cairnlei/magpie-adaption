# magpie-adaption-balance

为 [magpie](https://usemagpie.ai/) 中的 **AdaPtion**（`https://api.prod.adaptionlabs.ai/api/v1`）提供 **API Key 余额（积分）显示** 的供应商插件，同时接管标准的 OpenAI 兼容聊天与模型列表拉取。

## 为什么需要这个插件

- AdaPtion 的常规接口（`/dashboard/billing/*`、`/user/balance`、`/api/v1/users/me` 等）对 `pt_live_…` API Key 返回 404 或 403，因此 magpie 内置的余额探测无法识别它。
- magpie 自定义供应商原生的 `balance.method=POST` 不支持携带请求体（body）。
- AdaPtion 官方文档中的只读预估接口 `POST /api/v1/datasets/invent` 在 `estimate: true` 时会返回 `available_credits`（团队可用积分），且 **不创建数据集（`id: null`）、不启动任务、不扣积分**。

插件通过该只读预估请求获取真实余额，并在卡片上显示为 `balance`（带 `credits` 单位，不会被误当成美元金额）：

```json
{ "domains": ["academic_education"], "rows": 1, "estimate": true }
```

实测返回：

```json
{ "estimate": true, "id": null, "status": null, "estimated_credits": 1, "available_credits": 1249.931416 }
```

## 特性

- **零第三方依赖**：纯原生 ESM（`fetch`），直接跑在 magpie 自带的 Bun 插件宿主里。
- **标准聊天与模型发现**：`loader` 透传 `Bearer` API Key 到 `/api/v1`，`provider.models` 拉取 `/models` 并合并已有模型配置。
- **内置缓存与并发合并**：成功结果缓存 60 秒、错误缓存 20 秒，同一账号的并发刷新合并为一次请求，避免频繁触发上游速率限制（60 req/min）。
- **超时与取消**：单次查询超时 10 秒，并响应宿主传入的 `AbortSignal`。

## 安装与使用

### 1. 通过 GitHub 安装（推荐）

在 Magpie → 插件 → 添加插件 中输入：

```
github:GITHUB_OWNER/magpie-adaption-balance
```

或使用 CLI：

```bash
magpie plugin add github:GITHUB_OWNER/magpie-adaption-balance
```

### 2. 本地目录安装（开发调试）

```bash
magpie plugin add /path/to/magpie-adaption-balance
```

### 3. 登录 AdaPtion（录入 API Key）

由于 magpie 的插件供应商凭据存放在 `plugin-auth.json`（与 `providers.json` 中手写自定义供应商的 key 分开存储），安装插件后需要让 magpie 保存一次 API Key：

```bash
magpie plugin login adaption
# 粘贴你的 pt_live_… 开头的 AdaPtion API Key
```

或者在 Magpie 窗口：**供应商（Providers）→ AdaPtion → 登录 / Sign in**，粘贴同一个 `pt_live_…` API Key。

登录后即可在 `adaption` 供应商卡片和配额（Quota）面板看到可用积分余额。支持登录多个 AdaPtion 账号（多 API Key）并分别显示余额。

## 如果你之前已在 Magpie 里手动添加过 `adaption` 自定义供应商

如果你之前在 **Providers → Add custom vendor** 里手配过一个 id 为 `adaption` 的自定义供应商（`providers.json` 中带有 `"chat": "https://api.prod.adaptionlabs.ai/api/v1"`），插件首次 `plugin login` 时 magpie 会把它视为两个不同的来源：

- 原来的自定义 `adaption`（继续负责模型 `adaption/<model>`）
- 插件提供的 `adaption-plugin`（显示余额卡片，同时提供一套同名模型）

如果想让 **原 `adaption` 供应商直接变成插件供应商**（模型 ID 不变、合并成一张卡片，并在原供应商上直接显示余额）：

1. 先在 Magpie 里备份配置（或手动备份 `~/.config/magpie/providers.json` 和 `plugin-auth.json`）。
2. 让插件接管 `adaption`：编辑 `providers.json`，删除 `adaption` 这一条记录里的 `"chat"`（以及 `"baseAPI"`）字段，保留 `id`、`models`、`pickedFrom`、`proxy` 等你的设置，或者在 Magpie 界面里把原自定义 `adaption` 移除后用 `magpie plugin login adaption` 重新登录插件供应商。
3. 在 Magpie 窗口的 Plugins 页将本插件关闭再开启一次（或重启 magpie），让它重新加载。
4. 运行 `magpie quota` 验证：会看到 `adaption · AdaPtion · API key …xxxx  1,249.93 credits left`。

> 注：本插件只负责供应商登录、模型和余额读取，不会修改你本地的 `config.yaml`（MCode / OpenCode 的模型配置），原模型 `adaption/deepseek-v4.1-flash-1017` 可照常使用。

## 测试

```bash
node --test test/plugin.test.mjs
# 或使用 bun：
bun test
```

## 许可证

MIT
