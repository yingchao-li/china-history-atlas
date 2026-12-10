# China History Atlas · 中国历史时空地理信息系统

前770年（春秋）至2026年的中国历史时空 GIS：政权疆域与控制性质、黄河历史改道、历史湖泊与海域、长城与运河、都城、
历史事件、户籍人口、多数据源对比与导出。后端 Python / FastAPI，前端 React + TypeScript + MapLibre，可完全离线运行。

**真实性优先**：系统只显示已经数字化的数据，每个图层都带来源、时间精度、空间精度、置信度和重建方法；
没有数据的地方显示 N/A / 无数据，绝不插值或补画。先读 [DATA_LIMITATIONS.md](DATA_LIMITATIONS.md)。

**立场说明**：本项目坚决维护一个中国原则：世界上只有一个中国，台湾是中国领土不可分割的一部分，
中华人民共和国政府是代表全中国的唯一合法政府。

**现代地图警示**：1949 年以后的地图基于 Natural Earth 数据制作，仅供研究示意，属于**非标准地图、无审图号**，
不得作为权威国界、地图出版或地图审核依据。涉及中国国界、台湾、香港、澳门和南海诸岛的公开使用，
请以中华人民共和国现行法律法规及自然资源部标准地图为准。

<p align="center">
  <img src="docs/screenshots/atlas-tang-669.webp" alt="669年唐朝疆域、都护府、黄河与时间轴" width="100%">
</p>
<p align="center"><sub>669 年：唐朝疆域、都护府、历史河道、政权详情与跨时代时间轴</sub></p>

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
| 地图 | 年份时间轴（逐年、输入年份、朝代跳转、播放/倒放/逐帧、事件跳转）、10 种地图模式、图层管理（可见性、透明度、颜色、线宽、叠放次序、标签密度）、政权详情（存续、统治者、都城、面积、直接管辖、人口、密度、来源、置信度）、当前数据断面说明、南海诸岛附图、**列强在华势力范围（1842—，斜线虚框，不是领土）与租借地、割让地、通商口岸**（点击看依据条约和出处） |
| 黄河 | 13 个流路分期与几何匹配状态、24 个带出处的决口/改道/治理/尾闾事件、故道与现代参考河道、双图对比与线状几何指标（长度、Hausdorff、平均偏移、缓冲重叠、入海口位移）、逐事件播放、入海口迁移图 |
| 对比 | 任意两个数据源/年份/政权：双屏、卷帘、叠加；交集、并集、对称差、仅A/仅B；IoU、测地面积差、Hausdorff、平均边界距离 |
| 人口 | 全国户籍与普查人口序列（不连线、不插值）；四个有分区记录的年份（1393、1578 明代黄册，2010、2020 普查）按一级政区计算密度，同一色阶、同一等积投影的小图；同一组政区的人口变化（1393→1578、2010→2020）；人口重心迁移；逐条出处、可信度和数据标注 |
| 统计 | 历代主体王朝疆域面积（直接管辖与外围控制）、同年各政权面积、户籍与普查人口、人口密度（有记录时） |
| 数据 | 数据源、许可证、可信度、已知问题、验证结果 |
| 界面 | Apple Maps 式浅色界面（不提供深色主题）：半透明悬浮图例与提示、分段控件、iOS 式开关与滑块、可收起的左右侧栏、柔和的底图配色与白色描边标注、中英文切换。设计说明见 [docs/DESIGN.md](docs/DESIGN.md) |

地图模式：历史政区、直接行政管辖、最大政治影响、历史自然地理、黄河改道、历史人口、历史行政区划、现代疆域示意图、不确定性、多源对比。

历史人口模式：记录年份前后 10 年内按一级政区画户口（人口）密度，点击政区看户数、口数、面积与出处；没有记录的政区画灰色斜线（N/A）；
其他年份回到按政权着色（全国记录口数 ÷ 直接管辖面积），再没有记录就是 N/A。所有数字都是史籍或公报里的“有记载”数，不插值、不估算。

地图标注：主体王朝和面积最大的 5 个其他政权在任何缩放级别都显示名称（标签未关闭时），其余按面积和缩放逐级出现；
historical-basemaps、Toolbay 这类不标注“主体王朝”的数据源同样适用，“（未命名区域）”之类的占位色块不占这些名额。

## 界面预览

以下截图由 `npm run screenshots:readme` 自动生成（见“测试”一节），与当前代码一致。

