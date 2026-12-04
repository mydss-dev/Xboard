# Litchi 账户接口扩展

基于 mydss-dev/Xboard `88bdb21eb8bfdc3bacaea452f6066be6f432a0cb`。本补丁不自动启用支付，不改套餐订单/返佣规则。

## 部署

1. 备份数据库并在预发布环境应用补丁。运行 `php artisan migrate --force`。迁移会检查历史 Telegram ID 重复记录；若存在重复会停止，需先人工确认正确归属。
2. Telegram 继续使用现有 Telegram 插件、站点机器人 token 和 webhook。在后台开启站点机器人和 Telegram 插件后，一次性绑定接口才可用。重启队列与 Octane 工作进程，确保新插件代码生效。
3. 充值第一版仅支持现有 **EPay** 支付插件。签名校验由已配置渠道完成；回调还会核对商户、流水、订单所属渠道和精确金额。其他支付插件不显示为可充值方式，待加入各自的验签金额适配后再开放。
4. 环境变量按需配置（默认关闭）：

```dotenv
BALANCE_RECHARGE_ENABLED=false
BALANCE_RECHARGE_MIN_CENTS=1000
BALANCE_RECHARGE_MAX_CENTS=1000000
ACCOUNT_FRONTEND_URL=https://litchi-ios-preview.pages.dev
```

金额均以分计。启用前需配置可用 EPay 渠道（含签名密钥）、CNY 币种和可信 HTTPS 前端域名，并验证支付平台可访问 `/api/v1/guest/recharge/notify/EPay/{支付渠道uuid}`。自定义 notify_domain 沿用渠道配置。部署代码后先保持 false；完成网关沙箱验证后再开启。运行 `php artisan config:clear` 并重启常驻工作进程。

## 认证用户接口

| 方法 | `/api/v1/user` 下的路径 | 用途 |
|---|---|---|
| POST | `/telegram/createBindToken` | 无需 Telegram ID 入参，生成本账户一次性机器人链接，5 分钟有效；新链接撤销旧链接 |
| POST | `/telegram/unbind` | `password` 为当前密码，只解除登录用户的绑定 |
| GET | `/recharge/config` | 开关、CNY、金额上下限（分）、可用 EPay 渠道与手续费配置 |
| POST | `/recharge/create` | `amount` 整数分、`payment_id`、`request_key` UUID，重试同键同参数返回同订单 |
| POST | `/recharge/checkout` | `trade_no`，返回 `{type:1,data:支付URL}`，不代表支付完成 |
| GET | `/recharge/detail` | `trade_no`，仅本人订单，可用于回跳后刷新状态 |
| GET | `/recharge/fetch` | `page`，每页 10 条本人充值记录 |

`comm/config` 新增 `telegram_binding_version:1`、`recharge_version:1`、`recharge_enabled`。前端检测不到版本字段时不请求新路由、不显示充值入口；旧机器人绑定指令仍兼容。

## 到账规则

充值独立于套餐订单，不开通套餐、不触发返佣、不消耗原余额支付。手续费不计入到账余额。订单金额与渠道创建后固定；验签通过、精确应付金额一致才到账。订单行和用户余额在同一数据库事务内锁定更新；同一回调重复发送不会重复加钱，支付流水不能用于其他充值订单。前端回跳或“已支付”点击均无权增加余额。超时只禁止新发起支付链接，已实际收到的合法延迟回调仍可到账。

当前只提供充值流水，不把它冒充完整账户账变；完整账变还需覆盖套餐余额扣款、退款、礼品卡和佣金划转等后端写入点。

## 验证

```sh
vendor/bin/phpunit --bootstrap vendor/autoload.php tests/Feature/AccountExtensionsTest.php
```

本地 PHP 8.3 + SQLite 已通过 11 项测试、54 个断言，包括 HTTP 认证/账户隔离、密码解绑、一次性链接替换/过期/复用、重复绑定、精确金额解析、幂等到账、错误金额/渠道、重复网关流水回滚和 EPay 篡改签名拒绝。未对真实账户进行绑定、解绑、充值或支付；MySQL 并发压测与真实支付渠道沙箱联调仍需在部署环境完成。

回滚：先关闭充值并等待所有已创建订单与回调完成，再回滚代码；保留充值流水与迁移表供对账，不应在存在已支付记录时执行迁移 down。
