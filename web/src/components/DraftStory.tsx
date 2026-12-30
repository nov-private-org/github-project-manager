import {useState} from 'react';
import {Button,Input,Modal,Select,Space,Typography} from 'antd';
import stories from '../../../scripts/draft-stories.json';

export function StoryPicker({value,onChange,disabled=false,optional=false}:{
  value:string;onChange:(id:string)=>void;disabled?:boolean;optional?:boolean
}) {
  const story=stories.find(s=>s.id===value);
  const options=stories.map(s=>({value:s.id,label:s.name+' · '+s.author}));
  if(optional)options.unshift({value:'',label:'沿用平台写法'});
  return <Space orientation="vertical" style={{width:'100%'}}>
    <Select aria-label="叙述思路" style={{width:'100%'}} disabled={disabled}
      value={value} onChange={onChange} options={options}/>
    {story&&<Typography.Text type="secondary">{story.steps.join(' → ')}　<a href={story.url}
      target="_blank" rel="noreferrer">看原片 ↗</a></Typography.Text>}
  </Space>;
}

export default function DraftStory({body,apply,limit,disabled=false}:{
  body:string;apply:(text:string)=>void;limit:number;disabled?:boolean
}) {
  const [open,show]=useState(false);
  const [id,pick]=useState(stories[0].id);
  const [notes,setNotes]=useState<Record<string,string[]>>({});
  const [undo,setUndo]=useState<{before:string;after:string}>();
  const story=stories.find(s=>s.id===id)!;
  const lines=notes[id]||['','',''];
  const intro=lines.map(s=>s.trim()).filter(Boolean).join('\n');
  const next=intro+(body?'\n\n'+body:'');
  const duplicate=!!intro&&(body===intro||body.startsWith(intro+'\n\n'));
  const tooLong=next.length>limit;
  return <>
    <Button type="link" disabled={disabled} onClick={()=>show(true)}>叙述思路</Button>
    {undo&&body===undo.after&&<Button type="link" disabled={disabled} onClick={()=>{
      apply(undo.before);setUndo(undefined);
    }}>撤回插入</Button>}
    <Modal title="换个讲法" styles={{body:{maxHeight:'60dvh',overflowY:'auto',padding:3}}} open={open} onCancel={()=>show(false)} cancelText="返回"
      okText={body?'插到正文前':'填入正文'} okButtonProps={{disabled:disabled||!intro||tooLong||duplicate}}
      onOk={()=>{setUndo({before:body,after:next});apply(next);show(false);}}>
      <StoryPicker value={id} onChange={pick}/>
      <Typography.Paragraph style={{marginTop:16}}>示例 · {story.example.join('')}</Typography.Paragraph>
      <Space orientation="vertical" style={{width:'100%'}}>
        {story.steps.map((step,i)=><label key={step} style={{display:'block'}}>{step}
          <Input.TextArea autoSize={{minRows:1,maxRows:4}} value={lines[i]} placeholder={story.example[i]}
            onChange={e=>setNotes({...notes,[id]:lines.map((line,j)=>i===j?e.target.value:line)})}/>
        </label>)}
        {intro&&<div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{intro}</div>}
        <Typography.Text type={tooLong?'danger':'secondary'}>{tooLong?'超出正文上限 '+(next.length-limit)+' 字':
          duplicate?'这段已经插入了':'只插入你填的句子，保留原文。不消耗生成次数。'}</Typography.Text>
      </Space>
    </Modal>
  </>;
}
