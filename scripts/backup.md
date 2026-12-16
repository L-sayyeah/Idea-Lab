# IDEA LAB 备份与恢复

在项目根目录打开 PowerShell。以下示例使用 Windows PowerShell 5.1，`RemoteSigned` 只对本次进程生效。请先确认 Docker Desktop 正在运行，`db` 已就绪。

## 备份到独立介质

将 `E:\IdeaLab` 换成已接入的加密移动硬盘目录或可写的 NAS 共享目录。也可用 `.\backups` 临时测试，同一块硬盘损坏时本机副本也可能丢失。

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\backup.ps1 -Destination "E:\IdeaLab"
```

备份期间暂停写入服务 `app`，只读画廊 `site` 保持在线。请勿同时修改文件或数据库。脚本导出 PostgreSQL、复制完整 `data`（含私有附件、作品各版本和当前版本指针），按原状态启动应用，逐项核对 SHA-256。成功时输出独立的 `idealab-时间_标识` 目录，旧备份不会被覆盖。请勿使用残留的 `.partial` 目录。

**备份含私密资料，未自动加密。** 请单独妥善保存同一版本的项目源码以及加密的 `.env`，尤其是 `PAYLOAD_SECRET` 和 `POSTGRES_PASSWORD`。脚本不会把这些配置复制到备份中。请勿将备份放入公开站点或提交到代码仓库。

## 验证与恢复

把变量改为上一步输出的**单个备份目录**。默认离线检查归档头、清单和全部数据文件，不连接 Docker。校验可发现损坏，只从可信介质恢复。

```powershell
$copy = 'E:\IdeaLab\idealab-20261216_023000_ab12345678'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\restore.ps1 -Backup $copy
```

确认需要回到该时间点后，先关闭其他数据库连接，预留一套新库和数据文件所需的空间。新主机先放回同版本项目及原 `.env`，运行 `docker compose up -d db`，等数据库健康检查通过。恢复演练建议用独立主机，避免同名 Compose 项目相互影响。

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\restore.ps1 -Backup $copy -Apply
```

脚本先核对文件、导入临时新库，再暂停正在运行的 `app` 与 `site`，切换并恢复原运行状态。旧库保留为 `idealab_old_时间_标识`，旧文件保留在 `backups\restore-时间_标识\previous-data`。若切换被打断或提示状态不明，请保持应用停止，先确认数据库和文件属于同一版本。不要删除这些保留副本。

新主机恢复成功后运行 `docker compose up -d --build`。检查登录、历史实践、附件下载和公开画廊。建议每月做一次实际恢复演练，定期检查剩余空间。

## 可选的每日备份

在 Windows 任务计划程序中选择能访问 Docker 和备份介质的账户，在空闲时段运行 `powershell.exe`，参数如下。将两个路径换为实际绝对路径，并启用“如果任务已在运行，则不要启动新实例”。使用 NAS 时优先写完整共享路径。

```text
-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "D:\idea-lab\scripts\backup.ps1" -Destination "E:\IdeaLab"
```

首次手动运行任务，确认返回码为 0、出现新备份并通过离线校验。脚本不会自动创建任务或清理历史副本。
