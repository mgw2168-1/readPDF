# 听页 · 文件朗读器

把 PDF、Word、TXT 变成柔和的声音,安静地把书听完。有**独立安卓 APK**(小米手机)和**网页版**(华为鸿蒙平板/浏览器)两种形态。

> 技术栈、架构、构建与维护手册见 **[ARCHITECTURE.md](ARCHITECTURE.md)**。

## 当前交付（2026-11-28）

- **小米手机（HyperOS）**：独立 APK，`dist/TingYe-1.0.apk`（5.6 MB，自签名）。
  已在 Android 15 模拟器验证：PDF 导入、原生微软语音、后台播放、锁屏媒体键。
- **下载页**：`http://<Mac 局域网 IP>:8130/`（手机与 Mac 同一 Wi-Fi；装好后不再需要电脑）。
- **华为鸿蒙平板（7.0）**：APK 装不上，继续使用网页版；鸿蒙原生版需要 DevEco 工程与签名，另行处理。

## 安卓 APK 说明

架构（全部在手机本地，**不依赖 Mac / 云端服务器**）：

- WebView 加载内置的听页界面（`app/` 会被打包进 APK 的 assets）
- 原生 Kotlin 直连微软 Edge 神经网络语音（OkHttp WebSocket，免费，无需密钥）
- ExoPlayer 顺序播放 + 前台服务 + MediaSession，锁屏后继续一句一句读
- 文件、进度、语音缓存都在手机本地；在线语音只把当前句子发送给微软合成

构建（Mac，已装 JDK 17 / Android SDK 35 / Gradle 8.9）：

```bash
cd android
export JAVA_HOME=/Users/mgw/Library/Java/JavaVirtualMachines/jdk-17.0.21.1+2/Contents/Home
export ANDROID_HOME=/Users/mgw/Library/Android/sdk
~/gradle-8.9/bin/gradle :app:assembleRelease
```

产物：`android/app/build/outputs/apk/release/app-release.apk`，复制到 `dist/TingYe-1.0.apk`。

签名：`android/tingshu-release.jks`（alias `tingshu`，密码见 `android/keystore.properties`）。**保留这个文件和密码**，以后升级才能直接覆盖安装；卸载重装会丢书架。

手机下载页：

```bash
python3 -m http.server 8130 --bind 0.0.0.0 --directory dist
```

安装注意：

- 首次安装要允许浏览器/文件管理器“安装未知应用”，忽略 Play 保护提示
- 首次打开允许通知（锁屏控制需要）
- 小米/HyperOS：设置 → 应用设置 → 听页 → 省电策略 → 无限制；有自启动/后台弹出界面也允许；最近任务里锁定听页
- 在线语音需联网；华为鸿蒙平板不能再装这个 APK

## 网页版（平板）

## 现在能做什么

- 从平板文件管理器导入 **PDF / DOCX / TXT / Markdown**
- 自动识别章节,生成目录
- 逐句朗读、跟读高亮、点击正文任意一段从那里开始
- 记住每本书的进度,下次接着听
- 语速、音调、字号、行距、纸白/夜读主题
- 睡眠定时(5/15/30/60 分钟、读完本章)
- 锁屏媒体控制(在线语音模式下)
- 所有文稿和进度都只存在本机浏览器里,不上传

## 声音

两种引擎,可在设置里切换:

1. **系统语音(离线)** — 用平板自带的中文语音引擎,不联网,隐私最好;音质取决于设备。
2. **在线语音 · 自然音** — 微软神经网络语音(晓晓/云希/晓伊…),接近真人、柔和。需要联网,并且需要一个能访问的语音服务(当前开发版由这台 Mac 提供,端口 8125)。

## 本地运行(开发 / 测试)

```bash
cd /Users/mgw/Desktop/readPDF

# 静态应用(书架 + 阅读器)
python3 -m http.server 8124 --bind 0.0.0.0 --directory app

# 能力检测页
python3 -m http.server 8123 --bind 0.0.0.0 --directory diag

# 神经网络语音服务(需要 _research/venv 中安装 edge-tts)
_research/venv/bin/python _research/tools/tts_server.py
```

平板与 Mac 连同一个 Wi-Fi,浏览器打开:

- 应用:`http://<Mac 的局域网 IP>:8124/`
- 检测:`http://<Mac 的局域网 IP>:8123/`

查看局域网 IP:`ipconfig getifaddr en0`。

Mac 需要保持开机;可用 `caffeinate -i` 防止休眠。

## 目录

```
app/                静态应用(可直接部署到任意静态托管)
  index.html
  css/app.css
  js/app.js         界面、播放器、进度
  js/parse.js       PDF / DOCX / TXT 解析
  js/store.js       IndexedDB 书架
  js/tts.js         系统语音 / 在线语音引擎
  vendor/           pdf.js、mammoth.js
  sw.js             Service Worker(离线缓存)
diag/               平板能力检测页
_research/
  tools/tts_server.py   神经网络语音服务(Edge TTS)
  tools/tts_cache/      合成音频缓存
```

## 部署成正式应用

- **只要系统语音**:把 `app/` 整个目录传到任意静态托管(推荐支持 HTTPS 的 GitHub Pages / Netlify / Cloudflare Pages)。首次打开后可以“添加到桌面”,之后离线也能用(朗读走平板自带语音)。
- **要在线自然音**:还需要把 `tts_server.py` 部署到一台能访问微软语音服务、且平板能访问的服务器,并把 `app/js/tts.js` 里的 `:8125` 地址改成该服务地址(HTTPS 页面必须配 HTTPS 服务)。

## 已知限制

- **扫描版 PDF**(整页是图片)没有文字层,暂时读不了,需要 OCR。
- 旧版 `.doc` 请先用 Word/WPS 另存为 `.docx`。
- 双栏排版的 PDF 可能按错误的顺序提取文字。
- 锁屏后能否继续朗读,取决于平板浏览器的后台策略:系统语音可能被暂停,在线语音(音频播放)通常可以继续。
- 在线语音会把当前朗读的句子发送到语音服务;系统语音完全离线。

## 设计说明

- 正文排版按中文长文调节:19px、1.9 行高、最大 700px 行宽,减少长行回扫。
- 播放条固定在底部,字号、目录、睡眠都在一只手能碰到的位置。
- 纸白 / 夜读两套配色,跟随系统切换。

<img src="./image/desktop.jpg" width="300" alt="手机截屏">
<img src="./image/detail.jpg" width="300" alt="手机截屏">