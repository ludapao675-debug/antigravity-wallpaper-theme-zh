# 陆大炮主题工坊 · Google Antigravity 壁纸与主题插件

**陆大炮主题工坊**是陆大炮（[ludapao675-debug](https://github.com/ludapao675-debug)）主导开发的第三方 Windows 桌面插件。你可以在 Antigravity 里让照片按顺序轮换，把本地视频设为动态壁纸，或从一张图提取颜色，分别调整侧栏、输入框和聊天气泡。

**[下载 Windows 预览版 0.1.0-rc4](https://github.com/ludapao675-debug/antigravity-wallpaper-theme-zh/releases/download/v0.1.0-rc4/Ludapao-Theme-Workshop-0.1.0-rc4-Windows.zip)** · [版本说明和 SHA-256](https://github.com/ludapao675-debug/antigravity-wallpaper-theme-zh/releases/tag/v0.1.0-rc4) · [反馈问题](https://github.com/ludapao675-debug/antigravity-wallpaper-theme-zh/issues)

| 使用前确认 | 要求 |
| --- | --- |
| 适用程序 | Windows 版 Google Antigravity 桌面端。安装器最低要求 2.36.0，已在 2.40.0 验证侧栏和面板，在 2.42.0 验证后台连接 |
| 本机环境 | [Node.js](https://nodejs.org/) 22 或更高版本、[PowerShell](https://github.com/PowerShell/PowerShell/releases) 7 或更高版本 |
| 打开工坊 | 从开始菜单启动 **Theme Workshop - Antigravity**，点击左侧「自定义主题」或按 `Alt + Shift + T` |
| 可选软件 | 本地图片、视频和配色都可以独立使用。浏览 Steam 壁纸库才需要 Wallpaper Engine |

![陆大炮主题工坊 0.1.0-rc3 界面设置，展示深海金、暮紫、从图片取色和气泡预览](docs/screenshots/workshop-rc3.png)

## 如何安装或更新

1. 下载上面的 Windows ZIP，完整解压到打算长期保留的文件夹。GitHub 的 **Source code** 压缩包需要自行构建。升级时建议解压到新目录，先保留原目录。
2. 保存工作并完全退出 Antigravity。在能看到 `scripts` 和 `dist` 的解压目录中打开终端，运行以下命令。

```powershell
node --version
pwsh --version
pwsh -NoProfile -File .\scripts\install-win.ps1
```

3. 安装器会注册本地主题服务并创建开始菜单快捷方式。打开 **Theme Workshop - Antigravity**，在 **Plugins** 下方点击「自定义主题」。看到「静态壁纸」「动态壁纸」「界面设置」「字体排版」四个标签就可以开始了。

安装位置不同？把下面的示例路径换成你的桌面端程序路径。

```powershell
pwsh -NoProfile -File .\scripts\install-win.ps1 -AntigravityPath "D:\Apps\Antigravity\Antigravity.exe"
```

## 如何让静态壁纸自动切换

打开「静态壁纸」，点「选择文件夹」，选一个**直接包含至少两张可读图片**的目录。先用「上一张」「下一张」试切，再把「图片来源」设为「当前文件夹」，「轮换顺序」设为「顺序」，「定时轮换」设为「1 分钟」。确认出现「正在轮换」后可以关闭工坊面板。

- **只轮换喜欢的图片**。在图库中给至少两张图片点星标，选择「收藏夹」作为轮换来源。若显示「已就绪」，点「开始轮换」。
- **照片被裁掉了**。选「完整适应」保留全图。想铺满窗口时，选「铺满裁剪」，用九宫格调整位置，再调整取景缩放。
- **只显示一张图**。关闭定时轮换，选中图片。若预览上方显示「当前使用动态壁纸」，点「使用静态壁纸」。

## 动态壁纸、配色与字体

| 想做什么 | 操作 |
| --- | --- |
| 把视频设为背景 | 将本地 MP4 或 WebM 拖到主窗口空白处。拖进聊天输入区会按附件处理 |
| 使用 Wallpaper Engine | 打开「动态壁纸」浏览本机壁纸库。部分场景只能显示预览，效果取决于素材和渲染支持 |
| 从图片生成配色 | 「界面设置」→「从图片取色」→ 检查侧栏与气泡 →「应用配色」。展开「保存的主题预设」保存搭配 |
| 只改字体和行距 | 在「字体排版」调整正文字号、行高、字距和对话宽度。代码块保留等宽字体 |
| 暂停背景动效 | 选择「静态专注」。想临时查看原始外观，点击「对比原生界面」 |

## 常见问题

**更新 Antigravity 后插件显示 Added，侧边栏却没有入口？**

Added 仅说明插件已登记。完全退出所有桌面端窗口，再从工坊专用快捷方式启动。2.40.0 改用了本机 HTTP 页面和 Plugins 导航，rc3 已适配这两处变化。如果重启电脑后入口再次消失，请升级到 rc4。它会识别 Windows 复用旧进程号的情况。仍然没有入口时，查看安装目录的 `daemon.log`，出现 `Theme attached to a verified desktop window` 表示已连接。反馈时附上版本和相关错误行，隐去个人路径及令牌。

**为什么切换按钮是灰色的？**

「选择图片」只导入单张图片。检查「图片来源」是否指向有图片的文件夹或收藏夹。当前图已是列表中唯一可用的图片时，没有下一张可以切换。文件移动后请刷新图库或重新选择文件夹。

**公开包里有示例壁纸吗？**

ZIP 内置「深海金」「暮紫」两套原创配色，并保留旧主题的兼容色。壁纸由你自己选择。导出预设分享的是设置，接收者需要另外准备本地素材。

**工坊怎样连接桌面端？**

专用快捷方式在本机回环地址启用随机调试端口，后台服务通过它载入主题界面。调试接口可以访问窗口内容，请仅在可信设备使用，不要转发端口或分享连接地址。主题设置和导入素材保存在本机。安装目录需要保留，便于服务加载代码。

**如何卸载？**

退出 Antigravity，在当前安装目录运行 `node scripts/uninstall.js`，然后从原来的 Antigravity 快捷方式启动。卸载会移除工坊注册和专用快捷方式，保留个人偏好及导入素材。

## 作者与项目来源

我是陆大炮。这个项目从中文界面和可拖动的悬浮面板起步，后来我把日常换壁纸、调配色、保存预设和排查问题的流程做成了现在的主题工坊。

我主导开发的部分包括静态图库与轮换、本地媒体导入、一图取色、主题预设、字体排版、Windows 安装升级及桌面端适配。可以从 [工坊交互](engine/workshop.js)、[主题渲染](engine/core.js)、[本地服务](daemon/) 和 [自动化测试](https://github.com/ludapao675-debug/antigravity-wallpaper-theme-zh/tree/main/tests) 查看实现。

项目基于 [nimosocute 的主题引擎](https://github.com/nimosocute/antigravity-wallpaper-engine-theme) 扩展，源头是 [giakiet22102006 的主题技能](https://github.com/giakiet22102006/antigravity-custom-theme-skill)。保留 MIT 许可和原作者署名。详见 [LICENSE](LICENSE) 和 [第三方声明](THIRD_PARTY_NOTICES.md)。本项目由社区独立维护，与 Google 无官方隶属关系。

## 源码构建与测试

使用 Python 3.11、Pillow、Node.js 22 和 PowerShell 7。在仓库根目录执行以下命令。仅生成 Windows 发行包时可直接运行第二条命令。

```powershell
python scripts/build_payload.py
python scripts/package_release.py
python -m unittest discover -s tests -p "*_test.py" -v
node --test tests/*.test.js
```

浏览器用例需要 Playwright 和 Chromium。可用 `WORKSHOP_PLAYWRIGHT` 指定模块路径，`WORKSHOP_CHROME` 指定浏览器程序。可选推理滑条仅在源码构建时加 `--with-effort-slider` 启用。参见 [更新记录](CHANGELOG.md) 和 [配色字段](references/theme-schema.md)。

## English overview

**Ludapao Theme Workshop** is a community-built wallpaper and theme plugin for Google Antigravity on Windows. Rotate local photos, play MP4 or WebM backgrounds, extract a color palette from an image, and save typography and chat styles. Wallpaper Engine is optional.

[Download the Windows preview](https://github.com/ludapao675-debug/antigravity-wallpaper-theme-zh/releases/tag/v0.1.0-rc4), extract the ZIP, quit Antigravity and run `pwsh -NoProfile -File .\scripts\install-win.ps1` with Node.js 22+ and PowerShell 7 installed. Start **Theme Workshop - Antigravity** and press `Alt + Shift + T`. The workshop interface is in Chinese.
