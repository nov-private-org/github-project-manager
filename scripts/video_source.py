"""Read-only bridge to the installed Video Transcriber modules. stdout is JSONL."""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import re
import sys
import time
import tempfile
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
VT = Path.home() / "vt-cloud"
CLOUD = (VT / "vt_bili.py").is_file()
if not CLOUD:
    VT = ROOT.parent / "video-transcriber" / "companion"
sys.path.insert(0, str(VT))
import vt_bili as vt

BV = re.compile(r"BV[a-zA-Z0-9]{10}")
BASE = "https://www.bilibili.com/video/"


def emit(kind, **fields):
    print(json.dumps(dict(kind=kind, **fields), ensure_ascii=False), file=sys.__stdout__, flush=True)


def item(d):
    bvid = d.get("bvid", "")
    if not BV.fullmatch(bvid):
        return None
    stats = d.get("stat") or {}
    owner = d.get("owner") or d.get("author") or {}
    return dict(id=bvid, url=BASE+bvid, title=d.get("title") or bvid, duration=d.get("duration"),
                likes=stats.get("like"), views=stats.get("view"), mid=str(owner.get("mid") or ""),
                date=d.get("pubdate"))


def view(bvid):
    if not BV.fullmatch(bvid):
        raise ValueError()
    r = vt._get_json(vt.API+'/x/web-interface/view?bvid='+bvid)
    if r['code'] or r['data']['bvid'] != bvid:
        raise ValueError()
    return r['data']


def browser(p):
    chrome = "/snap/bin/chromium" if CLOUD else "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    return p.chromium.launch(executable_path=chrome if Path(chrome).exists() else None, headless=True)


def public_cards(profile, bili):
    from playwright.sync_api import sync_playwright
    seen = set()
    with sync_playwright() as p:
        app = browser(p)
        page = app.new_page()
        page.goto(profile, wait_until="domcontentloaded", timeout=20000)
        for _ in range(300):
            before = len(seen)
            for _ in range(12):
                page.wait_for_timeout(700)
                cards = page.locator('a[href*="/video/"]:visible').evaluate_all(
                    """els => els.map(a=>[a.href,(a.closest('li')||a).innerText.slice(0,220)])""")
                works = {}
                for href,text in cards:
                    m = re.match(r'https://www\.bilibili\.com/video/(BV\w{10})' if bili
                                 else r'https://www\.douyin\.com/video/(\d+)',href)
                    if m and m[1] not in seen:
                        works[m[1]]=text or works.get(m[1],"")
                if works:
                    break
            body = page.locator('body').inner_text()
            match = re.search(r"共\s*\d+\s*页\s*/\s*(\d+)\s*个",body) if bili else None
            total = int(match[1]) if match else None
            seen.update(works)
            yield works,total
            if len(seen)==before or total and len(seen)>=total:
                break
            if bili:
                btn=page.get_by_text("下一页",exact=True).first
                if not btn.is_visible() or not btn.is_enabled():
                    break
                btn.click(timeout=4000)
            else:
                page.locator('a[href*="/video/"]').last.scroll_into_view_if_needed(timeout=4000)
                page.mouse.wheel(0,1500)
            page.wait_for_timeout(1300)
        app.close()


def explore_bili(url,single=False):
    info=vt.resolve(url)
    data=view(info['bvid'])
    mid=str(int(data['owner']['mid']))
    main=item(data)
    parts=[]
    if len(data.get('pages',[]))>1:
        for part in data['pages']:
            n=str(int(part['page']))
            parts.append(dict(id=main['id']+'-p'+n,url=main['url']+'?p='+n,
                              title=part['part'],duration=part.get('duration')))
        main=parts[min(max(1,vt.extract_pn(url)),len(parts))-1]
    collection=data.get('ugc_season') or {}
    season=[]
    for section in collection.get('sections',[]):
        for ep in section.get('episodes',[]):
            entry=item({**(ep.get('arc') or {}),'bvid':ep.get('bvid',''),'title':ep.get('title')})
            if entry:
                season.append(entry)
    profile='https://space.bilibili.com/'+mid+'/upload/video'
    emit("overview",main=main, author=data['owner']['name'],profile=profile,
         collection=collection.get('title') or ('分 P 视频' if parts else ''),season=season or parts,
         parts=parts if season else [])
    if single:return
    author={info['bvid']:item(data)}
    for v in season:
        if v['mid']==mid:
            author[v['id']]=v
    try:
        extra=vt._get_json(vt.API+'/x/web-interface/view/detail?bvid='+info['bvid'])
        for d in (extra.get('data') or {}).get('Related') or []:
            v=item(d)
            if v and v['mid']==mid:
                author[v['id']]=v
    except Exception:
        pass
    emit("works",items=list(author.values()))
    total=None
    seen=set()
    failures=0
    try:
        for cards,total in public_cards(profile,True):
            seen.update(cards)
            pending=[]
            for ident,title in cards.items():
                if ident not in author:
                    author[ident]=dict(id=ident,url=BASE+ident,title=title or ident)
                if author[ident].get('likes') is None:
                    pending.append(ident)
            emit("works",items=[author[k] for k in cards],total=total,seen=len(seen))
            for ident in pending:
                time.sleep(0.65)
                try:
                    v=item(view(ident))
                    if v and v['mid']==mid:
                        author[ident]=v
                        emit("works",items=[v])
                    failures=0
                except Exception:
                    failures+=1
                    if failures>=3:
                        raise
    except Exception:
        pass
    complete=bool(total and len(seen)==total==len(author) and all(a.get("likes") is not None for a in author.values()))
    emit("end",complete=complete,total=total)


