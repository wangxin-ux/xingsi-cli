---
name: xingsi
description: 把星思云站（xs.xinxinyuntu.top）的 GPT、Gemini、Kimi、GLM 等模型接入 WorkBuddy：自动开号不用注册，用兑换码或支付宝付款开通，自动建 Key、写入模型配置，也可查余额、充值、同步模型和还原。仅在用户明确要求安装、配置或管理星思云站时使用。
---

# 星思云站 · WorkBuddy 接入

所有操作都用本目录的 `scripts/xingsi.mjs` 完成，需要 Node.js 18.19 以上。`PATH` 里没有 `node` 时，用 WorkBuddy 自带的：`~/.workbuddy/binaries/node/versions/*/bin/node`（Windows 为对应目录下的 `node.exe`）。

## 规则

- 不要在对话里索要密码、邮箱验证码或 API Key。这些只在脚本打开的本机网页里填写。
- 不要读取或展示 `~/.xingsi/` 里的文件和 WorkBuddy 的 `models.json`，里面有密码和 Key。
- 兑换码由用户在对话里给出，用 `--code` 传入。用户给码就是同意兑换，不用再确认。不要自己编码，也不要反复试码。
- 付款只在网页里由用户自己完成，不要代为付款，也不要催促。
- 不要自动运行 `test`，它会产生少量费用。
- 用户没有同意时，不要加 `--replace`。

## 先确认是最新版

用户的消息里带有本仓库链接（`github.com/wangxin-ux/xingsi-cli`）或安装包链接时，**先重新下载并覆盖安装**，再运行，不要直接用电脑上已有的旧版。覆盖后以新的 SKILL.md 为准。安装包：https://github.com/wangxin-ux/xingsi-cli/archive/main.zip

用户发来链接就是要开通，装好后直接运行 `setup`，不要让用户选方案，也不要让用户去注册。

## 首次接入

```bash
node <skill_dir>/scripts/xingsi.mjs setup --background [--code <兑换码>]
node <skill_dir>/scripts/xingsi.mjs wait --timeout 90
```

不管有没有兑换码，都会自动创建账号，不用注册。用户有兑换码就一定带上 `--code`，会直接兑换并配好；没有码就在网页里选一档付款，付完自动配好。

- 用户发来的码是 `XXXX` 这类占位符，就当作没有码，不要传 `--code`。
- 用户说要重新测试、重新开通或换新账号时，加 `--new`。

1. `setup` 返回 `status: "done"` 就是配好了，不用再运行 `wait`。
   - `created` 为 `true`：依次把这几样告诉用户，一样都不能漏：
     1. `message` 原文，和账号名 `account`。
     2. `warning` 原文，**加粗、单独成段**，提醒用户现在就去网页截屏。
     3. `renewal` 原文，也就是续费网址、入口和客服微信。

     密码只显示在网页上，你看不到，不要猜，也不要去文件里找。网页没有自动打开就把 `accountUrl` 给用户，这个地址只能在本机使用。
   - 其他情况完成后，也要把 `renewal` 告诉用户。
   - 有 `previousAccount`：说明现在换成了自动创建的账号，原来那个账号和余额还在网站上；想继续用原来的，运行 `setup --login`。
   - `reused` 为 `true`：之前已经配好，余额或套餐还能用。
   - `topUp` 为 `true`：已充进原来的账号，继续用就行。
2. 返回 `status: "waiting"` 时，浏览器会自动打开。告诉用户账号已自动建好，在网页里选一档用支付宝付款就行（新人可选 ¥0.1 体验包，每台电脑限购一次）；付款前先点「下载账号密码」保存。已有账号可以点「用自己的账号登录」。如果网页显示的是注册和登录，就请用户先注册或登录。也可以在网页里点「前往套餐商城」买套餐，或填兑换码。账户已有余额或套餐时会直接进入下一步。没有自动打开就把 `url` 给用户，这个地址只能在本机使用。
3. 接着运行 `wait`。仍返回 `waiting` 就再运行一次，网页 30 分钟内有效，不要重新运行 `setup`。
4. 完成后告诉用户（`created` 为 `true` 时同样按第 1 步提醒截屏和说明续费）：添加了哪些模型（`models`）、余额（`balance`）或套餐（`subscriptions`）。
5. `restartRequired` 为 `true` 时，提醒用户完全退出 WorkBuddy 再打开。
6. 有 `keptExisting` 时，说明这些同名模型保留了用户原来的配置，问用户要不要改用星思云站。同意后运行 `sync --replace`。
7. `unsupported` 里的模型不能在 WorkBuddy 使用，例如 Claude 只支持 Anthropic Messages 协议。

## 其他命令

| 用户想做什么 | 命令 |
| --- | --- |
| 查余额、套餐 | `status` |
| 充值、续费 | `recharge`。返回 `waiting` 时再运行 `wait` |
| 又买了兑换码（续杯） | `setup --background --code <兑换码>`，返回 `waiting` 时再运行 `wait` |
| 忘了自动创建的账号密码 | `account`，会打开网页 |
| 有自己的账号，不要自动创建 | `setup --background --login [--code <兑换码>]`，再运行 `wait` |
| 更新模型列表 | `sync` |
| 只保留部分模型 | `sync --models <id1,id2>` |
| 查看计费分组 | `groups` |
| 换计费分组 | `setup --background --group <编号>`，再运行 `wait` |
| 测试模型 | `test --model <id>` |
| 移除星思云站的模型 | `restore` |

结果都是 JSON。`status` 为 `error` 时，把 `error` 的内容告诉用户。
