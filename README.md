# 小树洞 0.1.0 · 主体架构雏形

Git 发布标签：`v0.1.0`。协作、版本标记及历史恢复见 [Git 与版本管理](docs/Git与版本管理.md)。

每次修改后的必做流程见 [项目操作手册](docs/操作手册.md)，执行规则同时记录于根目录 AGENTS.md。

Windows x64 Electron 桌面程序。双击 `启动小树洞.cmd` 体验。
独立运行版：`dist/LittleTreehole-win32-x64/LittleTreehole.exe`。保留同目录全部文件，不能只复制 exe。关闭工作台即退出软件。

已实现：管理窗口、透明置顶桌宠、手动问候、基础呼吸动画、设置保存、规则检查、模块注册与启停、日志和示例模块。

未实现：自动调度、模型、录音、记忆、对话、知乎、正式安装程序与签名。开启主动开口目前不会自动邀请；手动问候不消耗预算。

## 开发命令

需要 Node.js 24。在本目录 PowerShell 执行：

```powershell
$env:npm_config_cache="$PWD\.cache\npm"
$env:ELECTRON_CACHE="$PWD\.cache\electron"
$env:TEMP="$PWD\.cache\tmp"
$env:TMP=$env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force
npm.cmd ci --ignore-scripts
node node_modules/electron/install.js
npm.cmd test
npm.cmd run smoke
npm.cmd start
npm.cmd run package
```

仅执行 Electron 官方运行时下载脚本，其余依赖安装脚本禁用。版本锁定见 package-lock.json。

源码运行数据在 runtime，打包运行数据在 exe 旁的 runtime。缓存在 .cache，测试报告和截图在 artifacts。当前为便携目录模式，必须有目录写入权限。

协作请阅读 docs 下的接口、交付模板与下一步开发步骤。源码交付包不包含依赖、缓存、运行数据；普通用户使用 Windows 雏形包，无需 Node。

模块接入基线现为 0.2.0（API 1），参见 [模块接入指南](docs/模块接入指南.md)。
