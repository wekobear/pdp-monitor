# 美国站商品详情页监控

[打开监控网页](https://wekobear.github.io/pdp-monitor/) · [下载完整 ZIP](https://github.com/wekobear/pdp-monitor/archive/refs/heads/main.zip) · [交给 AI 的指令](AI_START.md) · [操作手册与证据标准](manual/SOP.md)

用同一规格、同一视口、同一展示状态的截图，核对标价、公开优惠、商品功能和交互变化。示例以 MERACH P16 Elite 为自家对照，跟踪 FED SH1 Pro、Mikolo ANUBIS 2.0 Ultimate 和 Major Fitness Heritage B17。标价按美国站未登录访客看到的美元金额记录，未验证结账价。

## 配重版单机

| 商品 | 标配配重块 | 固定变体 ID |
|---|---|---|
| [MERACH P16 Elite](https://merachfit.com/products/all-in-one-angled-smith-machine-p16?variant=50711497048239) | 每侧 145 lb | `50711497048239` |
| [FED Fitness SH1 Pro](https://www.fedfitness.com/products/all-in-one-smith-machine-with-adjustable-bar-path?variant=53982942167329) | 每侧 88 lb | `53982942167329` |

两款均按含双侧配重块的单机比较。2026 年 12 月 15 日的首轮记录已按这两个规格重新采集。原挂片版[保留在首轮归档](https://github.com/wekobear/pdp-monitor/tree/4b7ab6578b44734ea99b778ee87b8466c7586720/docs/data/2026-12-15)，不计入配重版历史涨跌。Major 沿用同日记录。Mikolo 的购买区另行补拍，其他模块沿用当日截图。

**Mikolo 购买区** 以 [ANUBIS 2.0 Ultimate 黑色单机](https://gym-mikolo.com/products/anubis%E2%84%A2-2-0-ultimate-smith-machine-functional-trainer-with-dual-weight-stacks?variant=50557764829482) 比价。2026-12-15 补核了 Package 中的单机、升级配重及切回单机三种状态，纠正了原先误记的推荐配件编号。看板在「截图对照」展示切换前后图，复核步骤见 [操作手册](manual/SOP.md#mikolo-只核对购买区的套餐切换)。[原版记录](https://github.com/wekobear/pdp-monitor/tree/5696a12/docs/data/2026-12-15) 留存备查。

## 先看结果

网页顶部按所选轮次展示「本轮结论」。展开**价格竞争力**看各款单机标价和适用条件，展开**购买体验**看选版、套餐与价格同步的对照图，展开**渠道价格**核对官网、Amazon、Walmart 的同款记录。Amazon 与 Walmart 仅由用户本人手动截图，AI 不访问平台。无新图不填报价，没有前次可比记录不判断涨跌。用户原图不上传。查看 [手动截图和 AI 读图指令](manual/visitor-check.md)。

完整解压后双击 `docs/index.html`。页面可以离线回看历史、查看价格、切换手机和桌面截图、导出 CSV。保留整个 `docs` 目录。首轮建立基线，之后的变动才有前后证据。某项缺失时，页面标注缺项与价格所属日期。

把压缩包和这句话放进支持文件的 AI 对话中即可开始。

> 请先读 AI_START.md 和 manual/SOP.md，在副本里复现现有监控网页，核对最新一轮的 4 款商品、16 项状态、证据图和价格日期。告诉我实际验证了哪些内容。先不要访问商品页或发布。若只能分析附件，请据实列出缺项和可交给本机执行的步骤。

有 Python 3.9+ 时，在解压后的根目录执行以下命令。重建示例只用标准库，不访问商品页。

```sh
python3 -B tools/monitor.py check
python3 -B tools/monitor.py build
python3 -B tools/monitor.py due
```

## 临时加采

在配置好工具的 AI 会话里直接说 **「今天跑一轮监控」** 或 **「再跑一轮 P16 监控」**。主 Agent 立即按 [手动入口](AI_START.md#临时执行一轮) 完成四款官网采集、逐图核验、差异分析、渠道读图、结论、归档和已授权的发布。无需等到 09:00。即使当天已有计划记录，也新增独立轮次。重复检查进度或恢复失败的发布时沿用原轮次。

看板的轮次选择器会列出同一天的多次记录，分别查看截图、结论和 CSV。手动采集不改变后续的日程，官网无变化也要留档。Amazon 和 Walmart 只用用户新提供的手动截图，不访问渠道网站。

## 一轮如何执行

```mermaid
flowchart TD
    D{北京时间 09:00 是否命中} -->|未命中或已完成| S[结束]
    D -->|同日计划合并| R[主 Agent 创建私有轮次目录]
    U[用户明确要求现在跑一轮] -->|立即独立记录| R
    R --> M[主 Agent · MERACH]
    R --> F[子 Agent · FED]
    R --> K[子 Agent · Mikolo]
    R --> B[子 Agent · Major]
    M & F & K & B --> Q[主 Agent 合并清单并检查双端截图]
    Q --> V{与上次成功记录可比吗}
    V -->|可比| C[记录实际变化和前后图]
    V -->|缺项| H[标注原因并保留旧基线]
    C & H --> X[主 Agent 只读用户手动渠道截图并写本轮结论]
    X --> A[本地留存运营判断并逐图复核公开范围]
    A --> P[一次提交到 main 并核验 Pages]
```

每月 1 日、15 日固定采集。需要加采时，按活动**上线前 15 个自然日、上线当天**执行，多个计划原因同日只采一次，手动要求单独执行。公开样例仅含常规日期。内部日历请放在仓库外，由本机调度器判断。公开档期可写进 [config/schedule.json](config/schedule.json) 的 `campaigns` 数组，例如 `[{"name":"演示活动","launch":"2028-03-01"}]`。修改后运行 `build`，这会把日历一起写入网页。

GitHub Pages 只展示静态结果。定时任务需在有 Ego Lite、文件权限和 GitHub 推送权限的机器上运行，每天北京时间 09:00 先检查日期。任务提示词、工具要求、各 Agent 的命令、失败恢复见 [AI_START.md](AI_START.md)。下载 ZIP 不会获得原作者的定时任务或登录状态。

## 复刻到自己的项目

- **沿用四款示例和历史**。Fork 后克隆自己的仓库，把 `config/schedule.json` 的 `repo` 改为自己的 `OWNER/NAME`。运行 `build` 和 `check`，单独提交配置和索引修改。在仓库设置的 Pages 里选择 `main` 分支下的 `/docs`。
- **从新基线开始**。在原项目根目录运行下面的命令。把示例仓库名换成自己的。新目录不含原图、历史、定时任务或 Git 远端。确认 [商品清单](config/products.json) 的顺序、商品地址、规格编号和控件，第一款为自家对照。用 [执行指令](AI_START.md) 导入首轮后才能打开新网页。首次建仓时另行检查 README 链接、品牌标识与公开范围。

```sh
python3 -B tools/new_project.py ../my-monitor --repo OWNER/my-monitor
```

当前模板限定美国站、USD、4 款商品、每款 1 个固定变体与 1 个展示控件。每款用 390×844 和 1440×900 两个视口，各看默认与交互后。换商品时使用新的 ID，示例中的 MERACH 和 FED 已锁定配重版变体。自动点击仅对已经核对过的示例控件生效，其他控件需要在同一空间检查并补拍。修改展示界面见 [前端构建说明](frontend/README.md)，数据更新无需重新编译界面。

## 文件与公开范围

| 路径 | 用途 |
|---|---|
| [manual/SOP.md](manual/SOP.md) · [流程图](manual/workflow.png) · [编辑源文件](manual/workflow.json) | 采集、对比和交接标准 |
| [tools](tools) | 采集、合并、复核导入、重建、增量发布及上线校验 |
| [docs/data](docs/data) | 逐轮快照和双端 CSV，保留日期与时间 |
| [docs/evidence](docs/evidence) | 经复核的局部 WebP，按 SHA-256 去重 |
| [docs/assets](docs/assets) | 看板、品牌素材与可离线读取的历史索引 |

仅发布可公开的商品事实、局部证据与基于这些证据的体验和价格分析。完整原图、评论者照片、个人资料、内部日历与原始日志留在本地。图片和品牌标识的权利归各自权利人。页面使用 [MERACH Design System](https://github.com/wekobear/merach-design-system)。
