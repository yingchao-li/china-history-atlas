# 许可证（LICENSES）

| 部分 | 许可证 | 说明 |
|---|---|---|
| 本项目源代码（`backend/`、`frontend/src/`、`scripts/`） | MIT（见 `LICENSE`） | |
| `data/curated/*.json`（本项目整理表） | CC BY 4.0 | 每条记录另附原始出处，引用时请同时注明原始文献。 |
| `data/curated/geo/china_provinces_ne.geojson` | 公有领域 | 由 Natural Earth admin-1 派生（`scripts/preprocessing/build_modern_provinces.py`）。 |
| `data/raw/jiangshan/` 及由其派生的 `data/validated/` 图层 | **GPL-3.0** | 江山时序 Jiangshan Atlas（https://github.com/DeanChensj/jiangshan-map）。转载请注明“江山时序 Jiangshan Atlas”及其上游来源。其郡/州/府层源自 CHGIS，不在本项目中。 |
| `data/raw/hb/` 及派生图层 | **GPL-3.0** | historical-basemaps，André Ourednik（https://github.com/aourednik/historical-basemaps）。 |
| `data/raw/ne/` 及派生图层 | 公有领域 | Made with Natural Earth. |
| `data/raw/toolbay/` 及派生图层 | **未知——不得再分发** | cnhistory（keosu）从 toolbay.cc 抽取；仓库没有许可证，权利归原作者。仅限本机研究使用；已在 `.gitignore` 中排除，导出接口默认拒绝。 |
| `data/raw/chgis/`（如在本机添加） | 学术、非商业，禁止再分发 | CHGIS V6 EULA。 |

## 再分发注意

- 发布包含 `data/validated/territories/jiangshan`、`.../hb` 的数据或截图时，这些数据适用 GPL-3.0。
- 如需完全不含 Toolbay 的构建：`python scripts/build_data.py --no-research-only`，并设置 `ATLAS_ENABLE_RESEARCH_ONLY=0`。
- 现代地图模式使用 Natural Earth 中国视角数据，不是自然资源部标准地图。在中国公开出版地图须使用带审图号的标准地图。

## 前端依赖

React、MapLibre GL JS（BSD-3）、ECharts（Apache-2.0）、Radix UI（MIT）、TanStack Query（MIT）、Zustand（MIT）、
Tailwind CSS（MIT）、lucide-react（ISC）、framer-motion（MIT）。见 `frontend/package.json`。
