# 极速画布 · Speed Canvas

一款基于 Three.js 的 3D 俯视角赛车网页游戏：正交相机俯视跟随，按 `V` 可一键切换 2D 俯视图。
包含 38 台可收集车辆、10 条主题赛道、AI 随机生成赛道、手绘赛道编辑器、本地双人分屏与生涯闯关。

- 在线试玩（桌面键鼠）：https://zfyzx2.github.io/Mygame/
- 在线试玩（电脑 / 手机通用）：https://zfyzx2.github.io/Mygame/

> 手机、平板会按 `(hover: none) and (pointer: coarse)` 自动进入触屏模式，无需加参数；
> 桌面想预览虚拟按键时，可在网址后加 `?touch` 强制开启。

## 一、依赖环境

| 项目 | 版本 / 说明 |
|---|---|
| 浏览器 | Chrome / Edge 最新版（需支持 WebGL） |
| Node.js | 18 及以上（仅构建与自动化测试需要，实测 Node 22） |
| Three.js | r169，已内置 `02-源代码/vendor/three.module.js`，不依赖 CDN |
| 第三方运行时依赖 | 无（不使用打包器、不需要联网） |

## 二、目录结构

```
01-可运行程序/
    赛车-改进版.html        构建产物，双击即玩
02-源代码/
    index.html              页面与样式入口
    src/                    游戏逻辑（12 个业务模块）
    vendor/three.module.js  Three.js r169
    tools/                  构建与回归工具
    tests/                  16 个专项测试套件
    start-game.bat          一键启动开发版
03-作品介绍/
    作品介绍.docx / .md     开发文档
README.md                   本文件
README.txt                  提交包说明与常见问题
```

## 三、运行与启动

### 1. 直接游玩（推荐，零安装）

双击 `01-可运行程序/赛车-改进版.html`，无需服务器、无需联网。
首次点击画面以启用音效（浏览器自动播放策略）。

### 2. 开发模式（改代码）

```bash
cd 02-源代码
python -m http.server 8123
```

或双击 `start-game.bat`。浏览器打开 `http://127.0.0.1:8123`，修改 `src/` 后刷新即可。
ES Module 不能通过 `file://` 加载，开发版必须起本地静态服务器；单文件产物没有此限制。

### 3. 重新构建单文件

```bash
cd 02-源代码
node tools/build-single.mjs
```

产物输出到 `dist/赛车-单机版.html`，同目录另存 `race-debug.html` 供测试。
若需覆盖可运行程序，执行：`node tools/build-single.mjs "../01-可运行程序/赛车-改进版.html"`。

### 4. 自动化测试

```bash
cd 02-源代码
node tools/smoke.mjs  "../01-可运行程序/赛车-改进版.html"
node tools/e2e-race.mjs "../01-可运行程序/赛车-改进版.html"
node tests/run-all.mjs  "../01-可运行程序/赛车-改进版.html"
```

测试通过本机 Edge 无头模式 + CDP 驱动，不依赖 Puppeteer 等第三方框架。

## 四、操作指南

| 按键 | 功能 |
|---|---|
| `W` / `S` | 加速 / 刹车 |
| `A` / `D` | 转向 |
| `H` | 手刹漂移 |
| `J` | 独立刹车 |
| `K` | 回到赛道 |
| `U` | 氮气（长按持续、点按短喷） |
| `V` | 切换 3D 跟车 / 2D 俯视 |
| `Esc` / `P` | 暂停 |
| `Enter` | 重开本局 |

双人分屏：P1 用 `WASD` + `H J K U`；P2 用方向键 + `1 2 3` 与小键盘 `0`。
手机触屏：虚拟按键支持多指同时按（油门 + 转向 + 手刹 + 氮气互不干扰），另有屏幕暂停键与全屏键。

## 五、部署

仓库配置了 GitHub Actions：推送到 `main` 后自动执行 `tools/build-single.mjs` 并发布到 GitHub Pages。
无需手动打包上传，也不依赖后端服务器（游戏为纯前端静态资源）。

## 六、开源库与素材声明

- **Three.js r169**（MIT License，https://threejs.org/）：3D 渲染引擎，以本地 ES Module 形式引入。
- 车模、赛道、场景、贴图均为运行时程序化生成，未使用任何外部美术素材或商业资源。
- 除上述开源库外，项目代码为本队独立原创。

## 七、提交包内容

按比赛要求打包为单个 ZIP，包含：源代码、可运行程序、开发文档、演示视频与 README。
更详细的功能说明与常见问题见 `README.txt` 与 `03-作品介绍/作品介绍.md`。
