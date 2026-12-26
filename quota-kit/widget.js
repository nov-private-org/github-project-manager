// Browser-only view. No requests, credentials, storage or framework dependency.
(function (host) {
  function battery({remaining:left,limit,estimate=false,label='剩余额度'}) {
    const known=Number.isFinite(left)&&Number.isFinite(limit)&&limit>0&&left>=0&&left<=limit;
    const ratio=known?left/limit:0;
    const pct=ratio>0&&ratio<.01?'<1':ratio<1&&ratio>.99?'>99':Math.round(ratio*100);
    const text=known?(estimate?'约 ':'')+pct+'%':'未知';
    const icon=document.createElement('span');
    icon.style.cssText='display:inline-flex;align-items:center;vertical-align:middle;gap:5px;white-space:nowrap;font-weight:600;font-variant-numeric:tabular-nums';
    icon.setAttribute('role','img');
    icon.setAttribute('aria-label',label+' '+text);
    const color=ratio<=.2?'#df4545':ratio<=.5?'#dc941a':'#1aa675';
    icon.innerHTML='<svg width="32" height="16" viewBox="0 0 36 18" aria-hidden="true">'+
      '<rect x="1" y="1" width="30" height="16" rx="4.5" stroke="currentColor" stroke-opacity=".6" stroke-width="1.5" fill="none"/>'+
      '<path d="M33 6Q37 9 33 12Z" fill="currentColor" opacity=".6"/>'+
      (known?'<rect x="3" y="3" width="'+26*ratio+'" height="12" rx="2.5" fill="'+color+'"/>':
        '<text x="16" y="13" text-anchor="middle" fill="currentColor" font-size="12">?</text>')+'</svg>';
    icon.append(text);
    return icon;
  }
  function panel(root,items) {
    const grid=document.createElement('div');
    grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:12px';
    for(const item of items){
      const card=document.createElement('section');
      card.style.cssText='border:1px solid rgba(125,135,154,.28);border-radius:12px;padding:16px;display:grid;gap:8px;align-content:start;overflow-wrap:anywhere';
      const title=document.createElement('strong');
      title.textContent=item.name;
      const detail=document.createElement('div');
      detail.style.cssText='font-size:13px;line-height:1.65;opacity:.82;white-space:pre-line';
      detail.textContent=item.detail||'';
      card.append(title,battery(item),detail);
      grid.append(card);
    }
    root.replaceChildren(grid);
  }
  host.QuotaKit=Object.freeze({battery,panel});
})(window);
