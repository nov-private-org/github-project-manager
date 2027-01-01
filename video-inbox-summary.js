'use strict';
const {execFile}=require('node:child_process');
const {createHash}=require('node:crypto');
const path=require('node:path');
const script=process.platform==='darwin'
  ? path.resolve(__dirname,'../video-transcriber/companion/vt_inbox.py')
  : path.join(require('node:os').homedir(),'vt-cloud','vt_inbox.py');

function summarize({text}) {
  return new Promise((resolve,reject)=>{
    const child=execFile('python3',[script],{timeout:30000,maxBuffer:65536},(error,result)=>{
      if(error)return reject(Error('VT 无可核对的原句或提要服务不可用'));
      try {
        const {summary,quotes}=JSON.parse(result);
        if(!quotes || summary.split('\n').length!==6 || summary.length>2400)throw Error('VT 提要校验失败');
        resolve({summary,summaryInfo:{origin:'vt-extract',models:[],sections:6,quotes,
          sourceHash:createHash('sha256').update(text).digest('hex'),completedAt:Date.now()}});
      } catch(e) {reject(e);}
    });
    child.stdin.on('error',reject);
    child.stdin.end(text);
  });
}
module.exports={summarize};
