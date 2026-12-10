# Build Desk

把聊天中的想法变成可执行的构建任务，在自己的 Mac、Linux / WSL 或云端机器上运行，并从网站或 Dot 查询进度。

**网站：** https://build-desk-james.jamesbonds520.chatgpt.site

默认英文，侧栏可切换中文。未登录时显示清楚标记的浏览器演示；登录后使用私有工作区。

## 快速开始

1. 登录网站，进入“机器”，创建一台机器并保存仅显示一次的密钥。
2. 机器安装 Node.js 22.13 及以上。克隆仓库或从网站下载 runner ZIP。
3. 执行：

```sh
git clone https://github.com/Jameslovecs/build-desk.git
cd build-desk
node runner/index.mjs connect --url https://build-desk-james.jamesbonds520.chatgpt.site
node runner/index.mjs start
```

在隐藏输入提示中粘贴密钥，不要放到命令行参数、源码或聊天中。先从网站运行“连接检查”：它生成固定示例页面、验证并上传 ZIP，不消耗模型额度。

## 真正构建产品

在执行机器上安装官方 Codex CLI，使用已有账户登录。确认 `codex --version` 和 `codex login status` 正常，再运行：

```sh
node runner/index.mjs start --enable-codex --observe
```

`--observe` 可选，会把本机 Codex/Claude 会话标题和状态同步到私有工作区，不上传私有推理、原始工具输出或完整聊天。Windows 建议使用 WSL2；原生 Windows 支持连接检查，尚不支持本机会话观察。

在“构建工作流”中保存个人风格、测试要求和交付标准。每个构建保存独立版本快照；后续修改不会改变已启动的任务。追加构建会创建新工作区，并在有源码归档时恢复前一版源文件。

## Dot

站点所有者发布后可在 ChatGPT / Codex 的 Plugins → Personal → Created by you 中连接 Build Desk 插件。工具可以列出机器和任务、创建构建、查看结果、请求取消及读取工作流。若当前聊天没有出现工具，请开启新对话。

其他访客可使用网站和自己的 runner；插件是否可分发给访客取决于平台。暂不支持向关闭的 Dot 会话主动推送消息、实时插入指令或无缝跨机器迁移会话。

## 费用与边界

Build Desk 不会启用付费服务，不提供模型额度。真实 Codex 执行使用自己的账户额度及限制。生成产品的外部发布必须在需求中明确授权，不能保证所有项目都能自动部署。

每台机器同时执行一个托管构建。停止请求不撤销已发生的外部操作。机器休眠时无法执行；丢失心跳的活动任务标记中断，不会自动重跑。请在专用账户或虚拟机运行不可信需求。

详细信息见英文 [README](../README.md)、[安全模型](../SECURITY.md) 和 [运维说明](OPERATIONS.md)。
