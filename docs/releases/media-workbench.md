# 影音工作台

独立模块入口 `/media`，侧栏直接显示“影音工作台”，复用已有访问权限。
旧 `/video`、`/video/workbench` 以 308 跳转到 `/media` 并保留项目查询参数；原视频工厂业务面板及二级入口已移除。
保留内部 `video` 路由权限及 `video-factory` 应用标识，兼容已有角色、业务记录及任务关联；不删除历史数据。
通用业务台账组件、媒体 API、Worker 和本机模型仍被使用，不属于本次旧页面清理范围。
默认关闭。启用需要 `STUDIO_MEDIA_WORKBENCH_ENABLED=true`、明确的
`STUDIO_MEDIA_PROJECT_IDS`（逗号分隔）与可选 `STUDIO_MEDIA_WORKER_ID=mac-media-1`。
写操作还需要原有 business.work.control 或 business.manage 权限。

运行 metadata 在 runtime/media-workbench，上传与产物通过 UUID 标识，逐对象校验当前
organization/workspace/project/user。原文件、人声、参考片段、生成结果独立保存，不入 Git。
音色和参数不使用本机 global preferences；已有私人音色不会自动迁移。
本机金湖男、金湖女、巍巍东方和生态浙江四种预设由媒体 Worker 同步可用目录；用户可保存到自己的项目音色库，预览音频会上传并持久化到 Console。上传自定义素材仍可创建多个音色，跨用户和项目保持隔离。此功能需同时更新 Console 与 Mac 媒体 Worker；不把本机私人上传音色作为公共预设。

Mac 执行器使用既有 ResidentWorkerBroker 的任务、租约、fencing 和结果回调；仅指定 worker
领取 MEDIA 类型，不领取 Codex 任务，原 Codex Worker 不领取媒体任务。没有第二个 Studio
任务状态机。执行器把视频、克隆与人声提取交给既有 loopback 8189；转写与配乐接入 loopback 7868 的现有 Gradio API，不新增公网引擎入口。
Studio 的指定媒体 Worker 串行领取任务；8189 继续负责其视频和声音资源互斥。worker 日志不记录音频、正文、凭据或私有路径。
同一媒体执行器只能启动一个进程，本地 journal 关联已提交请求。7868 的 event_id 在提交后持久化；提交响应丢失时拒绝自动重提，避免重复生成。Gradio 事件已消费但回传未完成时需要人工核对本机产物，不保证跨服务重启后自动恢复。

Mac 配置（0600）默认 `~/.anksen-agent-studio/media-device.json`：
baseUrl, workerId, projectIds, tokenFile（引用既有 resident worker 凭据文件）, stateRoot。
启动 `node packages/managed-capability-apps/bin/media-device.mjs`。
设备离线不接受新任务。排队最多四个媒体任务；本机其他生成任务不会被中断或清理。

声音模型字段从实际设备接口同步；支持全部推理字段，加载结构由原模型只读管理。
H3 使用本地已验证的固定 8 步工作流，24fps，保留生成音轨；可设置提示词、声音描述、参考图、
分辨率、时长档与种子。未实现的工作流调整不会伪装成可用参数。

## 本次发布

Main push 只验证，生产 deploy job 仅 workflow_dispatch 触发。为避免原全栈发布脚本
顺带重部署其他业务，本次使用 scripts/deploy-console-media.sh --commit FULL_SHA，
其操作仅限 Studio git fast-forward、安装/检查/构建和 Console 服务重启；通过新增 STUDIO_BUSINESS_SCHEMA_INIT=false 禁用既有 Console 启动时的自动 schema 初始化，不运行数据库迁移，
不发布身份服务、OpenMontage 或 OpenClaw。与原脚本共用发布锁。新增 `/health/version`
返回进程启动时绑定的 Git SHA、时间及PID，供实际运行版本验收。

## 回退

先将新增 systemd drop-in 的 STUDIO_MEDIA_WORKBENCH_ENABLED 改为 false，重载并重启
Console，拒绝影音页面和 API 的新请求；导航显示服务尚未启用。停止独立媒体执行器前先等当前任务结束；不要清理共享
ComfyUI 队列。保留 runtime/global/access-users.json、素材和所有既有业务数据。
需要回退应用源码时明确指定上一个已验证 SHA，并在发布锁内切换、构建和重启；不运行
reset --hard、clean 或数据库回滚。新增元数据不删除，旧代码可以忽略它。


## 四项能力整合候选

同一 `/media` 提供声音克隆、视频生成、转写与字幕、配乐生成；音色、产物和任务历史继续按用户及项目隔离。

