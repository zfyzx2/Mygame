# 车模批处理工具

把 Sketchfab 等来源的原始 glb 统一成游戏要求的规格。产物直接放进 `vendor/models/<车id>.glb` 即可被 `REAL_MODEL_IDS` 接管。

## 规格

统一由脚本强制：米制、车长 4.60、车头 +Z、车轮落 y=0、XZ 居中、贴图 WebP 1024/q80、面数压到 8 万级。

## 依赖

脚本不在仓库的 `node_modules` 里装着，用之前在**本目录**装一次：

```
npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions \
      gltfpack sharp meshoptimizer
```

## 用法

单台：

```
node batch.mjs <输出目录> "<输入.glb>=<车id>"
```

例：

```
node batch.mjs D:/out "D:/3D/senna.glb=senna"
```

一次多台时逐条调用，输出目录里会按 `<车id>.glb` 落盘。

## 检查材质

```
node inspect.mjs <车id...>
```

读的是 `D:/Mytrae cn project/doubao/models/` 下的产物，输出每个材质的颜色、metalness、roughness、是否有贴图、面数。用来判断"看起来发灰"到底是没有贴图还是金属度错了。

## 已固化的修正规则

- **材质参数**（`MAT_RULES`）：车身/车漆 → metal 0.75 / rough 0.25；镀铬铝 → 1.0 / 0.12；碳纤 → 0.35 / 0.45；玻璃 → 0 / 0.05；轮胎塑料内饰 → 0 / 0.85；灯 → 0.2 / 0.1。源模型普遍是 metal=0、rough≈0.96 的默认材质，不修正会渲染成橡皮泥。
- **rb17 特判**：单材质且 metal=1/rough=1，会渲得发黑，强制 0.6 / 0.35。
- **solus 特判**：body 是纯黑 `[0,0,0]`，深色赛道上糊成一团，改成橙色车漆。

## 已知限制

- `simplify` 在 `join()` 之前执行。把 join 提前反而更差（supra 几乎不减、rb17 面数反涨），这是 Meshopt 对每个 primitive 有最小面数下限导致的，不要重复尝试。
- UV 坏掉的模型（如 rb17）无法靠材质参数修，只能换源。
- 无贴图的模型（如 senna / solus / valkyrieamr / huayrar）只能靠材质分层出效果，观感取决于源模型的分件是否清楚。