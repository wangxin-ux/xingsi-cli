---
name: xingsi
description: 把星思云站（xs.xinxinyuntu.top）的 GPT、Gemini、Kimi、GLM 等模型接入 WorkBuddy：注册或登录、支付宝充值或使用兑换码、自动建 Key、写入模型配置，也可查余额、充值、同步模型和还原。仅在用户明确要求安装、配置或管理星思云站时使用。
---

# 星思云站 · WorkBuddy 接入

所有操作都用本目录的 `scripts/xingsi.mjs` 完成，需要 Node.js 18.19 以上。`PATH` 里没有 `node` 时，用 WorkBuddy 自带的：`~/.workbuddy/binaries/node/versions/*/bin/node`（Windows 为对应目录下的 `node.exe`）。

## 规则

- 不要在对话里索要密码、邮箱验证码或 API Key。这些只在脚本打开的本机网页里填写。
- 不要读取或展示 `~/.xingsi/config.json` 和 WorkBuddy 的 `models.json`，里面有 Key。
- 兑换码可以由用户在对话里给出，用 `--code` 传入。兑换前用户会在网页里看到内容并确认。
- 付款只在网页里由用户自己完成，不要代为付款，也不要催促。
- 不要自动运行 `test`，它会产生少量费用。
- 用户没有同意时，不要加 `--replace`。

## 首次接入

```bash
node <skill_dir>/scripts/xingsi.mjs setup --background [--code <兑换码>]
node <skill_dir>/scripts/xingsi.mjs wait --timeout 90
```

1. `setup` 返回 `status: "done"` 说明之前已经配置过，直接汇报结果。
2. 返回 `status: "waiting"` 时，浏览器会自动打开。告诉用户在网页里注册或登录，再用支付宝付 ¥9.9 首充包。也可以在网页里点「前往套餐商城」买套餐，或填兑换码。账户已有余额或套餐时会直接进入下一步。没有自动打开就把 `url` 给用户，这个地址只能在本机使用。
3. 接着运行 `wait`。仍返回 `waiting` 就再运行一次，网页 30 分钟内有效，不要重新运行 `setup`。
4. 完成后告诉用户：添加了哪些模型（`models`）、余额（`balance`）或套餐（`subscriptions`）。
5. `restartRequired` 为 `true` 时，提醒用户完全退出 WorkBuddy 再打开。
6. 有 `keptExisting` 时，说明这些同名模型保留了用户原来的配置，问用户要不要改用星思云站。同意后运行 `sync --replace`。
7. `unsupported` 里的模型不能在 WorkBuddy 使用，例如 Claude 只支持 Anthropic Messages 协议。

## 其他命令

| 用户想做什么 | 命令 |
| --- | --- |
| 查余额、套餐 | `status` |
| 充值 | `recharge` |
| 又买了兑换码 | `setup --background --code <兑换码>`，再运行 `wait` |
| 更新模型列表 | `sync` |
| 只保留部分模型 | `sync --models <id1,id2>` |
| 查看计费分组 | `groups` |
| 换计费分组 | `setup --background --group <编号>`，再运行 `wait` |
| 测试模型 | `test --model <id>` |
| 移除星思云站的模型 | `restore` |

结果都是 JSON。`status` 为 `error` 时，把 `error` 的内容告诉用户。
