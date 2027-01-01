// Browser check uses an isolated edition, never the live user's review record.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage();
    p.setDefaultTimeout(5000);
    const date='2027-01-01',text='示例标题\n\n实测笔记';
    const draft={date,line:'video-transcriber',topic:'实测',edition:'daily',history:[],
      versions:{xiaohongshu:['A','B','C'].map(style=>({style,text}))},platforms:{xiaohongshu:text},
      reviews:{xiaohongshu:{index:2,text,slots:[]}}};
    const item={id:'bili',platform:'B站',status:'待审核',title:'示例标题',body:'示例正文',cover:'sample.png',guide:'检查口播'};
    const edition={source:text,hashes:[],revision:1,items:[item,{...item,id:'wechat',platform:'公众号'}]};
    const comments=[];
    await p.route('**/*',r=>{
      const {origin,pathname}=new URL(r.request().url());
      if(origin!=='http://localhost')return r.abort();
      if(pathname==='/api/drafts')return r.fulfill({json:{draft,dates:[date],lines:{'video-transcriber':[date]},today:date,line:draft.line}});
      if(pathname==='/api/drafts/editions'){
        if(r.request().method()==='POST'){
          const patch=r.request().postDataJSON();
          Object.assign(item,patch);edition.revision++;
        }
        return r.fulfill({json:{edition}});
      }
      if(pathname==='/api/drafts/comments'){
        const body=r.request().postDataJSON();
        if(body?.action==='import'){
          for(const row of body.rows)comments.push({...require('../draft-comments').normalize(row),done:false,revision:1});
          return r.fulfill({json:{added:comments.length,duplicates:0}});
        }
        if(body?.action==='save')Object.assign(comments[0],body);
        return r.fulfill({json:{rows:comments,total:comments.length}});
      }
      if(pathname.startsWith('/api/'))return r.fulfill({json:{}});
      if(pathname.startsWith('/drafts/editions/'))return r.abort();
      return r.fulfill({path:path.join(__dirname,pathname==='/drafts/income'?'../docs/draft-income.html':'../web/dist/'+(pathname.startsWith('/assets/')?pathname:'index.html'))});
    });
    await p.goto('http://localhost/drafts?line=video-transcriber&date='+date+'&platform=xiaohongshu&version=2&review=six');
    await p.getByLabel('成品正文').fill('复核后的正文');
    await p.getByText('保存修改',{exact:true}).click();
    await p.getByText('标为已审阅',{exact:true}).click();
    await p.locator('.editions aside').getByText('已审阅').waitFor();
    await p.reload();
    await p.getByLabel('成品正文').waitFor();
    assert.equal(await p.getByLabel('成品正文').inputValue(),'复核后的正文');
    await p.getByText('恢复待审',{exact:true}).click();
    await p.locator('.editions aside button').first().getByText('待审核').waitFor();
    await p.goto('http://localhost/drafts?review=comments');
    await p.getByText('导入评论',{exact:true}).click();
    await p.getByPlaceholder('原帖 HTTPS 链接').fill('https://www.bilibili.com/video/example');
    await p.getByPlaceholder(/作者｜/).fill('测试读者｜希望支持导出');
    await p.locator('.ant-modal-footer .ant-btn-primary').click();
    await p.getByText('处理评论',{exact:true}).click();
    await p.locator('.ant-modal textarea:visible').fill('测试草稿');
    await p.getByText('标为已处理',{exact:true}).click();
    await p.locator('.comment-queue').getByText('已处理').waitFor();
    assert.equal(comments[0].reply,'测试草稿');
    await p.goto('http://localhost/drafts/income');
    await p.locator('.costs input').nth(0).fill('300');
    await p.locator('.costs input').nth(3).fill('100');
    assert.equal(await p.locator('#net').textContent(),'200 元/月');
    await p.getByRole('button',{name:'优先',exact:true}).click();
    assert.equal(await p.locator('article:visible').count(),5);
    console.log('edition review, reopening, income filters and estimate passed');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
