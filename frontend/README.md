# 监控网页

直接打开 [docs/index.html](../docs/index.html) 即可查看数据。保留整个 `docs/` 目录，离线和 GitHub Pages 共用同一份页面。

## 更新数据

网页从 `assets/history.js` 接收 `window.P16_LOAD(version, db)`。每次记录的 `folder` 相对 `docs/`，下载文件分别为 `snapshot.json` 和 `log.csv`。页面返回前台时和每分钟会重新检查一次版本号。修改采集记录无需重建 React 页面。

- `db.runs` 按采集时间升序排列。新记录以 `runId` 区分同一天的多轮数据，格式为北京时间结束时刻 YYYY-MM-DD-HHMMSS。旧日期记录回退到 `date`。价格只有在 `priceRunId` 指向当前轮次时才参与本轮比较。手动与计划分开计数。保持每轮的商品顺序和规格一致，第一项作为价格基准。
- `db.repo` 接受 `owner/name` 或对应的 GitHub 仓库地址。页面使用这个值生成项目说明和主分支 ZIP 的链接。
- `db.imageLayout` 为 `p16` 且首轮匹配示例商品时，商品卡截取首屏图中对应的产品区域。换成自己的商品后请移除该配置，页面将按原比例显示首屏图。
- 对照页支持移动端与桌面端的首屏、价格、促销、交互前、交互后五种截图。缺图时保留提示。

## 修改网页样式或交互

源码使用 React、Vite 和 [MERACH Design System](https://github.com/wekobear/merach-design-system/tree/9ab6d0e9fe4f2a86d625302350a075eb1f2c852b)。在 macOS、Linux 或 WSL 准备 Git、Node.js 22.12+ 和 npm。在项目根目录执行以下命令。

```sh
sh frontend/rebuild.sh
```

构建会在临时目录取固定版本的组件库，按其锁文件安装依赖，仅替换 `docs/assets/` 中的 `dashboard.js`、`dashboard.css`、`icon.svg` 和 `merach.svg`。发布前请核对概览、历史日期、截图切换、项目下载和采集日历。自定义品牌时请同步替换站标。
