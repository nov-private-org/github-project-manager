import {useEffect,useRef,useState} from 'react';
import {Button} from 'antd';
import {AudioOutlined,StopOutlined} from '@ant-design/icons';

type Engine={
  lang:string;continuous:boolean;interimResults:boolean;
  start:()=>void;stop:()=>void;abort:()=>void;
  onresult:(e:{results:ArrayLike<{0:{transcript:string};isFinal:boolean}>})=>void;
  onerror:(e:{error:string})=>void;onend:()=>void;
};
type Constructor=new()=>Engine;
export default function Voice({partial,submit,focus}:{partial:(s:string)=>void;submit:(s:string)=>void;focus:()=>void}){
  const [active,setActive]=useState(false),[error,tell]=useState('');
  const current=useRef<Engine|null>(null);
  const abort=()=>{const e=current.current;current.current=null;e?.abort();};
  useEffect(()=>{
    const hide=()=>{if(document.hidden){abort();setActive(false);}};
    document.addEventListener('visibilitychange',hide);
    return ()=>{document.removeEventListener('visibilitychange',hide);abort();};
  },[]);
  function speak(){
    tell('');
    if(current.current){current.current.stop();return;}
    const w=window as Window&{SpeechRecognition?:Constructor;webkitSpeechRecognition?:Constructor};
    const api=w.SpeechRecognition??w.webkitSpeechRecognition;
    if(!api){focus();tell('这里无法直接听写。点手机键盘上的麦克风，说完按「帮我选」。');return;}
    try{
      const engine=new api();current.current=engine;
      engine.lang='zh-CN';engine.continuous=false;engine.interimResults=true;
      let heard='',finished=false;
      engine.onresult=e=>{
        if(current.current!==engine||finished)return;
        const results=Array.from(e.results);
        heard=results.map(r=>r[0].transcript).join('').trim().slice(0,600);
        partial(heard);
        if(heard&&results.every(r=>r.isFinal)){
          finished=true;current.current=null;setActive(false);submit(heard);
        }
      };
      engine.onerror=e=>{
        if(current.current!==engine)return;
        current.current=null;setActive(false);
        tell((e.error==='not-allowed'?'麦克风未获允许。':e.error==='no-speech'?'没有听到声音。':'语音识别暂不可用。')+'可用键盘听写或输入文字。');
      };
      engine.onend=()=>{
        if(current.current!==engine)return;
        current.current=null;setActive(false);
        if(!finished&&heard)submit(heard);
        else if(!heard)tell('没有听清，请重试或使用键盘听写。');
      };
      engine.start();setActive(true);
    }catch{current.current=null;setActive(false);focus();tell('这个浏览器暂时无法听写，试试键盘麦克风。');}
  }
  return <>
    <Button aria-pressed={active} className="buy-mic" icon={active?<StopOutlined aria-hidden="true"/>:<AudioOutlined aria-hidden="true"/>} onClick={speak}>
      {active?'停止听写':'说出需求'}</Button>
    {(error||active)&&<span className="buy-voice-state" role="status">{active?'正在听，说完会自动分析…':error}</span>}
  </>;
}
