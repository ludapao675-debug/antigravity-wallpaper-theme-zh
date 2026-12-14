---
name: antigravity-custom-theme
description: Install, configure or troubleshoot Ludapao Theme Workshop for Google Antigravity Desktop on Windows.
---

# 陆大炮主题工坊

以 [README](README.md) 的版本与安装步骤为准。使用 Windows 发行包时检查 `dist/theme_payload.js` 是否存在。源码检出使用 `python scripts/build_payload.py` 构建本地版本，发布使用 `python scripts/package_release.py`。

- 确认应用为 Antigravity Windows 桌面端。检查 Node.js 22+ 和 PowerShell 7+，在用户保存工作并关闭应用后安装。
- 安装使用 `pwsh -NoProfile -File scripts/install-win.ps1`。从 **Theme Workshop - Antigravity** 打开，检查 Plugins 下方的「自定义主题」或 `Alt + Shift + T`。
- 入口缺失时检查 `daemon.log` 的连接状态。保留本机回环地址、前端来源与主窗口验证。排查时避免公开调试地址和用户配置。
- 静态轮换需要当前文件夹或收藏夹提供至少两张可读图片。检查来源、间隔、动态壁纸状态及原生预览状态。
- 卸载使用 `node scripts/uninstall.js`。保留用户设置和媒体文件。
