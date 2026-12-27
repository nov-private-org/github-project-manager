import samplePeaks from './peaks.json'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Pause, Play, RotateCcw, RotateCw, Upload, Volume2, VolumeX } from '../../icons'
import sample from './sample.wav'
import { stamp, type Cue } from './cues'

export type Media = File | 'sample' | null
export type Controller = { play: (index?: number) => void; pause: () => void; position: () => number }

function peaks(buffer: AudioBuffer) {
  const pcm = buffer.getChannelData(0)
  return Array.from({length:120}, (_,i) => {
    let peak = 0
    for(let j = Math.floor(i * pcm.length / 120); j < (i+1)*pcm.length/120; j++)
      peak = Math.max(peak,Math.abs(pcm[j]))
    return Math.max(2,Math.sqrt(peak)*94)
  })
}

export function Player({media, rows, controller, duration, setDuration, report, follow, pick}:{
  media: Media; rows: Cue[]; controller: RefObject<Controller|null>; duration:number
  setDuration: (n:number)=>void; report:(s:string)=>void; follow:(i:number)=>void; pick:()=>void
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const stop = useRef<number|null>(null)
  const [time,setTime] = useState(0)
  const [playing,setPlaying] = useState(false)
  const [speed,setSpeed] = useState(1)
  const [muted,setMuted] = useState(false)
  const [bars,setBars] = useState<number[]>([])
  const [video,setVideo] = useState(false)
  const index = rows.findIndex(c=>c.start !== null && c.end !== null && c.start <= time && time < c.end)
  useEffect(()=>{
    const el = ref.current!
    stop.current = null
    setTime(0); setPlaying(false); setDuration(0); setBars([]); setVideo(false)
    if (!media) return
    let disposed = false
    let url = ''
    const request = new AbortController()
    // Some static servers omit byte ranges. A local blob is fully seekable.
    if (media === 'sample') {
      void fetch(sample,{signal:request.signal,mode:'same-origin',redirect:'error'}).then(async response=>{
        if(!response.ok) throw Error('sample')
        const data = await response.arrayBuffer()
        if(!disposed)el.src=url=URL.createObjectURL(new Blob([data],{type:'audio/wav'}))
      }).catch(()=>{if(!disposed)report('示例音频不可用，请选择本地音视频')})
    } else el.src=url=URL.createObjectURL(media)
    async function waveform() {
      if (!media || (media !== 'sample' && media.size > 32000000) || el.duration > 600) return
      try {
        if (media === 'sample') return setBars(samplePeaks)
        const data = await media.arrayBuffer()
        if (data && !disposed) {
          const audio = await new OfflineAudioContext(1,1,16000).decodeAudioData(data)
          if (!disposed) setBars(peaks(audio))
        }
      } catch { /* Unsupported container keeps the seek bar. */ }
    }
    el.onloadedmetadata = ()=>{
      if (!Number.isFinite(el.duration)) return report('媒体时长不可用，请换用标准 MP4 或 WAV')
      setDuration(Math.round(el.duration*1000)); setVideo(el.videoWidth>0)
      el.playbackRate = speed
      void waveform()
    }
    let frame = 0
    function update() {
      if (stop.current !== null && el.currentTime*1000 >= stop.current) {
        el.pause(); el.currentTime = stop.current / 1000; stop.current = null
      }
      setTime(Math.floor(el.currentTime*50)*20)
      if (!el.paused) frame = requestAnimationFrame(update)
    }
    function pauseHidden() { if(document.hidden && stop.current !== null) el.pause() }
    document.addEventListener('visibilitychange', pauseHidden)
    el.onplay = ()=>{ setPlaying(true); cancelAnimationFrame(frame); update() }
    el.onpause = ()=>{ setPlaying(false); cancelAnimationFrame(frame); setTime(Math.round(el.currentTime*1000)) }
    el.onseeked = ()=>setTime(Math.round(el.currentTime*1000))
    return ()=>{
      document.removeEventListener('visibilitychange', pauseHidden)
      disposed = true
      cancelAnimationFrame(frame); el.onplay = el.onpause = el.onseeked = el.onloadedmetadata = null
      el.pause(); el.removeAttribute('src'); el.load()
      request.abort()
      if (url) URL.revokeObjectURL(url)
    }
  },[media])
  useEffect(()=>{ if (index >= 0 && playing) follow(index) },[index,playing])
  function play(i?:number) {
    const el = ref.current!
    if (!duration) return report('请先载入可播放的音视频')
    if (i !== undefined) {
      const {start,end} = rows[i]
      if (start === null || end === null || start >= end || end > duration) return report('请先修正本段时间')
      el.currentTime = start/1000; stop.current = end
    } else if (!el.paused) return el.pause()
    el.play().catch(error=>{if(error.name !== 'AbortError') report('播放失败，请检查媒体格式')})
  }
  controller.current = {play,pause:()=>ref.current?.pause(),position:()=>Math.round((ref.current?.currentTime || 0)*1000)}
  function seek(t:number) {
    stop.current=null
    ref.current!.currentTime = Math.max(0,Math.min(duration,t))/1000
    setTime(Math.round(ref.current!.currentTime*1000))
  }
  return <div className="st-player">
    <video ref={ref} playsInline hidden={!video} muted={muted} onError={()=>report('无法解码，请换用浏览器支持的音视频')}/>
    {!media ? <button className="st-drop" onClick={pick}><Upload/>拖入或选择音视频、字幕、文本</button> :
      <><div className="st-caption">{rows[index]?.text || (time===0 && rows[0]?.start!=null ? rows[0].text : rows.length ? '—' : '请导入字幕，或手动添加段落')}</div>
      <div className="st-wave">
        {bars.map((v,i)=><i key={i} style={{height:v+'%',background:i/120 < time/duration?'#1366ff':undefined}}/>)}
        <input className={bars.length?'st-transparent':''} type="range" min={0} max={duration} value={time} aria-label="播放位置" onChange={e=>seek(+e.target.value)}/>
        {!!bars.length && <b style={{left:100*time/(duration||1)+'%'}}/>}
      </div>
      <div className="st-clock"><strong>{stamp(time,false)}</strong><span>{stamp(duration,false)}</span></div>
      <div className="st-controls">
        <button aria-label={muted?'取消静音':'静音'} onClick={()=>setMuted(!muted)}>{muted?<VolumeX/>:<Volume2/>}</button>
        <button aria-label="后退 5 秒" onClick={()=>seek(time-5000)}><RotateCcw/></button>
        <button className="st-main" disabled={!duration} aria-label={playing?'暂停':'播放'} onClick={()=>play()}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</button>
        <button aria-label="前进 5 秒" onClick={()=>seek(time+5000)}><RotateCw/></button>
        <select aria-label="播放速度" value={speed} onChange={e=>{ref.current!.playbackRate=+e.target.value;setSpeed(+e.target.value)}}>
          {[0.5,0.75,1,1.25,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}
        </select>
      </div></>}
  </div>
}
