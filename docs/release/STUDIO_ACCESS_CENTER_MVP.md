# Studio Access Center MVP

## 目标

为 ANKSEN Agent Studio 增加本地可用的用户、角色、套餐和内测权限边界，避免任何本机访问者都直接触发 Console 动作。

## 本轮范围

- 新增 `packages/access-center/`
- 文件化用户、角色、套餐、成员关系与本地会话
- Console Action Server 接入登录态与动作判定
- CLI 增加 Access Center 只读检查命令
- CLI 增加本地账号管理命令
- 套餐接入 seat 数、项目范围数、Worker 并发数、Runtime allowlist 限额
- Console 页面增加本地登录门禁、会话显示与基于 access profile 的页面裁剪
- 不读取真实外部身份系统
- 不接企业 SSO
- 不接数据库

## 模型分层

1. 角色：
   - 定义组织职责与治理边界
2. 套餐：
   - 定义商业能力、可用 seat、可用功能集
3. 成员关系：
   - 把用户绑定到某个 workspace、项目范围与 beta 特性
4. 会话：
   - 本地 `127.0.0.1` Console 的登录态，保存在 `runtime/local-services/access-sessions.json`

## 默认角色

- `platform_owner`
- `workspace_admin`
- `operator`
- `reviewer`
- `viewer`
- `security_admin`

## 默认套餐

- `internal_preview`
- `starter`
- `team`
- `enterprise`

## 套餐限额

本轮已把套餐从“只定义能力集合”补到“真实约束执行边界”：

- `seat_limit`
  - 控制当前 workspace 可激活成员数
- `project_scope_limit`
  - 控制单个成员最多可绑定多少项目
- `worker_parallel_limit`
  - 控制本地安全执行动作的最大并发
- `runtime_allowlist`
  - 控制当前套餐允许使用哪些 AI Runtime

当前默认示例：

- `starter`
  - 1 个项目范围
  - 1 并发
  - `codex-cli` / `auto`
- `team`
  - 3 个项目范围
  - 2 并发
  - `codex-cli` / `claude-code` / `local-agent` / `auto`
- `enterprise`
  - 高并发
  - 全 runtime

## 默认本地账号

仅用于本地开发/内测，必须在后续企业接入前替换或轮换：

- `owner` / `StudioPilot!2026`
- `beta-admin` / `BetaPilot!2026`
- `operator` / `OperatorPilot!2026`
- `viewer` / `ViewerPilot!2026`

这些密码只用于本地 Studio 控制台，不代表任何真实业务系统凭证。

## 动作门禁

- `LOW`
  - 登录后且能力满足时允许
- `MEDIUM`
  - 登录后且角色/套餐允许时可直执本地安全动作
- `HIGH`
  - 仍保持 `proposal_only`
- `CRITICAL`
  - 仍保持人工审批

## 运行时文件

- `runtime/global/access-state.json`
- `runtime/global/access-users.json`
- `runtime/global/access-memberships.json`
- `runtime/global/access-invites.json`
- `runtime/local-services/access-sessions.json`（本地生成，已忽略）

## Console 登录方式

1. 打开本地 Console。
2. 如果未登录，会先看到本地登录页。
3. 输入已分配账号后，Action Server 才允许执行或规划动作。
4. 会话只保存在本机 `runtime/local-services/access-sessions.json`。
5. Console 仍只监听 `127.0.0.1`。

## 账户与安全

登录后可从左侧“账户与安全”或点击侧栏底部当前账号进入 `/account`。当前用户可验证现有密码并自行轮换 Studio 本地登录密码。

- 新密码至少 8 位，不强制包含大写字母、小写字母、数字或特殊符号；不得包含空格、用户名或常见弱密码片段。前端与服务端使用同一套校验逻辑。
- 服务端仅保存新的 scrypt 哈希，不把当前密码、新密码或哈希写入响应、日志、Goal、Task 或 Credential Reference。
- 修改接口要求有效登录会话、当前密码和同源请求；15 分钟内连续验证失败 5 次将临时限流。
- 成功后撤销该账号原有会话，并为当前浏览器签发新的 `HttpOnly`、`SameSite=Strict` 会话；HTTPS 环境同时设置 `Secure`。
- 安全事件写入忽略提交的 `runtime/local-services/access-security-audit.jsonl`，前端仅显示当前账号的脱敏事件。
- 此功能只维护 Studio 本地 Access Center 账号。Keycloak MCP/OAuth 身份和 Runtime Credential Reference 仍分别维护。

## 系统管理员登录方式

当前默认系统管理员入口：

- 登录地址：`/login`
- 系统管理员账号：`owner`
- 默认密码：`StudioPilot!2026`

如需工作区级管理入口，可使用：

- 工作区管理员账号：`beta-admin`
- 默认密码：`BetaPilot!2026`

