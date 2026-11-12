# Git 与版本管理

仓库位置：`D:\codex项目\软件`。主分支：`main`。当前应用版本：`0.3.0`，发布标签：`v0.3.0`，对应 EXE 与主体后台常驻。

## 管理范围

源码、共享接口、测试、脚本、文档、依赖清单和 package-lock.json 全部纳入 Git。依赖目录、缓存、运行数据、构建产物、测试截图、密钥和环境配置不提交；依赖通过锁文件恢复。

`.gitattributes` 统一代码文本为 LF，Windows 启动脚本为 CRLF。版本历史和标签保存在本地 `.git` 中；目前没有远程仓库，没有上传到 GitHub 或其他平台。

## 版本规则

- 使用 `主版本.次版本.修订版本`，标签统一加 `v` 前缀。
- 修复已有行为：修订版本，例如 0.1.1。
- 新增兼容功能：次版本，例如 0.2.0。
- 正式版后的破坏性变更：主版本，例如 1.0.0 → 2.0.0；0.x 阶段的破坏性变更至少提升次版本，并明确迁移方式。
- 仅文档或开发管理变更可以不提升应用版本，使用新的 Git 提交记录。
- 每轮修改均执行 [操作手册](操作手册.md) 的收尾流程；纯文档轮次增加 `checkpoint/vX.Y.Z/NNN` 注释标签，并生成对应源码包、Git 备份与校验值。
- 每个发布标签均使用注释标签，包含范围和验证结果；已发布标签不得移动或覆盖。
- 标签版本必须与 package.json、package-lock.json 和 CHANGELOG.md 的发布条目一致。应用显示和打包版本由 package.json 提供，标签用于锁定对应提交。

## 日常协作

```powershell
git status
git switch -c feature/模块英文名称
# 实现一个完整的小改动
npm.cmd run check
npm.cmd test
git add 要提交的文件
git diff --cached
git commit -m "feat: describe the completed change"
```

修复分支使用 `fix/问题名称`，开发工具分支使用 `chore/事项名称`。提交类型使用 feat、fix、docs、test、refactor、chore。每个模块独立提交；合入 main 前完成审查和相关测试。模块接口版本 apiVersion 与应用版本分开管理。

## 发布流程

以下以尚未发布的 0.2.0 为例，不要重新标记已有的 v0.1.0：

```powershell
git switch main
git status --short
# 确认工作区干净、目标变更已经集成
npm.cmd version 0.2.0 --no-git-tag-version --ignore-scripts
# 更新 CHANGELOG.md，补充本次功能和验证记录
npm.cmd run check
npm.cmd test
npm.cmd run smoke
npm.cmd run package
# 验证打包程序后提交并标记
git add package.json package-lock.json CHANGELOG.md docs
git diff --cached
git commit -m "chore: release v0.2.0"
git tag -a v0.2.0 -m "Release v0.2.0: describe scope and validation"
git show v0.2.0 --stat
```

生成和分发的安装包、源码包及校验值应标注相同版本；构建产物存于 dist，不写入 Git。发布构建从对应标签检出，在可写的独立目录构建，不修改发布标签。

## 查看与恢复

```powershell
git log --oneline --decorate --all
git tag -n
git show v0.1.0 --stat
git diff v0.1.0..main
# 查看旧版本时先保证没有未提交变更
git switch --detach v0.1.0
# 返回主线
git switch main
```

不要使用强制重置覆盖未提交工作。需要撤销已提交的变更时优先使用 git revert，保留历史。

## 备份与远程

本次完整仓库备份为 `dist/小树洞-v0.1.0-git仓库.bundle`，包含提交历史、分支和标签。恢复时在另一个空目录执行：

```powershell
git clone "D:\codex项目\软件\dist\小树洞-v0.1.0-git仓库.bundle" "恢复目录"
```

bundle 是生成时的快照，后续提交后需要重新备份；源码 ZIP 不包含 Git 历史，不能代替 bundle 或远程仓库。拿到远程仓库地址后再配置 origin，并显式推送 main 与发布标签；不要把运行数据、密钥或缓存上传。
