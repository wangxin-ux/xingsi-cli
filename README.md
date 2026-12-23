# 星思云站 CLI

给 WorkBuddy 续杯：把[星思云站](https://xs.xinxinyuntu.top)的模型接进 WorkBuddy。不用注册，发一句话就能用。

## 让 WorkBuddy 自己安装

**有兑换码：** 把这句话发给 WorkBuddy，把括号里换成你的码：

> 下载这个 Skill 的最新版并覆盖安装，帮我接入星思云站，我的兑换码是（在这里填兑换码）：https://github.com/wangxin-ux/xingsi-cli/archive/refs/heads/main.zip

会自动创建账号、兑换并配好。浏览器会打开一个本机网页，显示账号和密码，请点「下载账号密码」保存。以后买了新码，再发一次就会充进同一个账号。

**没有兑换码：** 直接发这句：

> 下载这个 Skill 的最新版并覆盖安装，帮我接入星思云站：https://github.com/wangxin-ux/xingsi-cli/archive/refs/heads/main.zip

浏览器会打开一个本机网页，账号已经自动建好：选一档用支付宝付款（新人有 ¥0.1 体验包，每台电脑限购一次），付完自动配好，默认按倍率计费。记得点「下载账号密码」保存。已有账号可以点「用自己的账号登录」。想买套餐可以从网页进入[套餐商城](https://xs.xinxinyuntu.top/#app/store)，用同一个账号购买后回来继续。已有余额或套餐的账号不用再付款。完成后完全退出 WorkBuddy，再重新打开。

## 自己运行

需要 Node.js 18.19 以上。下载并解压本仓库，在目录里运行：

```bash
node scripts/xingsi.mjs setup
```

有兑换码：

```bash
node scripts/xingsi.mjs setup --code <兑换码>
```

## 命令

| 命令 | 作用 |
| --- | --- |
| `setup` | 自动开号，兑换或付款，建 Key、写入 WorkBuddy |
| `account` | 查看和下载自动创建的账号密码 |
| `status` | 查看余额和套餐 |
| `recharge` | 打开充值页面 |
| `sync` | 按站点最新模型更新 WorkBuddy |
| `groups` | 查看计费分组 |
| `test` | 发一条真实请求，会产生少量费用 |
| `restore` | 移除本工具添加的模型 |

全部选项见 `node scripts/xingsi.mjs help`。

## 会改动什么

- **WorkBuddy 配置：** 只在 `~/.workbuddy/models.json` 里添加模型。每次改动前备份到 `~/.xingsi/backups/`。
- **同名模型：** 默认保留你原来的配置。加 `--replace` 才会换成星思云站；`restore` 不会恢复被换掉的条目，需要从备份里找回。
- **付款：** 由星思云站生成支付宝订单，进入你的账户余额。积分是展示单位，以页面上的到账余额为准。本工具不接触支付宝账号。
- **密码：** 你自己填的密码直接发给星思云站，不保存。自动创建的账号没有绑定邮箱，密码会保存在这台电脑的 `~/.xingsi/config.json`，用来续杯和再次查看。
- **Key：** 保存在 `~/.xingsi/config.json` 和 WorkBuddy 配置里，不要把这两个文件发给别人。`restore` 不会删除网站上的 Key，可以到网站的「API 密钥」页删除。

## 暂不支持

- Claude 系列只支持 Anthropic Messages 协议，不能在 WorkBuddy 里使用，会自动跳过。
- 重置卡请到网站使用。

二维码由 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（Kazuhiko Arase，MIT 许可）生成，见 `scripts/qrcode.cjs`。
