# 工作台共享控件规范

首个应用页面：影音工作台。保留 ANKSEN 品牌与五套主题；采用 Apple Design 的清晰层级、渐进呈现、可见反馈和易于触控原则。适用于 Web 工作台，不模拟原生 macOS 窗口。

## 接入方式

全局入口 `surface-system.mjs` 导入 `control-system.mjs`，由现有 Console 渲染器统一加载。页面根节点添加 `ui-workspace` 才启用控件规则；其他页面逐个接入并验证。禁止复制页面内颜色、边框和按钮实现。

| 类名 | 用途 |
| --- | --- |
| ui-workspace | 控件作用域及 44px 控件高度、8px 字段内间距 |
| ui-toolbar / ui-project-field | 项目选择与状态；手机纵向排布 |
| ui-section | 内容区，桌面24px、手机16px内边距 |
| ui-tabs | 功能切换；手机两列，末项独占一行 |
| ui-field | 标签与复合控件，显式 for/id 关联 |
| primary-action | 页面主要提交操作；普通按钮为次要操作 |
| ui-file / ui-file-name / ui-upload | 文件选择、已选文件名与素材区域 |
| ui-action-bar | 相关操作，12px间隔，手机主操作铺满 |
| ui-note / ui-status / ui-result | 说明、设备状态、结果区 |

输入内容16px，标签14px，区段标题20px；正文行高1.5。文本域至少128px，可调整高度。颜色全部来自既有 `--theme-*` 令牌，不引入新主题。业务布局（双栏、结果媒体尺寸）仍归页面。

功能标签需配合 tablist/tab/tabpanel、aria-selected、aria-controls 和漫游 tabindex；支持左右方向键及 Home/End。选中项同时使用边框、字重和下划线。按钮提供 hover/active/disabled/focus-visible；处理中通过 aria-busy 呈现文字反馈，失败后恢复。文件输入保留原生键盘能力，隐藏原生按钮外观；文件名使用 textContent。

## Apple Design 对应

- Buttons / Best practices：自定义按钮必须有按压状态；主要动作具有明确主次。
- Layout / Visual hierarchy：渐进呈现；高级参数默认收起，参考图片仅图生模式显示。
- Segmented controls / Best practices：相关功能成组，并清楚显示选中项；五项功能保持原有 Web 标签语义。
- Entering data / Best practices：优先提供选项；分辨率展示横竖方向，固定模型配置用说明文字而非只读输入框。
- Accessibility：44px触控基准、可见焦点、选中状态不只靠颜色；减少动态效果及强制色彩适配。

本次使用本机 apple-design skill 与其 references；辅以 Impeccable craft-floor 检查。未宣称完成完整 WCAG 或所有辅助技术认证。

## 验证记录（2026-12-05）

生产页面只读确认结构；候选在独立 loopback 预览中使用真实渲染器、真实样式与客户端脚本，设备和空结果为隔离样本。预览禁止 POST，不代表本次生产生成验收。

- 桌面CSS宽1600和手机CSS宽390：单一主标题、无横向溢出、五项功能可切换；控件约44px（渲染取整43.99），输入16px，文本域128px。
- 图生/文生切换：参考图片显示/隐藏并同步 disabled/required。方向键切换焦点与选中状态同步；高级参数可展开。
- 配乐空描述：显示明确错误；隔离提交拒绝后 aria-busy 清除，项目选择恢复。
- 最终桌面深色视频页、手机深色声音页截图：已核对主题令牌与共享样式、计算字号/尺寸/布局、Apple Design/Impeccable 的层级与文案；无横向溢出或叠盖。此前截图发现重复标题、字号覆盖和文本域高度问题，已修复并复验。浅色桌面截图也完成层级与主题检查。

基于浏览器稳定状态的实际 RGB 计算 WCAG 相对亮度对比度：
- 浅色主按钮：5.15:1。
- 深色主按钮：7.19:1。
- 浅色提示文字：5.61:1。
- 深色提示文字：8.34:1。

五套主题继承既有令牌。本轮对浅色、深色完成稳定状态颜色核查；其余主题已验证选择和令牌切换，未作完整逐元素对比度审计。截图检查不等同实体手机、200%放大或屏幕阅读器验收；这些项目未执行。

命令：`node --check apps/console/web/assets/media-workbench.js`；三个相关 Node 测试文件；Console typecheck；Console build（33页）。Impeccable detect 对三个 mjs/js 文件仅支持正则扫描，无报告项，不能代替浏览器审查。

## 后续推广

按页面接入根作用域及共享类，保留业务功能和权限。每页至少检查桌面/390px、所有操作状态、主题和键盘；不得批量替换后直接发布。数据表、对话框等本轮未覆盖组件继续使用已有全站规范，后续按具体页面补齐。
