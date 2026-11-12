# 小树洞 0.3.0 · EXE 与后台运行

Git 发布标签：`v0.3.0`。协作、版本标记及历史恢复见 [Git 与版本管理](docs/Git与版本管理.md)。

每次修改后的必做流程见 [项目操作手册](docs/操作手册.md)，执行规则同时记录于根目录 AGENTS.md。

Windows x64 Electron 桌面程序。解压 Windows 程序包，双击 `LittleTreehole.exe` 启动，无需 Node 或命令行。
独立运行版：`dist/LittleTreehole-win32-x64/LittleTreehole.exe`。保留同目录全部文件，不能只复制 exe。关闭工作台后主体继续运行，桌宠保持当前显隐状态；“转入后台”隐藏所有窗口。右下角托盘（可能在折叠菜单中）可打开工作台、显示/隐藏桌宠或退出小树洞。重复启动会恢复现有工作台，不会启动第二份主体。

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

## 后台启动

`LittleTreehole.exe --background` 可直接以后台模式启动，保留托盘且不展示窗口。普通启动展示工作台和桌宠。退出请使用托盘菜单“退出小树洞”；退出时由主体停止模块并释放资源。后台常驻不等于开机自启动，不会自动启用主动开口、联网或麦克风。

后台运行是 apps/desktop/background.cjs 的主体服务，不作为可停用的功能模块。模块通过原有上下文运行，不应创建自己的托盘或退出整个应用。便携程序须保留完整目录，不能单独搬走 EXE。

各模块的开发步骤、主体接口前置条件与验收清单统一存放于 [模块开发流程](docs/模块开发流程/plan.md)。
