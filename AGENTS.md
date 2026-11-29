# AGENTS.md — 协作与修改约定

本文件给所有在此仓库工作的 AI 助手和协作者看。请在改动前先读完。

## 项目形态

网页赛车游戏。源码在 `赛车网页游戏-改进版/02-源代码/`，构建后是一个可离线运行的单文件 HTML。
在线版：https://zfyzx2.github.io/Mygame/

## 目录

- `赛车网页游戏-改进版/02-源代码/src/`        唯一源码真相源（改代码只改这里）
- `赛车网页游戏-改进版/02-源代码/index.html`   页面与样式入口
- `赛车网页游戏-改进版/02-源代码/tools/`       构建、截图、回归工具
- `赛车网页游戏-改进版/02-源代码/tests/`       专项测试套件
- `赛车网页游戏-改进版/02-源代码/vendor/`      Three.js 离线依赖
- `赛车网页游戏-改进版/01-可运行程序/`         构建产物（禁止手改）
- `赛车网页游戏-改进版/02-源代码/dist/`        构建产物（禁止手改）

## 修改规则

1. 只改 `src/`、`index.html`、`tools/`、`tests/`。**不要手改** `01-可运行程序/*.html` 和 `dist/*`，它们由构建脚本生成，手改会与源码分叉。
2. `tools/build-single.mjs` 的模块加载顺序固定为 `car.js` 在前、`cars.js` 在后。**禁止 `car.js` 反向引用 `cars.js`**，否则打包后运行时报 undefined。
3. 物理与车辆参数改动会同时作用于所有 `Car` 实例（玩家、AI、双人分屏 P2、模拟回放），并影响 `tests/` 的阈值与 AI 配速。改完需要重新校准相关测试。
4. 注释使用中文，与现有代码一致。

## 构建

在 `赛车网页游戏-改进版/02-源代码` 目录下执行：

```
node tools/build-single.mjs
```

产物：`dist/赛车-单机版.html`（与 `01-可运行程序/赛车-改进版.html` 内容同源）。
环境要求：Node.js 18 及以上。

## 测试（推荐在提交前跑）

在 `02-源代码` 目录下：

```
node tools/smoke.mjs "../01-可运行程序/赛车-改进版.html"
node tools/e2e-race.mjs "../01-可运行程序/赛车-改进版.html"
node tests/run-all.mjs "../01-可运行程序/赛车-改进版.html"
```

边界类套件需要页面带 `?debug=1`，脚本会自动补参数。测试通过本机 Edge 无头模式 + CDP 驱动，不依赖第三方框架。

## 提交与同步

使用 feature 分支，通过 Pull Request 合并，不要直接推 main。

```
git pull --rebase
git add -A
git commit -m "feat: 简述改动"
git push
```

远端使用 SSH 地址（HTTPS 在国内网络可能被重置）：

```
git@github.com:zfyzx2/Mygame.git
```

## 部署

推送到 `main` 会触发 `.github/workflows/deploy-pages.yml`：云端自动执行 `build-single.mjs` 并发布到

https://zfyzx2.github.io/Mygame/

因此在线版只需提交源码，**无需手动打包或同步产物**。只有在需要分发离线单文件时，才在本地运行构建脚本。
