# Changelog

All notable changes to LifeBoard are documented in this file.

## 2026-12-17

### 界面、动效与键盘体验

- 官网首页换成按当前工作台绘制的示意界面，适配浅色、深色和小屏，不再使用旧版截图。工作台在手机上缩短状态区，让「今日」内容和操作更早出现。
- 天气画面离开视口或页面转入后台时暂停 Pixi 动画，返回后恢复。官网缩放、切换「减少动态效果」或动效加载失败时，不会残留重复的固定面板，静态内容仍可使用。
- 待办和书签的键盘顺序与页面显示一致。「更多」主动关闭时焦点回到原按钮，跳转时交给目标页；取消待办删除会回到对应按钮。
- 修正 15 天预报无地点、不可用或失败时的标题层级。异步预报返回不再抢走键盘焦点；浏览器测试用模拟响应覆盖成功和失败。
- 生产打包的不同输出目录都不应包含仅供本地参考的天气素材；持续集成增加了浏览器备份恢复和键盘验收。本次不修改浏览器数据格式、已保存的天气偏好或部署配置。

### 当前位置天气

- 主动使用当前位置时，在取得同意后显示能确认的省、市和区县；名称服务不可用时显示粗略坐标，不猜测街道或门牌。
- 小米天气已启用且支持中文地点时，新用户默认优先使用小米；主动定位时只在确认匹配地点后优先加载小米预报，不覆盖用户已有的天气源偏好。不支持或找不到匹配项时，用可用来源加载已识别区域的天气。
- 拒绝、取消或离开页面后，不继续本次查询，也不会让旧定位结果覆盖当前天气。

### 界面与无障碍

- 更新 LifeBoard 的品牌标识、暖象牙白与墨绿深色主题、编辑式字体和导航。首页把四张指标卡合并为一条状态带，重新组织今日焦点、近期安排和天气侧栏；移动端保留单列布局与安全区。
- 天气页突出当前城市、温度和场景，将预报改为更清晰的时间线，修复 15 日预报导致整页横向溢出的问题。保留减少动态效果、强制颜色和静态画面的降级方式。
- 改善日历键盘选择、城市搜索焦点回归和表单交互；将落地页拆成 Hero、Story、Demo、Entry，并用现有产品界面截图替代重复模型。

### 数据与可靠性

- 集中管理现有浏览器存储键，键名保持不变。Todo 数据读取失败后阻止写入，支持重新读取和保存原始数据副本；任务、倒计时和书签的新增与备份校验使用相同的条数上限。便携备份的导出与导入上限统一为 16 MiB，失败时不会生成不完整文件或静默丢弃记录。
- 天气备份模块升级为 v2，完整保留小米定位来源及受支持的供应商城市标识。仍可导入旧备份；恢复继续在写入前保存原状态、写后回读校验并在失败时回滚。
- 将当前预报、偏好、收藏、搜索、空气质量和长期预报拆成独立模块，保留现有天气 Store 接口。取消或切换后的旧响应不会覆盖新状态；Pixi 在同一场景仅初始化一次。
- 彩云和高德代理共享请求体大小、上游超时和响应大小限制；彩云保留 429 和 Retry-After，不再将限流报成 Token 错误。

### 验证

- 8 组 Vitest 共 580 项通过，生产构建通过。浅色、深色各通过 38/38 项路由和视口验收，axe 无严重或危急问题，无浏览器控制台错误。
- 在隔离浏览器中验证了创建数据、刷新、真实文件导出、清空、导入和再次刷新，以及键盘操作和 Pixi 场景切换、卸载。

### 注意事项

- 本次不改变现有存储键，也不删除旧浏览器数据。浏览器本身可能在达到 16 MiB 文件上限前耗尽存储配额；降级前建议保留新版备份，因为旧应用不一定能读取天气 v2。
- Pixi 仍有一个既有的按需分包大小警告。本轮天气验收使用合成数据，未使用真实服务密钥或真实定位。

## 2026-06-14

### Initial Release

- Added a local-first Home dashboard connected to real module state.
- Added weather search, current conditions, forecasts, and practical advice through Open-Meteo.
- Added locally persisted todos and countdowns.
- Added private in-browser text and data tools.
- Added locally persisted bookmarks with categories, search, and pinning.
- Added Settings controls for themes, local data review, backup, restore, privacy, and selective clearing.
- Added responsive navigation, light and dark themes, accessible states, and unknown-route recovery.
- Added release-readiness fixes for weather persistence, date rollover, theme initialization, documentation, metadata, and Vercel SPA routing.