### 历史地图

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-qin-221-bce.webp" alt="前221年秦朝与历史自然地理">
      <br><sub><b>前 221 年 · 秦</b><br>历史自然地理模式（山脉、沙漠、历史湖泊与海域），右侧为秦的存续、都城、面积与疆域变化曲线。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-song-1111.webp" alt="1111年宋、辽、西夏、大理并立">
      <br><sub><b>1111 年 · 多政权并立</b><br>宋、辽、西夏、大理与周边政权；政权列表按面积排序，详情含户籍人口与人口密度。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-tang-669-direct.webp" alt="669年唐朝直接行政管辖模式">
      <br><sub><b>直接行政管辖模式</b><br>只为直接管辖区填色；都护府等军事管辖区保留斜线和边界，可与首图的“历史政区”模式对照。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-southern-song-1127-fullmap.webp" alt="1127年南宋、金与州府城邑">
      <br><sub><b>收起侧栏 · 1127 年</b><br>工具栏按钮收起左右侧栏后地图占满窗口：选中的南宋带蓝色描边，州府城邑、都城临安与黄河。</sub>
    </td>
  </tr>
</table>

### 地图模式、图层与数据源

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-uncertainty-1127.webp" alt="1127年不确定性模式">
      <br><sub><b>不确定性模式</b><br>按数据置信度（高 / 中 / 低 / 未知）着色；左侧是所用断面、适用区间与匹配方式。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-population-1393.webp" alt="1393年历史人口模式：明代分区户口密度">
      <br><sub><b>历史人口模式 · 1393 年</b><br>洪武二十六年黄册按两京十三布政司算密度（口/km²）；贵州、辽东无记录显示 N/A；点击浙江看户口数、面积和出处。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-admin-layers-1410.webp" alt="1410年行政区划与图层管理">
      <br><sub><b>历史行政区划与图层管理</b><br>一级政区边界；每个图层可开关、调透明度、线宽、颜色、标签密度与叠放次序。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-hb-labels-1280.webp" alt="1280年historical-basemaps数据源与政权标注">
      <br><sub><b>切换数据源 · historical-basemaps</b><br>该源不标注“主体王朝”，低缩放下仍显示面积最大的几个政权名称，占位色块不显示。</sub>
    </td>
  </tr>
</table>

### 事件、列强在华与现代示意

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-events-1855.webp" alt="1855年黄河铜瓦厢决口事件">
      <br><sub><b>事件 · 1855 年</b><br>事件列表附出处，地图上标出事件位置；铜瓦厢决口后黄河改道北流。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-foreign-spheres-1900.webp" alt="1900年列强在华势力范围">
      <br><sub><b>列强在华 · 1900 年</b><br>势力范围用斜线虚框表示（外交默契，不是领土，不计入面积），另有租借地、割让地与图例说明。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-treaty-popup-1914.webp" alt="1914年胶州湾租借地弹窗">
      <br><sub><b>租借地详情 · 胶州湾</b><br>点击查看管治变化（1898—1914 德国，1915—1922 日本）、面积、依据条约与出处。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-modern-2026.webp" alt="2026年现代疆域示意图与南海诸岛附图">
      <br><sub><b>现代疆域示意图 · 2026 年</b><br>中国疆域主张与南海诸岛附图；研究示意，非标准地图、无审图号。</sub>
    </td>
  </tr>
</table>

### 交互

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-timeline-scrub.webp" alt="拖动时间轴时的年份预览">
      <br><sub><b>拖动时间轴</b><br>浮动标签实时显示年份与所在时期，地图跟随预览；松手后停在所选年份，不会跳回朝代起点。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-search.webp" alt="搜索长安">
      <br><sub><b>搜索</b><br>按政权、城市、事件搜索，选中结果后跳到对应年份并定位。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/atlas-english-1700.webp" alt="英文界面1700年">
      <br><sub><b>中英文切换</b><br>界面、政权名与年份格式切换为英文（1700 CE · Qing）。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/export-dialog.webp" alt="地图导出对话框">
      <br><sub><b>导出</b><br>PNG、SVG、PDF、GeoJSON、TopoJSON、CSV、GIF、MP4；可选分辨率、图层与多年份批量导出。</sub>
    </td>
  </tr>
</table>

### 历史人口与人口密度

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/population-density.webp" alt="四个年份的分区户口密度小图">
      <br><sub><b>分区密度小图</b><br>1393、1578、2010、2020 同一色阶、同一等积投影；圆点为人口重心；下方为同一组政区的变化与重心迁移。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/population-change.webp" alt="1393年到1578年登记口数变化">
      <br><sub><b>同一组政区的变化</b><br>1393→1578 年各布政司登记口数变化（浙江 −50.9%），以及逐条出处表；明中后期黄册数字只反映登记的变化。</sub>
    </td>
  </tr>
</table>

### 黄河改道专题

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/yellow-river-1855.webp" alt="1855年黄河铜瓦厢改道后北流期">
      <br><sub><b>1855 年 · 铜瓦厢改道</b><br>13 个流路分期、事件位置、推导入海口与河道长度图表。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/yellow-river-1937-1939.webp" alt="1937年与1939年黄河河道双图对比">
      <br><sub><b>1937 / 1939 · 花园口决堤前后</b><br>同步双图、几何可用性说明、期间事件与历史故道。</sub>
    </td>
  </tr>
