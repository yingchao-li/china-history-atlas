# 数据源调查报告（DATA_SOURCES）

调查与实测日期：2026-12-10。构建环境的网络只放行 GitHub、npm 与 PyPI，因此“访问”一栏是**实测结果**，不是推测。
机器可读版本：`data/curated/sources.json`（API：`GET /api/sources`）。每个已下载数据源在 `data/raw/<id>/MANIFEST.json`
中记录了仓库地址、commit、下载时间、许可证和每个文件的 SHA-256。

## 1. 总览

| ID | 数据集 | 访问 | 许可证 | 可再分发 | 本项目用途 |
|---|---|---|---|---|---|
| `jiangshan` | 江山时序 Jiangshan Atlas（DeanChensj/jiangshan-map） | ✅ 已下载，commit `f355e3f31888`（2026-12-09） | GPL-3.0；其郡/州/府层源自 CHGIS，**不导入** | 是（GPL） | 主政治源（前403—1948，224 个分期断面）、一级政区、长城/运河/道路、示意历史河道、古湖、古海域、带出处的大事、城邑与都城 |
| `hb` | historical-basemaps（aourednik） | ✅ 已下载，commit `2bc211ee968e`（2026-12-01） | GPL-3.0 | 是（GPL） | 对比源；51 个世界断面（前1000—2012） |
| `toolbay` | cnhistory / 山河时序（keosu，抽取自 toolbay.cc） | ✅ 已下载，commit `083c5ecedc18` | **未声明** | **否** | 仅限研究的第三源：643 个年度区间（前772—2017），覆盖春秋 |
| `ne` | Natural Earth 1:10m / 1:50m（5.2.0-pre） | ✅ 已下载（GitHub 镜像），commit `ca96624a56bd` | 公有领域 | 是 | 现代参考水系、湖泊、海岸线、陆地底图、山脉沙漠、实际管辖国界、争议区 |
| `ne_chn` | Natural Earth 中国视角（`*_countries_chn`、`maritime_indicator_chn`） | ✅ 同上 | 公有领域 | 是 | 现代官方地图展示口径（台湾、藏南、港澳、南海断续线） |
| `curated` | 本项目整理表 | ✅ | CC BY 4.0（每条带出处） | 是 | 黄河事件与流路分期、户籍/普查人口（全国与分区）、时期与政权存续年表、列强在华势力范围 |
| `chgis` | CHGIS V6（哈佛/复旦） | ❌ `dataverse.harvard.edu` 被网络拦截 | 学术非商业，**禁止再分发** | 否 | 已写本机获取说明（`scripts/download/manual_sources.md`） |
| `tan_atlas` | 谭其骧主编《中国历史地图集》 | — 无开放矢量版本 | 版权所有 | 否 | 仅作参考（江山时序以其为核对依据） |
| `hydrosheds` | HydroSHEDS / HydroRIVERS / HydroLAKES | ❌ `data.hydrosheds.org` 被拦截 | 署名免费 | 是 | 可选（高分辨率现代水系） |
| `srtm_copernicus_gebco` | SRTM / Copernicus DEM / GEBCO | ❌ 被拦截 | 开放 | 是 | 可选（地形晕渲、3D 地形） |
| `mnr_standard_map` | 自然资源部标准地图服务 | 未测（不在放行名单）；只提供栅格图 | 带审图号的原图可免费使用；无矢量 | 否 | 现代官方口径的权威参照（无法作为矢量数据） |

以下来源在调查中被检查但**未能直接使用**：Wikimedia Commons（被拦截；且历史地图多为栅格，配准不可靠）、中国科学院
地理资源所与黄河水利委员会的数据（无可直接下载的历史河道矢量；仅有文献与研究论文）、各类“历史黄河河道”学术图件
（只有论文插图，没有发布矢量数据）。

## 2. 逐项说明

### 江山时序 Jiangshan Atlas（主政治源）
- 地址：https://github.com/DeanChensj/jiangshan-map ；作者 DeanChensj 及贡献者。
- 格式：JavaScript 数据包（JSON 字面量 + VLQ 增量编码坐标，0.01° 精度）。本项目**只把它当数据解析**
  （`backend/atlas/pipeline/jiangshan.py`），不执行其任何代码。
- 时间覆盖：前403—1948；每个朝代分为若干分期（phase），每期一个断面，共 224 个。区间为左闭右开。
  316 年（西晋亡—东晋立之间）没有断面，系统最多沿用前一断面 5 年并明确提示。
