# GPM 全球市场

工作台打开「买什么」，直接显示 2024 年该地区进口金额最高的品类及占比。「卖什么」显示出口。拖动或点选地球，也可搜索地区。打开「看其他品类和全球排名」，点击品类条或下拉框比较同类商品，再点一次恢复全部。关闭明细回到地球。创业雷达的「全球覆盖」入口默认看任务。

## 地球渲染与许可

地球使用 [Solar System Scope 的 Earth 2K 纹理](https://www.solarsystemscope.com/textures/)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），含日间地表、夜间灯光、云层、海面高光遮罩。遮罩从 TIFF 转为 PNG，其他三张保留原 JPEG。浏览器按球面法线计算经纬度、光照、海面反光和大气颜色。昼夜和云层用于示意，不表示当前天气和时区。静止时采用高分辨率，拖动时降低采样。贴图读取失败时保留可点击的矢量地球。

## 数据范围

- 2026-12-28 提取 [UN Comtrade](https://comtradeplus.un.org/) 2024 年度货物记录，伙伴为全球，进口 M 和出口 X 分开，按 SITC Rev.4 一位码统计。金额取 primaryValue 美元，份额分母为同一报告方和流向已返回品类之和。缺失品类不补零。排名只涵盖已收录报告方，不能说明利润、增长、双边流向、服务消费或购买意愿。
- [中国进口原始数据](https://comtradeapi.un.org/public/v1/preview/C/A/S4?period=2024&reporterCode=156&cmdCode=AG1&flowCode=M&partnerCode=0)示例。切换市场时，页脚链接同步切换至该报告方与流向。2024 是静态快照，不随刷新更新。
- 地图来自 [Natural Earth 1:110m](https://www.naturalearthdata.com/about/terms-of-use/) [国界数据](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson)，保留两位小数，细小经济体补标签点。地理边界经过简化，贸易统计按报告方口径。
- [D3 Geo 3.1.1](https://github.com/d3/d3-geo) 使用正射投影、球面裁剪和经纬网。用 esbuild 0.25.12 打包仅导出 geoOrthographic、geoPath、geoGraticule10 的 ESM 入口，保留许可证。无运行时第三方脚本、地图服务或 API 密钥。

## 看板地区

- 按当前登录权限分页读取任务和灵感主题。默认匹配任务名称、产品、项目、指令、交付和验收文本。勾选后再合入证据标题、事实和结果摘要。灵感匹配主题标题、摘要和关键词。列表点开可回原文。
- 浏览器本地按地名和部分城市别名匹配。每条在同一地区只计一次，多个地区可重复涉及。区域、国内外、出海等单列。未识别的记录放在未标地区。名称提及可能只是例子或材料来源，需看原文；未标地区也可能有未命中别称。不会将任务文本发给第三方或自动改写任务。

2026-12-28 最终回读覆盖 131 个有进出口记录的报告方。查询范围为底图匹配并选取的 171 个报告方代码，按每批最多 10 个、两种流向、10 个大类提取。40 个代码未取得数值，亦有未纳入查询的小型经济体。没有返回的记录和未纳入的地区均显示为未收录。
