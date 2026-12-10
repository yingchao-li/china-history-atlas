# China History Atlas · 中国历史时空地理信息系统

前770年（春秋）至2026年的中国历史时空 GIS：政权疆域与控制性质、黄河历史改道、历史湖泊与海域、长城与运河、都城、
历史事件、户籍人口、多数据源对比与导出。后端 Python / FastAPI，前端 React + TypeScript + MapLibre，可完全离线运行。

**真实性优先**：系统只显示已经数字化的数据，每个图层都带来源、时间精度、空间精度、置信度和重建方法；
没有数据的地方显示 N/A / 无数据，绝不插值或补画。先读 [DATA_LIMITATIONS.md](DATA_LIMITATIONS.md)。

## 快速开始（macOS Apple Silicon / Linux）

需要 Python ≥ 3.10（推荐 3.11+）与 Node.js ≥ 20。

```bash
# 1. 后端依赖
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

# 2. 数据（仓库已附带 data/raw 与 data/validated；如需重新下载/重建）
python scripts/build_data.py                 # raw → processed → validated，约 1–2 分钟
# python scripts/build_data.py --download    # 重新从 GitHub 下载源数据

# 3. 启动 API（http://localhost:8000/docs 为 OpenAPI 文档）
cd backend && uvicorn atlas.api.main:app --port 8000

# 4. 另开终端启动前端（http://localhost:5173）
cd frontend && npm install && npm run dev
```

单进程运行：`cd frontend && npx vite build` 之后，FastAPI 会在 http://localhost:8000 直接提供前端页面。
Docker：`docker compose up --build`。

## 功能

| 页面 | 内容 |
|---|---|
| 地图 | 年份时间轴（逐年、输入年份、朝代跳转、播放/倒放/逐帧、事件跳转）、10 种地图模式、图层管理（可见性、透明度、颜色、线宽、叠放次序、标签密度）、政权详情（存续、统治者、都城、面积、直接管辖、人口、密度、来源、置信度）、当前数据断面说明、南海诸岛附图 |
| 黄河 | 13 个流路分期与几何匹配状态、24 个带出处的决口/改道/治理/尾闾事件、故道与现代参考河道、双图对比与线状几何指标（长度、Hausdorff、平均偏移、缓冲重叠、入海口位移）、逐事件播放、入海口迁移图 |
| 对比 | 任意两个数据源/年份/政权：双屏、卷帘、叠加；交集、并集、对称差、仅A/仅B；IoU、测地面积差、Hausdorff、平均边界距离 |
| 统计 | 历代主体王朝疆域面积（直接管辖与外围控制）、同年各政权面积、户籍与普查人口、人口密度（有记录时） |
| 数据 | 数据源、许可证、可信度、已知问题、验证结果 |

地图模式：历史政区、直接行政管辖、最大政治影响、历史自然地理、黄河改道、历史人口、历史行政区划、现代官方地图、不确定性、多源对比。

### 时间规则
年份为历史纪年整数：`-221` = 前221年，没有公元0年（前1年之后是1年），共 2796 个年度节点。
数据按有效区间 `[valid_from, valid_to)` 存储，不为每年复制几何。每次查询都返回所用断面：数据源、断面编号、适用区间、
断面年份、与所选年份的差距，以及匹配方式（分期断面 / 恰有断面 / 沿用较早断面 / 缺年沿用 / 无数据）。

### 控制类别
直接行政管辖、军事管辖、间接行政管理、羁縻统治、宗王/封建领地、附属国、朝贡关系、争议疆域、控制性质不明。
类别只来自数据源的明确标注（角色字段或标签中的制度名称），推导依据写在每个要素的 `control_basis` 中；无法判断时为“控制性质不明”。
朝贡关系不计入领土面积。

### 现代地图（1949年后）
默认中国大陆官方地图展示口径（台湾地区、藏南地区与大陆同色，港澳完整显示，南海断续线与南海诸岛附图）。
底层分别保存官方主张、实际管辖、争议区和海上主张，研究模式可分层查看；海上主张不计入陆地面积。
几何来自 Natural Earth 中国视角数据，**不是**审图号标准地图。

## 数据

| 数据源 | 用途 | 许可证 |
|---|---|---|
| 江山时序 Jiangshan Atlas | 前403—1948 主政治源、历史水系示意、长城运河、事件、城邑 | GPL-3.0 |
| historical-basemaps | 对比源（前1000—2012，51 个断面） | GPL-3.0 |
| Toolbay / cnhistory | 仅限研究的第三源，覆盖春秋 | 未知，不可再分发 |
| Natural Earth | 现代参考、现代地图模式 | 公有领域 |
| 本项目整理表 | 黄河事件与分期、人口、年表 | CC BY 4.0 |

详见 [DATA_SOURCES.md](DATA_SOURCES.md)、[LICENSES.md](LICENSES.md)、[docs/VALIDATION_REPORT.md](docs/VALIDATION_REPORT.md)。
CHGIS、HydroSHEDS、地形数据可按 [scripts/download/manual_sources.md](scripts/download/manual_sources.md) 在本机补充。

## 目录

```text
backend/atlas/
  temporal/     历史纪年（无公元0年）、区间
  models/       控制类别、置信度等词表
  gis/          测地面积、长度、拓扑修复、多边形对比指标
  pipeline/     各数据源适配器（raw→processed）、验证（processed→validated + SQLite 目录）
  services/     断面解析、地图组装、政权统计、现代地图、搜索
  hydrology/    黄河历史河道服务（分期匹配、冲突提示、线状对比）
  export/       PNG/SVG/PDF/GeoJSON/TopoJSON/CSV/GIF/MP4 导出
  api/          FastAPI 应用
backend/tests/  pytest（单元、适配器、验证、API、9 个验收场景）
frontend/src/   React + TS：maps/ timeline/ components/ pages/ charts/ stores/ hooks/ services/ types/
frontend/tests/e2e/  Playwright
data/raw/        原始数据（只读，附 MANIFEST.json）
data/processed/  标准化中间层（可重建）
data/validated/  验证后的发布层（按断面分文件 + catalog.sqlite + validation_report.json）
data/curated/    人工整理表（带出处）
scripts/         下载、预处理、验证、导出命令
docs/            架构说明、验证报告
```

## 测试

```bash
make test-backend      # 90 项 pytest，覆盖率约 91%
make test-frontend     # tsc 类型检查 + 17 项 vitest
make e2e               # 8 项 Playwright（需要 API 在 :8000 运行；可设 PW_CHROME=/path/to/chrome）
```

## 导出

界面右上角“导出”，或 `POST /api/export`，或命令行：

```bash
python scripts/export/export_map.py 1111 --format png --resolution 4k
python scripts/export/export_map.py -770 --to 2026 --step 25 --format mp4   # 春秋至今的演变动画
```

导出图带年份、标题、图例、数据来源、展示口径和不确定性说明。无再分发许可的数据源默认不导出（“自动”模式会跳过它）。