- 角色字段：`main`（本朝主体）、`protectorate`（都护府等）、`rival`、`neighbor`。本项目据此及标签中的制度名称
  （“羁縻”“册封”“都司”“卫”“布政司”“驻藏大臣”等）推导控制类别；推导依据写入每个要素的 `control_basis`。
- 可信程度：低—中。上游声明“近似边界，非测绘成果”，单个要素的来源未记录；作者以谭图为核对参照。
- 已知问题：只有 4 种角色；历史黄河为每个长时段一条示意线（前11、11—1048、1048—1194、1194—1855、1855—），
  将南流起点定在 1194 年；没有 1938—1947 年南泛河道。
- **未导入**：郡/州/府层（上游说明源自 CHGIS V6 与 Hartwell 数据，仅限学术、禁止再分发）。测试
  `test_jiangshan_prefecture_layer_not_imported` 保证它不会进入本项目数据。

### historical-basemaps（对比源）
- 地址：https://github.com/aourednik/historical-basemaps ；作者 André Ourednik。GeoJSON，EPSG:4326。
- 字段：`NAME`、`SUBJECTO`（行使权力的宗主/殖民国）、`PARTOF`、`BORDERPRECISION`（1 近似、2 较精确、3 国际法确定）。
- 时间：单年断面。本项目把每个断面沿用到下一断面，并返回“断面年份/相差年数”。
- 中文名按**断面年份**翻译，上游错误在读取时更正（`backend/atlas/models/hb_labels.py`，不改动已建数据，不需要重建）：
  - 同名异代：`Jin` 在 266—316 为西晋、317—420 为东晋、1115—1234 才是金（此前 300/400 年断面被误译为“金”，
    出现“金在十六国期间”）；`Han`、`Song`、`Qin`、`Tibet`、`Mongol Empire`、`Manchu Empire`、`Taiwan`、`China`
    等同样按年代取名。
  - 上游标错（保留原英文名，界面横幅与政权详情写明“已更正上游标注：A → B”）：`world_500` “Jin Empire”→南齐；
    `world_700` “Sui Empire”→唐（隋亡于 618 年）；`world_900` “Tibetan Empire”→吐蕃诸部；`world_1000` “Xixia”
    →党项（定难军）；`world_1200` “Liao”→金、“Mongol Empire”→蒙古诸部；`world_1400` “Great Khanate”→“明 / 北元
    （原数据未分）”、“Mongol Empire”→北元、西藏不再列为蒙古属地；`world_1700` “Dutch Formosa”→台湾（清）；
    `world_1914` “Manchu Empire”→中华民国；`world_700` 的 Paekche/Koguryo→新罗/高句丽故地；
    `world_1650` 的大肚王国不再列为清属地。
  - 台湾、西藏、新疆、东北、香港在原数据中单列：按时期标注所属政权（清/日本/中华民国/中国），不改变图形。
- 单年断面被沿用到下一断面时，在所选年份已不存在（或尚未建立）的政权**保留图形但标为“旧断面”**：灰色斜线、
  标签改为“隋（618年已终）”，政权列表和详情写明原因；标注与断面年份本身不符的（如 700 年断面里的 Sasanian
  Empire）标“原数据误标”。1949 年后沿用的“中华民国”断面改称“中国”。江山时序、Toolbay 里**不会与同名国家混淆**
  的朝代名（隋、辽、金、元、明、清、新、两汉、两晋等）若超出自身年代同样标出；秦、魏、宋、晋等同名诸侯国不判。
- 春秋战国只有一个 “Zhou states” 面，不区分诸侯国。

### Toolbay / cnhistory（仅限研究）
- 地址：https://github.com/keosu/cnhistory ；原图来自 https://www.toolbay.cc/history-map/ 。
- 格式：把 PNG 色块逐像素追踪得到的 GeoJSON（约 0.1° 像素，配准为推定）；上游 `polity_id` 为空。
- 本项目用上游自带的标签锚点做空间连接为色块命名（`polity_assignment = label_join`），约 7.4% 的色块无法命名，
  显示为“未识别色块”。统治者任期（4472 条）同样来自此源，界面标注“仅限研究用途”。
- 许可证未知：`redistributable = false`。导出接口默认拒绝该源；“自动”数据源在导出时会跳过它。

### Natural Earth（现代参考与现代地图模式）
- 地址：https://github.com/nvkelso/natural-earth-vector（naturalearthdata.com 本身被拦截，使用官方 GitHub 仓库）。
- 公有领域，1:10m。只作为现代参考，绝不作为历史重建。
- 中国视角数据：中国多边形包含台湾、藏南、阿克赛钦；香港、澳门为主权属中国的单独要素；
  `maritime_indicator_chn` 有 9 段“Chinese 9 dash line”。注意：2013 年以来官方标准地图为 10 段（含台湾以东一段），
  Natural Earth 的段数与位置是其自身的示意，**不是**自然资源部标准地图。

