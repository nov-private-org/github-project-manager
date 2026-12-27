import {test} from 'node:test';
import assert from 'node:assert/strict';
import board from '../docs/board.json' with {type:'json'};
import labels from '../src/labels.json' with {type:'json'};
import {splitIntent} from '../../components/blueIntent.ts';
const items=board.map((p,i)=>({slug:p.slug,slot:i+1,title:String(i+1).padStart(2,'0')+' '+labels[i][0]+' · 描述'}));
const slugs=t=>splitIntent(t,items).drafts.map(d=>d.slug);
test('all paired names, slot numbers and bounded aliases resolve',()=>{
 for(const i of items){
   assert.deepEqual(slugs(i.title.split(' · ')[0].slice(3)+'增加说明'),[i.slug]);
   assert.deepEqual(slugs(i.slot+'号增加说明'),[i.slug]);
 }
 assert.deepEqual(slugs('让岗位雷达按猎头去重，简历工坊支持 PDF，再让声声探校对时间戳'),['jobs','resume','transcript']);
 assert.deepEqual(slugs('给01、02都加导出'),['jobs','resume']);
 assert.deepEqual(slugs('给简历和岗位雷达都加打印'),['resume','jobs']);
 assert.deepEqual(slugs('请帮我把直播间按场次汇总然后给贺卡新增照片'),['live','greeting']);
 assert.deepEqual(slugs('在简历工坊添加作品集按钮，文档整理增加 “计划，预算监控” 提示'),['resume','minutes']);
});
test('split, deduplicate and keep constraints, never silently broadcast unknown commands',()=>{
 const {drafts,skipped}=splitIntent('让简历导出，保持原字体；猎头按岗位去重，简历再增加备份。两者都测试。其他不动',items);
 assert.deepEqual(drafts.map(d=>d.slug),['resume','jobs']);
 assert.ok(drafts.every(d=>d.text.includes('都测试')));
 assert.ok(!drafts[1].text.includes('备份'));assert.equal(skipped.length,0);
 assert.deepEqual(slugs('优化一下，所有人都做'),[]);
 assert.deepEqual(slugs('不要动岗位雷达；简历导出10条，不要改颜色'),['resume']);
 assert.deepEqual(slugs('把前 10 行改成 20 行'),[]);
 assert.equal(splitIntent('仅改字体',items,'jobs').drafts[0].slug,'jobs');
});

test('multi-target instructions split without forwarding other names, ranking is not a session number',()=>{
  assert.deepEqual(splitIntent('让岗位雷达和简历工坊分别做去重和导出',items).drafts,[
    {slug:'jobs',text:'做去重'},{slug:'resume',text:'导出'},
  ]);
  assert.deepEqual(splitIntent('给 01 和 02 都加打印按钮',items).drafts.map(t=>t.text),['加打印按钮','加打印按钮']);
  assert.deepEqual(slugs('岗位雷达按猎头排序 简历工坊加 PDF 导出'),['jobs','resume']);
  assert.deepEqual(slugs('给文档整理添加“重新提交，然后给简历工坊”按钮'),['minutes']);
  for(const text of ['请暂停岗位雷达','给第1名加导出','给前 2 名加分类','所有会话全部改简历','让简历工坊先不做','岗位雷达和简历工坊分别做三件事','给 10 个月时间','3.2万元','岗位雷达']){
    assert.deepEqual(slugs(text),[],text);
  }
});
