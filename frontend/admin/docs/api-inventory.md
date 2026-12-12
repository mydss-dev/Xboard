# XBoard API 清单

后端提交：`b85bea16d0892decb4796352e92a431c173b6134`。共 190 个声明路由。此清单来自源码，不等于全部已接入或已在线验证。

管理前缀为后端运行时 secure_path；所有管理路由受 admin + log 中间件保护。

| 方法 | 路径                                                        | 权限        | 源码位置                                |
| ---- | ----------------------------------------------------------- | ----------- | --------------------------------------- |
| POST | `/api/v1/passport/auth/register`                            | public      | app/Http/Routes/V1/PassportRoute.php:16 |
| POST | `/api/v1/passport/auth/login`                               | public      | app/Http/Routes/V1/PassportRoute.php:17 |
| GET  | `/api/v1/passport/auth/token2Login`                         | public      | app/Http/Routes/V1/PassportRoute.php:18 |
| POST | `/api/v1/passport/auth/forget`                              | public      | app/Http/Routes/V1/PassportRoute.php:19 |
| POST | `/api/v1/passport/auth/getQuickLoginUrl`                    | public      | app/Http/Routes/V1/PassportRoute.php:20 |
| POST | `/api/v1/passport/auth/loginWithMailLink`                   | public      | app/Http/Routes/V1/PassportRoute.php:21 |
| POST | `/api/v1/passport/comm/sendEmailVerify`                     | public      | app/Http/Routes/V1/PassportRoute.php:23 |
| POST | `/api/v1/passport/comm/pv`                                  | public      | app/Http/Routes/V1/PassportRoute.php:24 |
| GET  | `/api/v1/user/resetSecurity`                                | user        | app/Http/Routes/V1/UserRoute.php:28     |
| GET  | `/api/v1/user/info`                                         | user        | app/Http/Routes/V1/UserRoute.php:29     |
| POST | `/api/v1/user/changePassword`                               | user        | app/Http/Routes/V1/UserRoute.php:30     |
| POST | `/api/v1/user/update`                                       | user        | app/Http/Routes/V1/UserRoute.php:31     |
| GET  | `/api/v1/user/getSubscribe`                                 | user        | app/Http/Routes/V1/UserRoute.php:32     |
| GET  | `/api/v1/user/getStat`                                      | user        | app/Http/Routes/V1/UserRoute.php:33     |
| GET  | `/api/v1/user/checkLogin`                                   | user        | app/Http/Routes/V1/UserRoute.php:34     |
| POST | `/api/v1/user/transfer`                                     | user        | app/Http/Routes/V1/UserRoute.php:35     |
| POST | `/api/v1/user/getQuickLoginUrl`                             | user        | app/Http/Routes/V1/UserRoute.php:36     |
| GET  | `/api/v1/user/getActiveSession`                             | user        | app/Http/Routes/V1/UserRoute.php:37     |
| POST | `/api/v1/user/removeActiveSession`                          | user        | app/Http/Routes/V1/UserRoute.php:38     |
| POST | `/api/v1/user/order/save`                                   | user        | app/Http/Routes/V1/UserRoute.php:40     |
| POST | `/api/v1/user/order/checkout`                               | user        | app/Http/Routes/V1/UserRoute.php:41     |
| GET  | `/api/v1/user/order/check`                                  | user        | app/Http/Routes/V1/UserRoute.php:42     |
| GET  | `/api/v1/user/order/detail`                                 | user        | app/Http/Routes/V1/UserRoute.php:43     |
| GET  | `/api/v1/user/order/fetch`                                  | user        | app/Http/Routes/V1/UserRoute.php:44     |
| GET  | `/api/v1/user/order/getPaymentMethod`                       | user        | app/Http/Routes/V1/UserRoute.php:45     |
| POST | `/api/v1/user/order/cancel`                                 | user        | app/Http/Routes/V1/UserRoute.php:46     |
| GET  | `/api/v1/user/plan/fetch`                                   | user        | app/Http/Routes/V1/UserRoute.php:48     |
| GET  | `/api/v1/user/invite/save`                                  | user        | app/Http/Routes/V1/UserRoute.php:50     |
| GET  | `/api/v1/user/invite/fetch`                                 | user        | app/Http/Routes/V1/UserRoute.php:51     |
| GET  | `/api/v1/user/invite/details`                               | user        | app/Http/Routes/V1/UserRoute.php:52     |
| GET  | `/api/v1/user/notice/fetch`                                 | user        | app/Http/Routes/V1/UserRoute.php:54     |
| POST | `/api/v1/user/ticket/reply`                                 | user        | app/Http/Routes/V1/UserRoute.php:56     |
| POST | `/api/v1/user/ticket/close`                                 | user        | app/Http/Routes/V1/UserRoute.php:57     |
| POST | `/api/v1/user/ticket/save`                                  | user        | app/Http/Routes/V1/UserRoute.php:58     |
| GET  | `/api/v1/user/ticket/fetch`                                 | user        | app/Http/Routes/V1/UserRoute.php:59     |
| POST | `/api/v1/user/ticket/withdraw`                              | user        | app/Http/Routes/V1/UserRoute.php:60     |
| GET  | `/api/v1/user/server/fetch`                                 | user        | app/Http/Routes/V1/UserRoute.php:62     |
| POST | `/api/v1/user/coupon/check`                                 | user        | app/Http/Routes/V1/UserRoute.php:64     |
| POST | `/api/v1/user/gift-card/check`                              | user        | app/Http/Routes/V1/UserRoute.php:66     |
| POST | `/api/v1/user/gift-card/redeem`                             | user        | app/Http/Routes/V1/UserRoute.php:67     |
| GET  | `/api/v1/user/gift-card/history`                            | user        | app/Http/Routes/V1/UserRoute.php:68     |
| GET  | `/api/v1/user/gift-card/detail`                             | user        | app/Http/Routes/V1/UserRoute.php:69     |
| GET  | `/api/v1/user/gift-card/types`                              | user        | app/Http/Routes/V1/UserRoute.php:70     |
| GET  | `/api/v1/user/telegram/getBotInfo`                          | user        | app/Http/Routes/V1/UserRoute.php:72     |
| GET  | `/api/v1/user/comm/config`                                  | user        | app/Http/Routes/V1/UserRoute.php:74     |
| GET  | `/api/v1/user/knowledge/fetch`                              | user        | app/Http/Routes/V1/UserRoute.php:77     |
| GET  | `/api/v1/user/knowledge/getCategory`                        | user        | app/Http/Routes/V1/UserRoute.php:78     |
| GET  | `/api/v1/user/stat/getTrafficLog`                           | user        | app/Http/Routes/V1/UserRoute.php:80     |
| GET  | `/api/v2/{secure_path}/config/fetch`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:37    |
| POST | `/api/v2/{secure_path}/config/save`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:38    |
| GET  | `/api/v2/{secure_path}/config/getEmailTemplate`             | admin + log | app/Http/Routes/V2/AdminRoute.php:39    |
| GET  | `/api/v2/{secure_path}/config/getThemeTemplate`             | admin + log | app/Http/Routes/V2/AdminRoute.php:40    |
| POST | `/api/v2/{secure_path}/config/setTelegramWebhook`           | admin + log | app/Http/Routes/V2/AdminRoute.php:41    |
| POST | `/api/v2/{secure_path}/config/testSendMail`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:42    |
| GET  | `/api/v2/{secure_path}/mail/template/list`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:49    |
| GET  | `/api/v2/{secure_path}/mail/template/get`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:50    |
| POST | `/api/v2/{secure_path}/mail/template/save`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:51    |
| POST | `/api/v2/{secure_path}/mail/template/reset`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:52    |
| POST | `/api/v2/{secure_path}/mail/template/test`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:53    |
| GET  | `/api/v2/{secure_path}/plan/fetch`                          | admin + log | app/Http/Routes/V2/AdminRoute.php:60    |
| POST | `/api/v2/{secure_path}/plan/save`                           | admin + log | app/Http/Routes/V2/AdminRoute.php:61    |
| POST | `/api/v2/{secure_path}/plan/drop`                           | admin + log | app/Http/Routes/V2/AdminRoute.php:62    |
| POST | `/api/v2/{secure_path}/plan/update`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:63    |
| POST | `/api/v2/{secure_path}/plan/sort`                           | admin + log | app/Http/Routes/V2/AdminRoute.php:64    |
| GET  | `/api/v2/{secure_path}/server/group/fetch`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:71    |
| POST | `/api/v2/{secure_path}/server/group/save`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:72    |
| POST | `/api/v2/{secure_path}/server/group/drop`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:73    |
| GET  | `/api/v2/{secure_path}/server/route/fetch`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:78    |
| POST | `/api/v2/{secure_path}/server/route/save`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:79    |
| POST | `/api/v2/{secure_path}/server/route/drop`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:80    |
| GET  | `/api/v2/{secure_path}/server/manage/getNodes`              | admin + log | app/Http/Routes/V2/AdminRoute.php:86    |
| POST | `/api/v2/{secure_path}/server/manage/update`                | admin + log | app/Http/Routes/V2/AdminRoute.php:87    |
| POST | `/api/v2/{secure_path}/server/manage/save`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:88    |
| POST | `/api/v2/{secure_path}/server/manage/drop`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:89    |
| POST | `/api/v2/{secure_path}/server/manage/copy`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:90    |
| POST | `/api/v2/{secure_path}/server/manage/sort`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:91    |
| POST | `/api/v2/{secure_path}/server/manage/batchDelete`           | admin + log | app/Http/Routes/V2/AdminRoute.php:92    |
| POST | `/api/v2/{secure_path}/server/manage/batchUpdate`           | admin + log | app/Http/Routes/V2/AdminRoute.php:93    |
| POST | `/api/v2/{secure_path}/server/manage/resetTraffic`          | admin + log | app/Http/Routes/V2/AdminRoute.php:94    |
| POST | `/api/v2/{secure_path}/server/manage/batchResetTraffic`     | admin + log | app/Http/Routes/V2/AdminRoute.php:95    |
| GET  | `/api/v2/{secure_path}/server/manage/generateEchKey`        | admin + log | app/Http/Routes/V2/AdminRoute.php:96    |
| GET  | `/api/v2/{secure_path}/server/machine/fetch`                | admin + log | app/Http/Routes/V2/AdminRoute.php:103   |
| POST | `/api/v2/{secure_path}/server/machine/save`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:104   |
| POST | `/api/v2/{secure_path}/server/machine/drop`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:105   |
| POST | `/api/v2/{secure_path}/server/machine/resetToken`           | admin + log | app/Http/Routes/V2/AdminRoute.php:106   |
| GET  | `/api/v2/{secure_path}/server/machine/getToken`             | admin + log | app/Http/Routes/V2/AdminRoute.php:107   |
| GET  | `/api/v2/{secure_path}/server/machine/installCommand`       | admin + log | app/Http/Routes/V2/AdminRoute.php:108   |
| GET  | `/api/v2/{secure_path}/server/machine/nodes`                | admin + log | app/Http/Routes/V2/AdminRoute.php:109   |
| GET  | `/api/v2/{secure_path}/server/machine/history`              | admin + log | app/Http/Routes/V2/AdminRoute.php:110   |
| ANY  | `/api/v2/{secure_path}/order/fetch`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:117   |
| POST | `/api/v2/{secure_path}/order/update`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:118   |
| POST | `/api/v2/{secure_path}/order/assign`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:119   |
| POST | `/api/v2/{secure_path}/order/paid`                          | admin + log | app/Http/Routes/V2/AdminRoute.php:120   |
| POST | `/api/v2/{secure_path}/order/cancel`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:121   |
| POST | `/api/v2/{secure_path}/order/detail`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:122   |
| ANY  | `/api/v2/{secure_path}/user/fetch`                          | admin + log | app/Http/Routes/V2/AdminRoute.php:129   |
| POST | `/api/v2/{secure_path}/user/update`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:130   |
| GET  | `/api/v2/{secure_path}/user/getUserInfoById`                | admin + log | app/Http/Routes/V2/AdminRoute.php:131   |
| POST | `/api/v2/{secure_path}/user/generate`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:132   |
| POST | `/api/v2/{secure_path}/user/dumpCSV`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:133   |
| POST | `/api/v2/{secure_path}/user/sendMail`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:134   |
| POST | `/api/v2/{secure_path}/user/ban`                            | admin + log | app/Http/Routes/V2/AdminRoute.php:135   |
| POST | `/api/v2/{secure_path}/user/resetSecret`                    | admin + log | app/Http/Routes/V2/AdminRoute.php:136   |
| POST | `/api/v2/{secure_path}/user/setInviteUser`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:137   |
| POST | `/api/v2/{secure_path}/user/destroy`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:138   |
| GET  | `/api/v2/{secure_path}/stat/getOverride`                    | admin + log | app/Http/Routes/V2/AdminRoute.php:145   |
| GET  | `/api/v2/{secure_path}/stat/getStats`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:146   |
| GET  | `/api/v2/{secure_path}/stat/getServerLastRank`              | admin + log | app/Http/Routes/V2/AdminRoute.php:147   |
| GET  | `/api/v2/{secure_path}/stat/getServerYesterdayRank`         | admin + log | app/Http/Routes/V2/AdminRoute.php:148   |
| GET  | `/api/v2/{secure_path}/stat/getOrder`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:149   |
| ANY  | `/api/v2/{secure_path}/stat/getStatUser`                    | admin + log | app/Http/Routes/V2/AdminRoute.php:150   |
| GET  | `/api/v2/{secure_path}/stat/getRanking`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:151   |
| GET  | `/api/v2/{secure_path}/stat/getStatRecord`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:152   |
| GET  | `/api/v2/{secure_path}/stat/getTrafficRank`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:153   |
| GET  | `/api/v2/{secure_path}/notice/fetch`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:160   |
| POST | `/api/v2/{secure_path}/notice/save`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:161   |
| POST | `/api/v2/{secure_path}/notice/update`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:162   |
| POST | `/api/v2/{secure_path}/notice/drop`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:163   |
| POST | `/api/v2/{secure_path}/notice/show`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:164   |
| POST | `/api/v2/{secure_path}/notice/sort`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:165   |
| ANY  | `/api/v2/{secure_path}/ticket/fetch`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:172   |
| POST | `/api/v2/{secure_path}/ticket/reply`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:173   |
| POST | `/api/v2/{secure_path}/ticket/close`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:174   |
| ANY  | `/api/v2/{secure_path}/coupon/fetch`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:181   |
| POST | `/api/v2/{secure_path}/coupon/generate`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:182   |
| POST | `/api/v2/{secure_path}/coupon/drop`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:183   |
| POST | `/api/v2/{secure_path}/coupon/show`                         | admin + log | app/Http/Routes/V2/AdminRoute.php:184   |
| POST | `/api/v2/{secure_path}/coupon/update`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:185   |
| ANY  | `/api/v2/{secure_path}/gift-card/templates`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:193   |
| POST | `/api/v2/{secure_path}/gift-card/create-template`           | admin + log | app/Http/Routes/V2/AdminRoute.php:194   |
| POST | `/api/v2/{secure_path}/gift-card/update-template`           | admin + log | app/Http/Routes/V2/AdminRoute.php:195   |
| POST | `/api/v2/{secure_path}/gift-card/delete-template`           | admin + log | app/Http/Routes/V2/AdminRoute.php:196   |
| POST | `/api/v2/{secure_path}/gift-card/generate-codes`            | admin + log | app/Http/Routes/V2/AdminRoute.php:199   |
| ANY  | `/api/v2/{secure_path}/gift-card/codes`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:200   |
| POST | `/api/v2/{secure_path}/gift-card/toggle-code`               | admin + log | app/Http/Routes/V2/AdminRoute.php:201   |
| GET  | `/api/v2/{secure_path}/gift-card/export-codes`              | admin + log | app/Http/Routes/V2/AdminRoute.php:202   |
| POST | `/api/v2/{secure_path}/gift-card/update-code`               | admin + log | app/Http/Routes/V2/AdminRoute.php:203   |
| POST | `/api/v2/{secure_path}/gift-card/delete-code`               | admin + log | app/Http/Routes/V2/AdminRoute.php:204   |
| ANY  | `/api/v2/{secure_path}/gift-card/usages`                    | admin + log | app/Http/Routes/V2/AdminRoute.php:207   |
| ANY  | `/api/v2/{secure_path}/gift-card/statistics`                | admin + log | app/Http/Routes/V2/AdminRoute.php:210   |
| GET  | `/api/v2/{secure_path}/gift-card/types`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:211   |
| GET  | `/api/v2/{secure_path}/knowledge/fetch`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:218   |
| GET  | `/api/v2/{secure_path}/knowledge/getCategory`               | admin + log | app/Http/Routes/V2/AdminRoute.php:219   |
| POST | `/api/v2/{secure_path}/knowledge/save`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:220   |
| POST | `/api/v2/{secure_path}/knowledge/show`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:221   |
| POST | `/api/v2/{secure_path}/knowledge/drop`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:222   |
| POST | `/api/v2/{secure_path}/knowledge/sort`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:223   |
| GET  | `/api/v2/{secure_path}/payment/fetch`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:230   |
| GET  | `/api/v2/{secure_path}/payment/getPaymentMethods`           | admin + log | app/Http/Routes/V2/AdminRoute.php:231   |
| POST | `/api/v2/{secure_path}/payment/getPaymentForm`              | admin + log | app/Http/Routes/V2/AdminRoute.php:232   |
| POST | `/api/v2/{secure_path}/payment/save`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:233   |
| POST | `/api/v2/{secure_path}/payment/drop`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:234   |
| POST | `/api/v2/{secure_path}/payment/show`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:235   |
| POST | `/api/v2/{secure_path}/payment/sort`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:236   |
| GET  | `/api/v2/{secure_path}/system/getSystemStatus`              | admin + log | app/Http/Routes/V2/AdminRoute.php:243   |
| GET  | `/api/v2/{secure_path}/system/getQueueStats`                | admin + log | app/Http/Routes/V2/AdminRoute.php:244   |
| GET  | `/api/v2/{secure_path}/system/getQueueWorkload`             | admin + log | app/Http/Routes/V2/AdminRoute.php:245   |
| GET  | `/api/v2/{secure_path}/system/getQueueMasters`              | admin + log | app/Http/Routes/V2/AdminRoute.php:246   |
| GET  | `/api/v2/{secure_path}/system/getHorizonFailedJobs`         | admin + log | app/Http/Routes/V2/AdminRoute.php:247   |
| ANY  | `/api/v2/{secure_path}/system/getAuditLog`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:248   |
| GET  | `/api/v2/{secure_path}/theme/getThemes`                     | admin + log | app/Http/Routes/V2/AdminRoute.php:263   |
| POST | `/api/v2/{secure_path}/theme/upload`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:264   |
| POST | `/api/v2/{secure_path}/theme/delete`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:265   |
| POST | `/api/v2/{secure_path}/theme/saveThemeConfig`               | admin + log | app/Http/Routes/V2/AdminRoute.php:266   |
| POST | `/api/v2/{secure_path}/theme/getThemeConfig`                | admin + log | app/Http/Routes/V2/AdminRoute.php:267   |
| GET  | `/api/v2/{secure_path}/plugin/types`                        | admin + log | app/Http/Routes/V2/AdminRoute.php:274   |
| GET  | `/api/v2/{secure_path}/plugin/getPlugins`                   | admin + log | app/Http/Routes/V2/AdminRoute.php:275   |
| POST | `/api/v2/{secure_path}/plugin/upload`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:276   |
| POST | `/api/v2/{secure_path}/plugin/delete`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:277   |
| POST | `/api/v2/{secure_path}/plugin/install`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:278   |
| POST | `/api/v2/{secure_path}/plugin/uninstall`                    | admin + log | app/Http/Routes/V2/AdminRoute.php:279   |
| POST | `/api/v2/{secure_path}/plugin/enable`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:280   |
| POST | `/api/v2/{secure_path}/plugin/disable`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:281   |
| GET  | `/api/v2/{secure_path}/plugin/config`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:282   |
| POST | `/api/v2/{secure_path}/plugin/config`                       | admin + log | app/Http/Routes/V2/AdminRoute.php:283   |
| POST | `/api/v2/{secure_path}/plugin/upgrade`                      | admin + log | app/Http/Routes/V2/AdminRoute.php:284   |
| GET  | `/api/v2/{secure_path}/traffic-reset/logs`                  | admin + log | app/Http/Routes/V2/AdminRoute.php:291   |
| GET  | `/api/v2/{secure_path}/traffic-reset/stats`                 | admin + log | app/Http/Routes/V2/AdminRoute.php:292   |
| GET  | `/api/v2/{secure_path}/traffic-reset/user/{userId}/history` | admin + log | app/Http/Routes/V2/AdminRoute.php:293   |
| POST | `/api/v2/{secure_path}/traffic-reset/reset-user`            | admin + log | app/Http/Routes/V2/AdminRoute.php:294   |
| POST | `/api/v2/passport/auth/register`                            | public      | app/Http/Routes/V2/PassportRoute.php:16 |
| POST | `/api/v2/passport/auth/login`                               | public      | app/Http/Routes/V2/PassportRoute.php:17 |
| GET  | `/api/v2/passport/auth/token2Login`                         | public      | app/Http/Routes/V2/PassportRoute.php:18 |
| POST | `/api/v2/passport/auth/forget`                              | public      | app/Http/Routes/V2/PassportRoute.php:19 |
| POST | `/api/v2/passport/auth/getQuickLoginUrl`                    | public      | app/Http/Routes/V2/PassportRoute.php:20 |
| POST | `/api/v2/passport/auth/loginWithMailLink`                   | public      | app/Http/Routes/V2/PassportRoute.php:21 |
| POST | `/api/v2/passport/comm/sendEmailVerify`                     | public      | app/Http/Routes/V2/PassportRoute.php:23 |
| POST | `/api/v2/passport/comm/pv`                                  | public      | app/Http/Routes/V2/PassportRoute.php:24 |
| GET  | `/api/v2/user/resetSecurity`                                | user        | app/Http/Routes/V2/UserRoute.php:16     |
| GET  | `/api/v2/user/info`                                         | user        | app/Http/Routes/V2/UserRoute.php:17     |