### 本项目整理表（`data/curated/`）
- `yellow_river_events.json`：24 个黄河决口/改道/治理/尾闾事件，每条至少一个出处（《汉书》《宋史·河渠志》《金史·河渠志》
  《元史》《明史·河渠志》《清史稿》、袁仲翔等《中国历代治河》、黄河口研究论文等）。坐标是今县城/城镇代理点。
- `yellow_river_periods.json`：13 个流路分期，以及每期可用几何的匹配状态（相符/不符/现代近似/无数据）。
- `population.json`：31 条全国户籍登记或人口普查数，每条带 `source_id`、`source_url`、`citation`、`license`、`valid_from/valid_to`、
  `temporal_precision`、`spatial_precision`、`confidence_level`、`reconstruction_method`、`data_label`（全部为 Recorded）；古代数字是登记户口，不是人口估计。
- `population_regional.json`（Phase II-D，2026-12-10 核对）：四个年份的**分区**户口/人口，挂接一级政区多边形算密度：
  - 1393 洪武二十六年、1578 万历六年：逐项转录《大明会典》卷十九（中华典藏全文），南、北直隶由原书分列的直隶府州相加（分项随记录保存）；
    1393 年分项合计与原书总计（户 10,652,870、口 60,545,812）完全一致，并与《明史·地理志》《续文献通考》抽查一致；
    1578 年户数一致，口数分项合计比原书总计少 1,000（两次独立转录相同，已在数据中注明）。多边形为江山时序 `s_ming_a0`（1388—1407）与 `s_ming_b`（1513—1616）。
    1393 年贵州尚未设布政司、辽东为都司卫所，标为“无记录”（N/A），不分摊。
  - 2010、2020：国家统计局第六次人口普查主要数据公报第1、2号，第七次人口普查公报第一、三号（31 省区市常住人口逐项与公报合计一致；港澳台为公报所引数字）。
  - 现代省界：`data/curated/geo/china_provinces_ne.geojson`，由 `scripts/preprocessing/build_modern_provinces.py` 从 Natural Earth admin-1（公有领域）派生，
    按本项目现代地图口径并入台湾、港澳、西沙南沙与藏南，简化到 0.01°。
- `periods.json`：时期与政权存续年表（含并存政权）。
- `foreign_influence.json`（2026-12-10 核对）：1842 年起列强在华的**势力范围**（10 项）、**租借地/割让地**（9 处，点状）和**通商口岸**（42 处，点状），
  另有 28 份条约或照会和 46 条出处。每个要素都带 `source_id`、`source_url`、`citation`、`license`、`valid_from/valid_to`、`temporal_precision`、
  `spatial_precision`、`confidence_level`、`reconstruction_method`、`data_label`、`notes`。
  - 事实依据是公开的条约文本和所引二手文献，**只转述，不抄录原文**；条约文本优先（GHDI、FRUS、英国外交部条约集、Hansard、USC 条约库等），
    维基百科只在有第二个来源相互印证时才采用，并在弹窗中标为“仅作旁证”。已知维基“通商口岸列表”有错误（例如把沙市记为 1876、把宁波记为 1896），均已避开。
  - 势力范围多边形不是条约划定的边界（条约大多没有精确边界），而是用江山时序晚清省界断面（`s_qing_g`，1898—1912）按条约所指省份拼合的**省级近似**，
    标为 Approximate；英国的长江流域范围从未被明确划定，置信度为低，不含浙江和河南。
  - 势力范围、租借地和口岸一律 `is_territory:false`、`counts_in_polity_area:false`、`control_type:null`，不进入任何政权面积和统计（有测试保证）。
  - 年份规则：按“年”处理，`valid_from` 是显示的第一年，`valid_to` 不含；某事物年中结束仍显示到当年；更替当年归新的持有方。

## 3. 实测命令

```bash
# 构建环境中实测（2026-12-10）
curl -s -o /dev/null -w "%{http_code}" https://github.com            # 200/400 → 可达
curl -s -o /dev/null -w "%{http_code}" https://dataverse.harvard.edu  # 000，代理返回 403（不在放行名单）
python scripts/download/fetch_sources.py --include-research-only      # 4 个 GitHub 源全部成功
```

在你自己的电脑上（通常可访问全部网站）可按 `scripts/download/manual_sources.md` 补充 CHGIS、HydroSHEDS 与地形数据。
