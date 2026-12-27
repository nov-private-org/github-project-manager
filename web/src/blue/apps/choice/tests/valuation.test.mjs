import test from 'node:test'
import assert from 'node:assert/strict'
import {valuationSummary} from '../valuation.ts'

// 取自估值工具订阅工具示例，将每月固定费用改为 50,000 元后复制。
const source={from:'valuation',title:'创业项目模拟',text:`创业项目模拟（人民币，税前）
首年经营利润：-313,813.84 元
首年月均经营利润：-26,151.15 元
首年月均收入：34,069.78 元
首年月均总成本：60,220.93 元
一次性启动支出：60,000 元
满产月利润：11,600 元
断崖后满产月利润：-20,432 元
断崖资金缺口：783,452.7 元
36 个月净现值：-177,969.96 元。未计税与终值，需核实创始人工时及可分配收入。`}
test('保留实际估值摘要的负利润、资金缺口与小数',()=>{
  assert.deepEqual(valuationSummary(source),{annual:-313813.84,monthly:-26151.15,revenue:34069.78,cost:60220.93,startup:60000,limit:11600,after:-20432,gap:783452.7,npv:-177969.96})
})
test('拒绝不匹配来源、错列、重复字段、异常金额及矛盾的年度月度数据',()=>{
  for(const patch of [{from:'other'},{title:'其他'},{text:source.text+'\n'}])assert.equal(valuationSummary({...source,...patch}),null)
  for(const [old,next] of [['首年月均总成本','首年月均收入'],['60,000','-60,000'],['60,000','60000'],['60,000','60,000.123'],['60,000','NaN'],['60,000','1,000,000,001'],['-313,813.84','-300,000'],['34,069.78','24,069.78'],['断崖资金缺口','<script>']]){
    assert.equal(valuationSummary({...source,text:source.text.replace(old,next)}),null)
  }
})
