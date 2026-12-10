# 需要在本机获取的数据

构建环境无法访问以下网站。它们都不是运行本系统的前提；获取后可用于扩展或对比。

## CHGIS V6（学术、非商业使用，禁止再分发）

1. 打开 https://dataverse.harvard.edu/dataverse/chgis_v6 ，阅读并接受 EULA。
2. 下载 “V6 Time Series Prefecture Polygons”“V6 Time Series County Points”（UTF-8 版本），以及
   CHGIS V4 “1820 Rivers”（含 1820 年黄河南流河道）。
3. 解压到 `data/raw/chgis/`（该目录已在 `.gitignore` 中，**不要提交或公开**）。
4. CHGIS 数据只能本机学术使用；若接入地图，导出功能必须保持 `redistributable = false`。

## HydroSHEDS（高分辨率现代水系，可选）

从 https://www.hydrosheds.org/products 下载 HydroRIVERS / HydroLAKES 的亚洲区域，解压到 `data/raw/hydrosheds/`。
它们只能作为现代参考水系，不能替代历史河道。

## 地形（晕渲与 3D 地形，可选）

AWS Terrain Tiles（SRTM、GMTED2010、ETOPO1，公有领域）：

```bash
# 示例：下载 z0–7 的 terrarium 瓦片到 data/raw/terrain/{z}/{x}/{y}.png（约数百 MB）
python - <<'PY'
import os, urllib.request
for z in range(0, 8):
    n = 2 ** z
    for x in range(int(n * (70 + 180) / 360), int(n * (140 + 180) / 360) + 1):
        for y in range(0, n):
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
            out = f"data/raw/terrain/{z}/{x}/{y}.png"
            os.makedirs(os.path.dirname(out), exist_ok=True)
            if not os.path.exists(out):
                urllib.request.urlretrieve(url, out)
PY
```

## 自然资源部标准地图

http://bzdt.ch.mnr.gov.cn/ 提供带审图号的标准地图（栅格/PDF）。它不能作为矢量数据导入，但应作为核对现代官方展示口径的权威参照；
公开发布地图时请使用标准地图并标注审图号。