密码轮换命令：

```bash
node packages/orchestrator-core/bin/studio.mjs access reset-password \
  --user owner \
  --password "NewOwnerPassword!2026" \
  --apply
```

说明：

- 这些账号只用于 Studio 本地 / 预览环境。
- 不代表任何真实业务系统管理员账号。
- 如需分配给团队内测，建议先创建独立账号，不直接共享 `owner`。

## CLI 命令

### 只读命令

- `node packages/orchestrator-core/bin/studio.mjs access summary --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access users --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access plans --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access invites --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access check --user operator --action smart-park-continue --project jinhu-smart-park --dry-run`

### 本地账号管理

- `node packages/orchestrator-core/bin/studio.mjs access grant --user viewer --role reviewer --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access set-plan --user operator --plan team --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access reset-password --user viewer --password "NewPassword!2026" --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access enable-user --user viewer --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access disable-user --user viewer --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access create-user --user uat-reviewer --display-name "UAT 审阅者" --role reviewer --plan starter --password "UatReviewer!2026" --projects jinhu-smart-park --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access invite-user --user mobile-uat --display-name "移动端 UAT" --role operator --plan team --projects jinhu-smart-park,phoenix-erp --comment "移动终端联调" --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access review-invite --invite-id invite-mobile-uat-20260705-001 --approve --comment "通过内测审批" --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access materialize-invite --invite-id invite-mobile-uat-20260705-001 --password "MobileUat!2026" --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access set-project-scope --user operator --projects jinhu-smart-park,phoenix-erp --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access suspend-membership --user viewer --dry-run`
- `node packages/orchestrator-core/bin/studio.mjs access resume-membership --user viewer --dry-run`

这些命令默认操作本地 runtime JSON，不会接外部身份系统，不会写真实业务系统账号。

### Phase 2 管理能力

本轮已补齐三类高频动作：

1. 本地创建内测账号
   - 同时写入 `access-users.json` 与 `access-memberships.json`
   - 初始密码只存 `scrypt` hash，不存明文
2. workspace membership 冻结 / 恢复
   - 可快速暂停某个内测账号在当前 workspace 的使用权
3. 项目范围编辑
   - 用项目 allowlist 控制用户只看到或只操作指定项目
   - 支持 `*` 全项目和逗号分隔列表

### Phase 3 套餐执行约束

本轮继续把套餐额度接入真实执行路径：

1. `access set-plan`
   - 切套餐时会校验目标套餐 seat 是否已满
   - 同时校验既有项目范围是否超出套餐上限
2. `access create-user`
   - 创建本地内测账号时立即校验 seat 和项目范围额度
3. `access set-project-scope`
   - 编辑项目范围时立即校验项目数是否超限
4. Console Action Server
   - 执行动作前会校验 runtime 是否在套餐 allowlist 内
   - 执行动作会按 `worker_parallel_limit` 自动收敛并发，不再固定 `--parallel 4`
   - 日志里会写明 requested/effective parallel，便于审计
5. Console 工作台
   - 登录后会显示“当前套餐边界”
   - 自动提示 seat、项目范围、并发和 runtime allowlist 的临界状态
   - 当套餐即将用尽或已触顶时，直接给出升级建议

### Phase 4 团队邀请与审批草稿

本轮继续补上团队扩容前置流程：

1. `access invite-user`
   - 先创建 invite draft，不直接落成真实用户
   - 会预校验目标角色、套餐和项目范围是否合法
   - 不读取真实外部身份目录
2. `access review-invite`
   - 对 invite 做批准 / 驳回
   - 批准时会再次校验 seat 是否还有余量
   - 已批准 invite 会视为 seat 预占，避免后续超卖
3. `access materialize-invite`
   - 只允许对 `APPROVED` invite 执行
   - 会创建正式本地账号与 workspace membership
   - 初始密码只存 `scrypt` hash，不存明文
   - invite 会更新为 `MATERIALIZED`，便于审计“审批”与“落号”是否已完成
4. Console 配置页
   - 显示待审批 invite、已批准 invite、已落成 invite 和下一步建议
   - 管理员可以先看清扩容边界，再决定是否升级套餐或正式建号

## Console 裁剪

登录后，Console 会按当前账号的角色、套餐和 capability 自动裁剪：

- 顶部导航只显示当前账号有权访问的模块
- 未开通的页面会返回明确的 Access Center 拦截提示
- `config` 页面仅对 `access.manage` 能力开放
- `actions / autopilot` 页面要求具备对应规划或执行能力

## 下一步

1. 接企业用户目录或 SSO
2. 增加 seat、项目额度和并发超额提醒 UI
3. 把套餐限制继续接到团队邀请、审批流和账单模型
4. 把审批、团队邀请和账单边界接到正式 Product Access Center
