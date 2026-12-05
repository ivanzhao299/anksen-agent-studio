# 用户、角色与影音权限

Console 的「用户与权限」（`/access`）复用 Access Center 的本地账号、角色、套餐和会话，不引入第二套身份系统。管理接口为 `/api/access/admin`，要求当前用户拥有 `access.manage`；修改请求还要求同源和当前数据版本。

管理员可新增用户、替换角色、配置项目和个人允许／禁止项、停用账号、重置密码，以及新增、复制、编辑、停用或删除未使用的角色。平台所有者账号与通配角色锁定。不能赋予超出操作者自身的权限或项目范围，不能移除自身管理权限。新角色默认停用，保存角色前显示受影响人数及权限增减。账号密码沿用至少 8 位规则，不强制大小写或符号；仍拒绝空白、包含用户名和常见弱密码。新账号和管理员重置密码后的账号须先修改密码。

有效权限来自工作区角色与个人允许项，再扣除个人禁止项；套餐只提供资源额度，不额外授予操作权限。没有有效工作区成员身份时拒绝访问。每个请求重新加载授权，角色移除／停用立即生效，禁用账号与重置密码增加会话版本，使旧会话失效。

影音权限包括：`video.read`、`media.video.generate`、`media.voice.generate`（含提取人声、保存音色、配音和选用）、`media.transcribe.generate`、`media.music.generate`、`media.upload`、`media.download`。预览和下载使用同一私有资源接口，共同受 `media.download` 控制。原 `business.manage` 和 `business.work.control` 不再授予影音生成能力。预设影音创作者及影音查看者不含平台管理、财务、人事或凭据权限。既有用户若需要继续生成，发布时必须明确分配新的细分权限，不隐式扩大授权。

## 存储与发布边界

首次管理写入时将现有 users、memberships 和角色复制至 `runtime/global/access-administration.json`，随后此文件成为用户、成员及角色的权威快照，旧文件保留原样。用户、成员、角色与管理审计在一个权限为 0600 的临时文件中写好，再原子替换；跨进程锁冲突及过期版本均返回 409，不静默覆盖。已有账号 ID、密码散列、项目、作品不改写。自助密码修改及现有 Access Center 写入口使用同一快照存储和文档版本检查。管理审计不保存密码或散列；自助密码安全审计仍沿用原有日志。

备份应同时包含 `access-administration.json`、原 access 文档与会话文件。回滚须停止写入后恢复完整备份，不能仅回退代码并忽略新快照，否则新账号和权限变化会不可见。锁因进程异常遗留时应先核实无活动写者，再由运维定向解除，不自动抢锁。

本地验证可用 `STUDIO_ACCESS_DATA_DIR` 指向独立临时目录，并在 `access-state.json` 中配置独立的绝对会话路径；不要将测试根目录用于生产。发布前需备份并逐账号核对权限变化，尤其是此前仅由套餐带来的能力和新的影音权限。既有成员角色与账号角色先显式合并，保留账号 ID、密码散列和项目范围；原本可使用影音生成的成员映射至影音创作者角色，其他成员不新增影音权限。套餐独有能力不再作为角色权限保留，映射报告须逐项记录收回的能力。

## 验证

`node --test apps/console/web/access-administration.test.mjs apps/console/web/account-security.test.mjs apps/console/web/media-workbench-http.test.mjs apps/console/web/media-workbench.test.mjs apps/console/web/domain-capability-assignment.test.mjs`

安全测试使用独立账号和真实会话文件，验证管理员接口越权、同源、版本冲突、所有者保护、在用角色保护、角色替换、停用、个人禁止优先、项目限制、每项影音授权及旧会话失效；媒体已有 HTTP 测试覆盖跨用户素材与 Worker 租约隔离。本地浏览器测试使用实际 Console 渲染、管理接口和独立数据，影音设备使用测试桩，仅验收权限及交互，不代表本次重新运行模型生成。
