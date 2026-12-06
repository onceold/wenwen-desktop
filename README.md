# 问问 v0.33.2 · Windows x64 桌面陪伴

完整解压 Windows 便携包，双击 `LittleTreehole.exe` 启动。可直接打开同目录的「动作试映.html」预览 21 种姿态。首次使用、配置和升级步骤见[便携版使用说明](docs/便携版使用说明.txt)。

在「设置 → 知乎账号」中使用系统默认浏览器登录，或退出当前会话。授权在独立窗口完成，登录状态最长保留一小时。

在耳旁菜单的「动作」里选「AI 自主」，当前模型就会安排日常动作。两步之间通常相隔 90 秒，可延至 5 分钟。短动作只做一次。此选项独立于主动聊天，选择手动动作即可停用。详见[使用说明](docs/便携版使用说明.txt)。

桌宠支持动作切换、拎起和落地、与桌面图标互动及减动模式。耳旁菜单可打开文字聊天与按住说话。普通话在本机转写，松开后向已配置的模型发送文本。工作台管理模块、主动邀请、静默、记忆和模型配置。聊天支持自愿预约次日问候，以及在明确要求时查询知乎并显示带署名的来源。

本版本包含 Electron 桌面端、主体模块、Node 网关及 Cloudflare Worker 的开发源码。Windows 程序使用内置在线服务或个人模型。网关配置见[内置服务](docs/问问内置服务.md)，语音模型来源与校验见[中文语音转写](docs/中文语音转写.md)。本地 Worker 使用自己的锁文件，在 services/wenwen-worker 下安装依赖后可执行 `node --test gateway.test.mjs` 和 `npm exec -- tsc --noEmit`。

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
# 准备上述离线语音模型；打包时设置 WENWEN_SERVICE_URL 为自己的服务地址。
npm.cmd run package
```

仅执行 Electron 官方运行时下载脚本，其余依赖安装脚本禁用。版本锁定见 package-lock.json。

源码运行数据在 runtime，打包运行数据在 exe 旁的 runtime。缓存在 .cache，测试报告和截图在 artifacts。当前为便携目录模式，必须有目录写入权限。

协作请阅读 docs 下的接口、交付模板与下一步开发步骤。源码交付包不包含依赖、缓存、运行数据；普通用户使用 Windows 便携包，无需 Node。

模块接入基线现为 0.2.0（API 1），参见 [模块接入指南](docs/模块接入指南.md)。

## 后台启动

`LittleTreehole.exe --background` 可直接以后台模式启动，保留托盘且不展示窗口。普通启动展示工作台和桌宠。退出请使用托盘菜单“退出小树洞”；退出时由主体停止模块并释放资源。后台常驻不等于开机自启动，不会自动启用主动开口、联网或麦克风。

后台运行是 apps/desktop/background.cjs 的主体服务，不作为可停用的功能模块。模块通过原有上下文运行，不应创建自己的托盘或退出整个应用。便携程序须保留完整目录，不能单独搬走 EXE。

各模块的开发步骤、主体接口前置条件与验收清单统一存放于 [模块开发流程](docs/模块开发流程/plan.md)。