- 视频沿用 H3：608×352 / 1024×576 / 576×1024，56 / 124 / 243 帧，24fps，保留原生音轨。
- 克隆沿用 VoxCPM2 参考音色、A/B 试听和完整参数复用；不导入本机私人音色目录。
- 转写接受最多 20MB 的音频，使用本机 MLX Whisper，返回识别文字、带词级时间戳的 JSON、分段 SRT 字幕。没有带时间戳的人声时明确失败。
- 配乐使用本机 ACE-Step 生成纯音乐，描述最多 2000 字，时长为 10–240 秒整数，返回可试听、下载的 WAV。

Worker 从 `GET http://127.0.0.1:7868/config` 探测 `asr` / `music` API，再通过既有媒体 catalog 声明能力。旧 Worker 不声明新操作，页面禁用对应提交，服务端也拒绝新任务。
7868 固定走 `/gradio_api/upload`、`/gradio_api/call/asr`、`/gradio_api/call/music` 与完成事件流；结果仅从固定 loopback 文件接口读取，不跟随返回 URL，也不把本机路径投影给浏览器。
JSON 和 SRT 仅作为受租约、fencing 与任务归属限制的 Worker 输出，用户上传类型不扩大。

转写和配乐开始前等待 8189 的视频队列及声音忙碌状态清空。通过 Studio 提交的四类任务由同一 Worker 顺序处理。直接从旧 7868、ComfyUI 或其他客户端提交的重任务不属于 Studio 调度，使用期间应避免并发操作这些入口；本候选不修改这些既有服务或清理其队列。

本候选验证使用独立 loopback 4318 预览和独立验收数据，复用实际 HTTP 媒体处理器、ResidentWorkerBroker、MediaDevice 与真实本机引擎；不连接生产数据库，不替换常驻 Worker，不启动生产发布。正式启用需要同时更新 Console 和媒体 Worker，更新前等待当前任务结束并保留 journal。


### 2026-12-05 候选实测

四类真实任务全部成功：H3视频608×352/24fps/2.333333秒、有音轨（引擎95.9秒）；参考模式克隆WAV4.16秒（引擎21.31秒）；以上新配音转写18个词级时间戳并生成JSON/SRT（端到端5.6秒）；ACE-Step配乐WAV10秒（端到端24.071秒）。浏览器实际播放三种媒体无错误，SRT真实下载与保存产物哈希一致，三种媒体全量解码通过。识别将“开启”写成“开起”，正式字幕需校对，不把链路成功等同于逐字准确或艺术质量验收。

28项相关回归测试、Console类型检查及33页构建通过；git diff --check通过。仓库lint命令报告未启用ESLint，未将其作为完整lint证明。1440px桌面和390px手机实际页面无横向溢出，控件/文件选择44px，输入16px，键盘Tab组件导航通过；独立界面复核 disposition: ship，普通扩展继续保留现有设计规范。此结果仅属于候选本机验收，未提交或发布本次功能，也不替换生产运行版本。

## 自动配音候选

自动配音位于声音克隆前。支持文案、语气、语速、人声音量以及当前用户在当前项目内生成的背景音乐。混音时自动降低讲话段的背景音量。纯人声和配乐版分别保存为 WAV。试听、生成和音色管理沿用现有项目范围与影音权限。

音色包含四个园区预设、八个 VoxCPM2 Voice Design 合成音色和十二个 Kokoro 普通话参考音色，并兼容用户保存的音色。Kokoro 参考 WAV 由 [Kokoro v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 合成，使用 [sherpa-onnx 官方模型包](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2)。制造工具版本 2.0.3，模型包 SHA-256 为 `b78e1ac42b852e839cceaafbe88f66806bf5860992d1d7b9a3f2ad1198427aed`。随包保留 Apache 2.0 授权、上游音色 ID、共同朗读稿、时长和 WAV 哈希。运行时由 VoxCPM2 使用这些片段作参考，不安装 Kokoro 或 Python 推理环境。

正式发布时，Console 与 Mac Worker 必须随同一个版本更新。Worker 仅在可运行 FFmpeg 时注册自动配音，并仅上报实际存在的参考文件。Worker 分发包需包含 `packages/managed-capability-apps/voice-references/` 全目录；发布前校验清单。回退时保留媒体数据和 Worker journal。

- 选择「用文字设计音色」可创建新音色。试听和正式生成都使用当前描述，最多 100 字。切换音色或编辑描述后，页面清除之前的自定义试听。
- 固定音色试听由 Console 提供，沿用项目权限与影音下载权限。园区预设和 VoxCPM2 合成音色的成品片段在 `voice-references/samples/`，Kokoro 普通话沿用同目录上级的参考 WAV。「我的音色」直接播放用户已保存的参考片段。固定样片无需提交生成任务，Mac Worker 离线时可以播放。

- 自动配音将文案与设置并列显示，手机上按顺序排列。音色选择器支持按用途筛选、先听固定样片再选用，语速提供常用档位。提交按钮下方显示本次进度和成品，较早的作品可在「最近作品」中展开。
