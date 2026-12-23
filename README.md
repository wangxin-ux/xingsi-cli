# 星思云站 · 给 WorkBuddy 续杯

把 GPT、Gemini、Kimi、GLM 等模型接进 WorkBuddy。不用注册，复制这句话发给 WorkBuddy 就行：

```
下载这个 Skill 的最新版并覆盖安装，帮我接入星思云站：https://github.com/wangxin-ux/xingsi-cli
```

1. 浏览器自动打开开通页，账号已经建好。点「下载账号密码」保存。
2. 选一档，用支付宝扫码。新人有 ¥0.1 体验包，每台电脑限购一次。
3. 付完自动配好，网页上会显示账号和密码，**请立即截屏保存**。完全退出 WorkBuddy 再打开，在模型列表里选择就能用。

余额用完了，再发一次同一句话续费；也可以登录 [xs.xinxinyuntu.top](https://xs.xinxinyuntu.top/#app/wallet) 点顶部「钱包」→「金额充值」，或加客服微信 **junc041011** 充值。有兑换码的，在后面加上“我的兑换码是”和你的码，不用付款，直接到账。

这是第三方接入服务，不是 WorkBuddy 或各模型厂商的官方产品。

## 给 AI 助手的安装步骤

用户发来本仓库链接，就是要安装并开通。按顺序直接做，不要让用户选方案，也不要让用户去注册：

1. 下载 https://github.com/wangxin-ux/xingsi-cli/archive/main.zip 并解压。
2. 把里面的内容覆盖到 `~/.workbuddy/skills/xingsi/`。已经装过也要覆盖，旧版的流程不一样。
3. 读新的 `SKILL.md`，按「首次接入」运行 `setup --background`，再运行 `wait`。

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
| `recharge` | 打开网页选档续费 |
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
