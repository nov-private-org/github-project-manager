# GPM 全球市场

工作台默认打开进口。创业雷达的「全球覆盖」入口默认看任务。拖动地球，点国家、搜索或选排名行，查看该地的进出口构成。点品类条或下拉框比较同类商品的全球排名，再点一次恢复全部。颜色只用于比较当前视图的量级，具体判断以金额和百分比为准。

## 数据范围

- 2026-12-28 提取 [UN Comtrade](https://comtradeplus.un.org/) 2024 年度货物记录，伙伴为全球，进口 M 和出口 X 分开，按 SITC Rev.4 一位码统计。金额取 primaryValue 美元，份额分母为同一报告方和流向已返回品类之和。缺失品类不补零。排名只涵盖已收录报告方，不能说明利润、增长、双边流向、服务消费或购买意愿。
- [中国进口原始数据](https://comtradeapi.un.org/public/v1/preview/C/A/S4?period=2024&reporterCode=156&cmdCode=AG1&flowCode=M&partnerCode=0)示例。切换市场时，页脚链接同步切换至该报告方与流向。2024 是静态快照，不随刷新更新。
- 地图来自 [Natural Earth 1:110m](https://www.naturalearthdata.com/about/terms-of-use/) [国界数据](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson)，保留两位小数，细小经济体补标签点。地理边界经过简化，贸易统计按报告方口径。
- [D3 Geo 3.1.1](https://github.com/d3/d3-geo) 使用正射投影、球面裁剪和经纬网。用 esbuild 0.25.12 打包仅导出 geoOrthographic、geoPath、geoGraticule10 的 ESM 入口，保留许可证。无运行时第三方脚本、地图服务或 API 密钥。

## 看板地区

- 按当前登录权限分页读取任务和灵感主题。默认匹配任务名称、产品、项目、指令、交付和验收文本。勾选后再合入证据标题、事实和结果摘要。灵感匹配主题标题、摘要和关键词。列表点开可回原文。
- 浏览器本地按地名和部分城市别名匹配。每条在同一地区只计一次，多个地区可重复涉及。区域、国内外、出海等单列。未识别的记录放在未标地区。名称提及可能只是例子或材料来源，需看原文；未标地区也可能有未命中别称。不会将任务文本发给第三方或自动改写任务。
