# 用户确认之后的发布

默认使用 html2.link 单文件 HTML 托管。发布文档核对于 2026-10-25；**每次实际发布先读取 https://html2.link/ai 的当前文档**，接口或规则变化时以当前官方文档为准，不盲用旧参数。

入口：https://html2.link/ai-publish 。官方能力说明：https://html2.link/guide/html2link-platform 。本技能创建过程不需要账号凭据，也不会自动发布演示。

## 前置条件

1. 用户选择了 HTML + 协助上线，`delivery.json` 和清单中的范围均为 `html-and-publish`；开头的范围选择本身不是版本发布确认。
2. 当前测试版已交付，用户在之后明确同意这版上线。只要 HTML 时不进入本流程，交付文件即完成。
3. `build`、`check`、浏览器检查和 `review` 完成，`approve` 绑定同一版本。发布脚本先检查这些状态，然后才进行网络请求。
4. 首次发布让用户在官方入口获取其自己的 Agent Token。使用当前进程的 `HTML2LINK_TOKEN` 环境变量；不回显，不写入任何产物。也可使用已获得用户授权且具备所需权限的现有连接。
5. 告知实际续期方式及预计消耗：当前文档单 HTML auto 每天 1 积分，fixed 为指定天数。不要承诺免费永久在线。用户已有明确预算/期限时遵守；不能自动充值或购买套餐。可在测试版交付时预先说明，避免确认后重复询问。

用户从只要 HTML 改为需要上线时，先用 `set-delivery --mode html-and-publish --answer "用户原话"` 记录新范围，再展示现有测试版并等待其版本发布确认。反向切换为只要 HTML 会撤销本地发布确认，不自动下架已经存在的正式网页。

## 命令

```sh
node <skill>/scripts/quiz.mjs publish --project <project> --mode auto
```

指定固定天数：`--mode fixed --days 7`。`--max-credits` 可限制本次预期消耗，默认 1；fixed 7 天需要已授权的 7 积分上限。脚本对新建费用作客户端检查，服务端单 HTML 接口当前不提供同等扣费上限保证。不因发布失败自行增加预算。

脚本默认新建；已有 `manifest.json` 中的 `deployment.pageId` 时使用原编号 `PATCH` 更新，不另建页面。更新前读取原文并核对上次的 `quiz-build` 标记，检测到其他版本则停下核对，不能强行覆盖。

脚本实现的当前官方接口：

- `GET /api/user/me`：账号积分。
- `POST /api/pages/ai`：JSON `{html, title, renewMode, expireDays?}`。
- `PATCH /api/pages/{id}`：JSON `{html, title}`，保留原续期设置。
- `GET /api/pages/{id}`、`GET /api/pages/{id}/raw-html`：核对状态和原文。
- `GET /api/pages?page=1&limit=50`：请求结果不明时人工核对自己的页面。

所有鉴权请求使用 `Authorization: Bearer <Token>`，UTF-8 JSON。只上传作品的 `index.html`，不上传 `preview.html`、配置、清单、检查报告、凭据或整个技能目录。

## 成功、审核与请求不明

- HTTP 成功、`code=0`、没有审核拒绝/待审标记、存在有效 HTTPS URL 后，还要访问正式链接，确认它包含当前版本标记。仅有 HTTP 200 不算上线。
- 待审核保留页面编号和响应，只报告“已提交，等待审核”。以后用 `verify` 读取当前状态，不重新创建页面。
- POST/PATCH 超时或连接中断可能已完成。脚本保存 `publish_uncertain`，不自动重发。先读取自己的页面列表和原文，寻找本次 build 标记；确认页面编号后，再用 `verify --page-id <id> --url <正式链接>` 继续核对。没有唯一匹配时解释状态并等待下一步，不能猜。
- 结果不明期间重新构建也会保留未决请求。`verify` 可以核实未决版本并恢复页面编号，然后再按用户已确认的新版本原址更新，避免创建重复页面。
- 401/403、402、429、审核拒绝分别报告鉴权、余额、频率和审核原因；不循环重试或绕过限制。
- 新内容需要用户重新确认，审核延迟、状态查询和同一份已授权内容的核验不需要另造一次确认。

```sh
node <skill>/scripts/quiz.mjs verify --project <project>
```

确认上线后交付正式链接，保留页面编号、版本摘要与原始源码。用户修改需求仍先走新测试版与确认流程。
