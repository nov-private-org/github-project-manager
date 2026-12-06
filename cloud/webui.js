/* 想法管线网页端：单文件内联 UI，零依赖，手机电脑都能用 */
export const WEB_UI = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>💡 想法管线</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"PingFang SC",sans-serif;background:#0d1117;color:#e6edf3;min-height:100vh;padding:16px}
.wrap{max-width:640px;margin:0 auto}
h1{font-size:20px;margin:8px 0 4px}
.sub{color:#8b949e;font-size:13px;margin-bottom:16px}
textarea{width:100%;min-height:90px;background:#161b22;border:1px solid #30363d;border-radius:10px;color:#e6edf3;padding:12px;font-size:15px;resize:vertical;outline:none}
textarea:focus{border-color:#58a6ff}
button{border:0;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer}
.go{width:100%;margin-top:10px;background:#238636;color:#fff;font-size:15px;padding:12px}
.go:disabled{background:#21262d;color:#8b949e;cursor:wait}
.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:16px;margin-top:14px}
.target{font-size:17px;font-weight:700;color:#58a6ff}
.conf{display:inline-block;font-size:12px;padding:2px 8px;border-radius:10px;margin-left:8px;vertical-align:2px}
.conf.hi{background:#1a7f3722;color:#3fb950;border:1px solid #3fb95044}
.conf.lo{background:#9e6a0322;color:#d29922;border:1px solid #d2992244}
.reason{color:#8b949e;font-size:13px;margin:8px 0 12px}
.ititle{font-weight:600;font-size:14px;margin-bottom:6px}
.ibody{font-size:12.5px;color:#adb8c4;white-space:pre-wrap;background:#0d1117;border-radius:8px;padding:10px;max-height:220px;overflow-y:auto;line-height:1.6}
.acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.mk{background:#238636;color:#fff;flex:1}
.alt{background:#21262d;color:#c9d1d9;border:1px solid #30363d}
.drop{background:#21262d;color:#f85149;border:1px solid #30363d}
.undo{background:#9e6a03;color:#fff;font-size:12px;padding:6px 12px}
.msg{margin-top:12px;padding:12px;border-radius:10px;font-size:14px;line-height:1.7}
.msg.ok{background:#1a7f3722;border:1px solid #3fb95044}
.msg.err{background:#f8514922;border:1px solid #f8514944}
.msg a{color:#58a6ff}
.wait{text-align:center;color:#8b949e;padding:20px;font-size:14px}
.tok{margin-bottom:14px}
.tok input{width:100%;background:#161b22;border:1px solid #30363d;border-radius:8px;color:#e6edf3;padding:10px;font-size:13px;outline:none}
.hint{font-size:12px;color:#8b949e;margin-top:6px}
</style>
</head>
<body>
<div class="wrap">
<h1>💡 想法管线</h1>
<div class="sub">说人话 → AI 归仓 → 起草 issue → 你点头才建</div>
<div class="tok" id="tokbox" style="display:none">
<input id="tok" placeholder="访问令牌（只输一次，存在本机浏览器）">
<div class="hint">令牌不对会报 unauthorized</div>
</div>
<textarea id="idea" placeholder="比如：给 pain-radar 加一个竞品截图对比功能"></textarea>
<button class="go" id="go">整理这个想法</button>
<div id="out"></div>
</div>
<script>
const $=id=>document.getElementById(id);
let TOKEN=localStorage.getItem('idea_tok')||'';
if(!TOKEN){$('tokbox').style.display='block'}
else $('tok').value=TOKEN;
let cur=null;
async function call(path,body){
const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,token:TOKEN})});
return r.json()}
$('go').onclick=async()=>{
TOKEN=$('tok').value.trim()||TOKEN;
if(!TOKEN){$('tokbox').style.display='block';return}
localStorage.setItem('idea_tok',TOKEN);
const text=$('idea').value.trim();
if(!text)return;
$('go').disabled=true;$('go').textContent='AI 整理中…（约 10 秒）';
$('out').innerHTML='<div class="wait">🔍 正在对照你的仓库索引分类…</div>';
try{
const d=await call('/idea',{text});
if(d.error){$('out').innerHTML='<div class="msg err">'+esc(d.error)+'</div>'}
else if(!d.ok){$('out').innerHTML='<div class="msg err">'+esc(d.error||'分类失败')+'</div>'}
else{cur=d;render(d)}
}catch(e){$('out').innerHTML='<div class="msg err">网络错误：'+esc(e.message)+'</div>'}
$('go').disabled=false;$('go').textContent='整理这个想法'};
function esc(s){return String(s).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}
function render(d){
const pct=Math.round((d.confidence||0)*100);
const hi=(d.confidence||0)>=0.7;
let h='<div class="card">';
h+='<div><span class="target">'+(d.target?esc(d.target):'❓ 没有合适仓库')+'</span><span class="conf '+(hi?'hi':'lo')+'">'+pct+'%</span></div>';
h+='<div class="reason">'+esc(d.reason||'')+'</div>';
if(d.issue_title)h+='<div class="ititle">📋 '+esc(d.issue_title)+'</div>';
if(d.issue_body)h+='<div class="ibody">'+esc(d.issue_body)+'</div>';
h+='<div class="acts">';
if(d.target)h+='<button class="mk" onclick="act(\\'mk_issue\\')">✅ 建 issue</button>';
for(const a of (d.alternatives||[]))h+='<button class="alt" onclick="act(\\'mk_issue\\',\\''+esc(a)+'\\')">🔀 改派 '+esc(a.split('/')[1])+'</button>';
h+='<button class="drop" onclick="act(\\'drop\\')">🗑 丢弃</button>';
h+='</div></div>';
$('out').innerHTML=h}
window.act=async(a,repo)=>{
if(!cur||!cur.id)return;
$('out').innerHTML='<div class="wait">执行中…</div>';
const d=await call('/idea/action',{a,id:cur.id,repo});
if(d.error){$('out').innerHTML='<div class="msg err">'+esc(d.error)+'</div>';return}
if(d.issueUrl){
$('out').innerHTML='<div class="msg ok">✅ 已建 issue：<a href="'+d.issueUrl+'" target="_blank">'+d.issueUrl+'</a><br><br><button class="undo" onclick="undoIt(\\''+d.undoId+'\\')">↩️ 后悔了？6 小时内撤回</button></div>';
cur=null;return}
$('out').innerHTML='<div class="msg ok">'+esc(d.msg||'已处理')+'</div>';
cur=null};
window.undoIt=async(id)=>{
$('out').innerHTML='<div class="wait">撤回中…</div>';
const d=await call('/idea/action',{a:'undo',id});
$('out').innerHTML='<div class="msg '+(d.error?'err':'ok')+'">'+esc(d.error||d.msg||'已撤回')+'</div>'};
document.getElementById('idea').addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter')$('go').click()});
</script>
</body>
</html>`;
