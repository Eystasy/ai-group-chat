<div align="center">
  <img src="build/icon.png" width="96" alt="AI群聊 图标">
  <h1>AI群聊</h1>
  <p>让多个 AI 角色在一个群里讨论、脑暴和协作的桌面应用</p>
</div>

## 界面预览

| 浅色 | 暗黑 |
| --- | --- |
| ![浅色主题](docs/light.png) | ![暗黑主题](docs/dark.png) |

## 功能

**七种对话模式**

| 模式 | 说明 |
| --- | --- |
| 💬 常规模式 | 单个角色一问一答 |
| 🗨️ 自由讨论 | 成员互相接话 |
| 🔨 主持模式 | 由 AI 主持，引导有序发言 |
| ⚡ 风暴模式 | 多轮脑暴 |
| 💼 工作模式 | 分工协作完成任务，可生成文件 |
| 🌶️ 毒舌模式 | 辛辣点评 |
| 👍 夸夸模式 | 正向鼓励 |

**其他**

- 自定义角色（性格、模型、备用模型），支持分享码导入导出
- 支持 OpenAI 兼容接口和本地 Ollama
- 图片与文本附件（最多 5 个）、群内投票、对话摘要、全文搜索
- 浅色与暗黑两套主题

## 隐私与数据

- 聊天记录和设置保存在本机。API Key 使用系统加密后存储。
- 发送的消息和附件会传给你配置的模型接口。
- 可开启脱敏，发送前隐藏手机号、身份证号、邮箱和密钥。图片内容无法脱敏，文字也不保证全部识别。
- 导出的备份文件可能包含聊天记录和 API Key，请勿公开分享。

## 使用

1. 打开“设置”，填写接口地址（`https://` 开头，本地服务可用 `http://`）和 API Key。软件不预设任何服务商，请自行填写。只用本地 Ollama 或自定义模型时，默认接口可以留空。
2. 点“拉取模型”，给成员选择模型，再点“测试连接”。
3. 回到聊天页，选择模式，发送话题。

## 开发

需要 Node.js 22.12 以上和 [pnpm](https://pnpm.io)。

```bash
pnpm install
pnpm dev        # 开发运行
pnpm typecheck  # 类型检查
pnpm build      # 编译到 out/
```

## 打包

Windows：双击 `一键打包.bat`，安装包生成在 `dist/`，安装时可选择目录。

也可以手动执行：

```bash
pnpm build
pnpm dlx electron-builder@26 --win --publish never
```

macOS 版需要在 Mac 上将 `--win` 换成 `--mac`。安装包未做代码签名，系统可能提示“未知发布者”。

## 目录结构

```
build/          应用图标
docs/           界面截图
src/
  main/         主进程：模型调用、调度、数据库、备份
  preload/      安全桥接
  renderer/     React 界面
  shared/       主进程与界面共用的类型和逻辑
一键打包.bat     Windows 打包脚本
```

技术栈：Electron、React、TypeScript、electron-vite、SQLite（`node:sqlite`）。

## 许可证

[MIT](LICENSE)
