// Browser-only view. No requests, credentials, storage or framework dependency.
(function (host) {
  const batteryColor=ratio=>ratio<.3?'#ff3b30':ratio<.8?'#ffcc00':'#34c759';
  function battery({remaining:left,limit,estimate=false,label='剩余额度'}) {
    const known=Number.isFinite(left)&&Number.isFinite(limit)&&limit>0&&left>=0&&left<=limit;
    const ratio=known?left/limit:0;
    const pct=ratio>0&&ratio<.01?'<1':ratio<1&&ratio>.99?'>99':Math.round(ratio*100);
    const text=known?(estimate?'约 ':'')+pct+'%':'未知';
    const icon=document.createElement('span');
    icon.style.cssText='display:inline-flex;align-items:center;vertical-align:middle;gap:5px;white-space:nowrap;font-weight:600;font-variant-numeric:tabular-nums';
    icon.setAttribute('role','img');
    icon.setAttribute('aria-label',label+' '+text);
    const color=batteryColor(ratio);
    icon.innerHTML='<svg width="32" height="16" viewBox="0 0 36 18" aria-hidden="true">'+
      '<rect x="1" y="1" width="30" height="16" rx="4.5" stroke="'+(known&&ratio===0?color:'currentColor')+'" stroke-opacity=".6" stroke-width="1.5" fill="none"/>'+
      '<path d="M33 6Q37 9 33 12Z" fill="currentColor" opacity=".6"/>'+
      (known?'<rect x="3" y="3" width="'+26*ratio+'" height="12" rx="2.5" fill="'+color+'"/>':
        '<text x="16" y="13" text-anchor="middle" fill="currentColor" font-size="12">?</text>')+'</svg>';
    icon.append(text);
    return icon;
  }
  function panel(root,items) {
    const view=document.createElement('div');
    view.className='qk-panel';
    const style=document.createElement('style');
    style.textContent=`
      .qk-panel{container-type:inline-size;display:grid;gap:20px;min-width:0}
      .qk-panel .qk-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:9px;color:var(--qk-ink)}
      .qk-panel .qk-head strong{border-left:4px solid var(--qk-mark);padding-left:8px;font-size:15px}
      .qk-panel .qk-head small{font-size:12px;color:#536175}
      .qk-panel .qk-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
      .qk-panel .qk-card{display:grid;align-content:start;gap:8px;overflow-wrap:anywhere;
        padding:14px;border-radius:10px;background:var(--qk-bg);border:1px solid var(--qk-edge);color:#202b3d}
      .qk-panel .qk-card strong{color:var(--qk-ink);font-size:14px}
      .qk-panel .qk-detail{font-size:13px;line-height:1.6;color:#445168;white-space:pre-line}
      .qk-panel .qk-global .qk-card{display:flex;align-items:center;gap:10px 20px;flex-wrap:wrap;padding:11px 14px}
      .qk-panel .qk-global .qk-detail{margin-left:auto}
      .qk-panel .qk-other{grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))}
      @container (max-width:899px){.qk-panel .qk-row{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @container (max-width:459px){.qk-panel .qk-row{grid-template-columns:1fr}.qk-panel .qk-global .qk-detail{margin-left:0}}
    `;
    view.append(style);
    const groups=[
      ['gpm','','','#f6f7f9','#dfe3eb','#344155'],
      ['workbuddy','WorkBuddy AI','账号积分与各模型用量','#eff6ff','#c7dcfc','#194c98','#3370ff'],
      ['doubao','豆包 AI / CLI','账号与 CLI 分开统计','#f6f2ff','#dfd3fc','#6035a2','#8652d3'],
      ['other','','','#fff','#dfe3eb','#344155']
    ];
    for(const [key,label,hint,bg,edge,ink,mark] of groups){
      const rows=items.filter(i=>(['workbuddy','doubao','gpm'].includes(i.group)?i.group:'other')===key);
      if(!rows.length)continue;
      const section=document.createElement('section');
      section.dataset.quotaGroup=key;
      section.style.cssText='--qk-bg:'+bg+';--qk-edge:'+edge+';--qk-ink:'+ink+';--qk-mark:'+(mark||ink);
      if(label){
        section.setAttribute('aria-label',label);
        const header=document.createElement('div');
        header.className='qk-head';
        const title=document.createElement('strong');
        title.textContent=label;
        const note=document.createElement('small');
        note.textContent=hint;
        header.append(title,note);
        section.append(header);
      }
      const grid=document.createElement('div');
      grid.className=key==='gpm'?'qk-global':'qk-row'+(key==='other'?' qk-other':'');
      for(const item of rows){
        const card=document.createElement('article');
        card.className='qk-card';
        card.setAttribute('aria-label',item.name);
        const title=document.createElement('strong');
        title.textContent=item.title||item.name;
        const detail=document.createElement('div');
        detail.className='qk-detail';
        const lines=(item.detail||'').split('\n');
        if(key==='workbuddy' && lines.length>4){
          detail.textContent=lines.slice(0,3).join('\n');
          const history=document.createElement('details');
          const toggle=document.createElement('summary');
          toggle.style.cssText='cursor:pointer;color:var(--qk-ink);padding-top:4px;font-weight:600';
          toggle.textContent='负载与限流记录';
          history.append(toggle,lines.slice(3).join('\n'));
          detail.append(history);
        }else detail.textContent=item.detail||'';
        const value=item.metric?document.createElement('span'):battery(item);
        if(item.metric)value.textContent=item.metric;
        card.append(title,value,detail);
        grid.append(card);
      }
      section.append(grid);
      view.append(section);
    }
    root.replaceChildren(view);
  }
  host.QuotaKit=Object.freeze({battery,panel,batteryColor});
})(window);