</table>

### 多数据源疆域对比

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/compare-yuan-side-by-side.webp" alt="1280年元朝疆域双屏数据源对比">
      <br><sub><b>双屏</b><br>同一年份、两个数据源的重建结果并排显示，地图视角同步。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/compare-yuan-swipe.webp" alt="1280年元朝疆域卷帘对比">
      <br><sub><b>卷帘</b><br>拖动滑块在两个数据源之间来回比较。</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/compare-yuan-overlay.webp" alt="1280年元朝疆域叠加对比" width="50%">
      <br><sub><b>叠加</b><br>交集、并集、对称差、仅A/仅B，以及 IoU、Hausdorff 距离与测地面积差。</sub>
    </td>
  </tr>
</table>

### 统计与数据来源

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/statistics-overview.webp" alt="历代疆域面积与人口统计">
      <br><sub><b>统计</b><br>历代主体王朝疆域面积、同年各政权面积、户籍与普查人口；点击图表跳转年份。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/data-sources.webp" alt="数据来源、许可证和已知限制">
      <br><sub><b>数据来源</b><br>来源、许可证、访问状态、可信度和已知问题集中展示。</sub>
    </td>
  </tr>
</table>

### 时间规则
年份为历史纪年整数：`-221` = 前221年，没有公元0年（前1年之后是1年），共 2796 个年度节点。
数据按有效区间 `[valid_from, valid_to)` 存储，不为每年复制几何。每次查询都返回所用断面：数据源、断面编号、适用区间、
断面年份、与所选年份的差距，以及匹配方式（分期断面 / 恰有断面 / 沿用较早断面 / 缺年沿用 / 无数据）。

### 控制类别
直接行政管辖、军事管辖、间接行政管理、羁縻统治、宗王/封建领地、附属国、朝贡关系、争议疆域、控制性质不明。
类别只来自数据源的明确标注（角色字段或标签中的制度名称），推导依据写在每个要素的 `control_basis` 中；无法判断时为“控制性质不明”。
朝贡关系不计入领土面积。

### 现代疆域示意图（1949年后）
本模式坚决维护一个中国原则；默认以中国疆域主张作研究示意，台湾地区、藏南地区与中国大陆同色，
港澳完整显示，并呈现南海断续线与南海诸岛附图。底层分别保存中国疆域主张、实际管辖、争议区和海上主张，
研究模式可分层查看；海上主张不计入陆地面积。

该模式几何来自 Natural Earth 中国视角数据，仅供研究示意，属于**非标准地图、无审图号**，不得作为公开出版或权威国界依据。

## 数据

| 数据源 | 用途 | 许可证 |
|---|---|---|
| 江山时序 Jiangshan Atlas | 前403—1948 主政治源、历史水系示意、长城运河、事件、城邑 | GPL-3.0 |
| historical-basemaps | 对比源（前1000—2012，51 个断面） | GPL-3.0 |
| Toolbay / cnhistory | 仅限研究的第三源，覆盖春秋 | 未知，不可再分发 |
| Natural Earth | 现代参考、现代地图模式、现代省界（人口密度） | 公有领域 |
| 本项目整理表 | 黄河事件与分期、人口（全国 31 条、分区 4 个年份）、年表、列强在华势力范围 | CC BY 4.0 |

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
docs/            架构说明、界面设计说明、验证报告、README 截图
```

## 测试

```bash
make test-backend      # 171 项 pytest
make test-frontend     # tsc 类型检查 + 74 项 vitest
make e2e               # 17 项 Playwright（需要 API 在 :8000 运行；可设 PW_CHROME=/path/to/chrome）
```

更新 README 截图（先 `npx vite build` 并在 `:8000` 启动 API；用 `cwebp` 转 WebP，没有时退回 Python Pillow）：

```bash
cd frontend
npm run screenshots:readme                     # 重新生成全部 26 张
# 只重拍部分截图、使用其他地址或浏览器：
# ATLAS_SCREENSHOT_ONLY=atlas-search,compare-yuan-swipe npm run screenshots:readme
# ATLAS_SCREENSHOT_BASE=http://127.0.0.1:8765 PW_CHROME=/path/to/chrome npm run screenshots:readme
```

## 导出

界面右上角“导出”，或 `POST /api/export`，或命令行：

```bash
python scripts/export/export_map.py 1111 --format png --resolution 4k
python scripts/export/export_map.py -770 --to 2026 --step 25 --format mp4   # 春秋至今的演变动画
```

导出图带年份、标题、图例、数据来源、展示口径和不确定性说明。无再分发许可的数据源默认不导出（“自动”模式会跳过它）。