def explore_douyin(url,single=False):
    from douyin_resolve import resolve_short_url
    from playwright.sync_api import sync_playwright
    _,vid=resolve_short_url(url)
    if not re.fullmatch(r'\d+',vid):
        raise ValueError()
    base="https://www.douyin.com/video/"
    if single:
        import vt_jobs
        info,_=vt_jobs._resolve_platform('douyin',base+vid,None)
        emit('overview',main=dict(id=vid,title=info.get('title') or vid,url=base+vid,duration=info.get('duration')),
             author=info.get('author',''),season=[],parts=[])
        return
    with sync_playwright() as p:
        app=browser(p)
        tab=app.new_page()
        tab.goto(base+vid,wait_until="domcontentloaded",timeout=20000)
        tab.wait_for_timeout(3500)
        anchor=tab.locator('a[href*="/user/"]:visible').first
        profile=anchor.evaluate("a=>a.href.split('?')[0]",timeout=5000)
        if not re.fullmatch(r'https://www\.douyin\.com/user/[\w-]+',profile):
            raise ValueError()
        emit("overview",main=dict(id=vid,title=tab.title(),url=base+vid),
             author=anchor.inner_text()[:80],profile=profile,collection="",season=[],parts=[])
        app.close()
    if single:return
    for cards,_ in public_cards(profile,False):
        items=[]
        for ident,text in cards.items():
            match=re.search(r'(?:点赞|获赞)\s*([\d.]+)(万)?',text)
            likes=int(float(match[1])*(10000 if match[2] else 1)) if match else None
            items.append(dict(id=ident,title=text or ident,url=base+ident,likes=likes))
        emit("works",items=items)
    emit("end",complete=False)


def preview(url, bili):
    if bili:
        info = vt.resolve(url)
        params = dict(bvid=info['bvid'], cid=info['cid'], qn=32, fnval=1, fnver=0, platform='html5')
        query = vt.wbi_sign(params, vt.get_wbi_keys()['mixin'])
        data = vt._get_json(f'{vt.API}/x/player/wbi/playurl?{query}').get('data') or {}
        parts = data.get('durl') or []
        if len(parts) != 1 or not data.get('format','').startswith('mp4'):
            raise ValueError('no single public MP4')
        target = parts[0]['url']
    else:
        import vt_jobs
        info,_ = vt_jobs._resolve_platform('douyin',url,None)
        target = info['audio']['url']
    emit('preview',url=target.replace('http://','https://',1))


def offline_audio(audio):
    # The public web service deliberately disables /transcribe-url. Use the installed
    # offline engine in this private worker, with the same CDN and download limits.
    import server as srv
    import vt_jobs
    url = audio['url']
    if not srv.is_allowed_media_url(url):
        raise ValueError('不支持的媒体域名')
    referer = audio.get('referer') or ''
    if not srv.is_allowed_referer(referer):
        referer = 'https://www.bilibili.com/'
    with tempfile.TemporaryDirectory() as folder:
        media = os.path.join(folder, 'audio.m4a')
        wav = os.path.join(folder, 'audio.wav')
        vt_jobs._download(url, media, referer)
        srv.to_wav16k(media, wav, max_seconds=7200)
        samples = srv.read_wav(wav)
        if len(samples) > 7200 * 16000:
            raise ValueError('音频过长')
        text, _ = srv.transcribe_long(samples)
        return text.strip()


def transcript(url, bili):
    if bili:
        info=vt.resolve(url)
        try:
            segs=vt.fetch_subtitles_dm_view(info['aid'],info['cid'])
        except Exception:
            segs=[]
        if segs:
            emit("text",method="平台字幕",text="\n".join(s['text'] for s in segs))
            return
        audio=vt.get_audio_url(info)
    else:
        import vt_jobs
        info,_=vt_jobs._resolve_platform('douyin',url,None)
        if (info or {}).get('kind')=='note':
            emit("text",method="图文正文",text=(info.get('desc') or info.get('title') or '').strip())
            return
        audio=info['audio']
    if info.get('duration',0)>7200:
        raise ValueError()
    if not CLOUD:
        raise RuntimeError('转写仅在云端运行')
    text=offline_audio(audio)
    if not text:
        emit("text",method="未识别到语音",text="（该视频未识别到语音内容，可能是纯音乐或无人声画面）")
        return
    emit("text",method="腾讯云语音识别",text=text)


if __name__=="__main__":
    with contextlib.redirect_stdout(sys.stderr):
        action,url=sys.argv[1:]
        host=urlsplit(url).netloc
        if host not in ('www.bilibili.com','b23.tv','www.douyin.com','v.douyin.com'):
            raise ValueError()
        bili=host in ('www.bilibili.com','b23.tv')
        if action in ('inspect','single'):
            (explore_bili if bili else explore_douyin)(url,action=='single')
        elif action=='preview':
            preview(url,bili)
        elif action=='text':
            transcript(url,bili)
