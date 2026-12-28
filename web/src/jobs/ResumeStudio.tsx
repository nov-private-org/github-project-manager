import { useEffect, useRef, useState, type ReactNode } from 'react';
import { App, Button, Input, Popconfirm, Select } from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileAddOutlined,
  PlusOutlined,
  PrinterOutlined,
} from '@ant-design/icons';
import Editor from './simple-resume/Editor';
import type { ResumeProps } from './simple-resume/types';
import { updateResumeValueAtPath, removeResumeListItemAtPath } from './simple-resume/resumePath';
import { baseId, compare, evidence, importDoc, type Version, type Listing } from './hubModel';
import { readResume } from './resume';

type Props = {
  version: Version;
  versions: Version[];
  target?: Listing;
  live?: Listing;
  blocked: boolean;
  saved: boolean;
  onChange: (doc: ResumeProps) => void;
  remove: () => void;
  select: (id: string) => void;
  tailor: (job: Listing) => void;
  back: () => void;
  apply: ReactNode;
};

function field(
  label: string,
  value: string | undefined,
  set: (s: string) => void,
  rows = 0,
  placeholder = '',
) {
  const props = {
    value: value || '',
    placeholder,
    onChange: (e: { target: { value: string } }) => set(e.target.value),
  };
  return (
    <label className="jh-field">
      {label}
      {rows ? (
        <Input.TextArea {...props} rows={rows} autoSize={{ minRows: rows, maxRows: 12 }} />
      ) : (
        <Input {...props} />
      )}
    </label>
  );
}
function removeItem(label: string, remove: () => void) {
  return (
    <Popconfirm title={'移除这段' + label + '？'} onConfirm={remove} okText="移除" cancelText="保留">
      <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={'移除' + label} />
    </Popconfirm>
  );
}
const asLines = (items?: { value: string }[]) => items?.map((item) => item.value).join('\n') || '';
const points = (text: string) => text.split('\n').map((value) => ({ value }));

function Fields({ doc, onChange }: { doc: ResumeProps; onChange: (d: ResumeProps) => void }) {
  const { contact, education, projectExperience: projects, workHistory: jobs } = doc;
  function edit(path: string, value: string) {
    onChange(updateResumeValueAtPath(doc, path, value));
  }
  function work(i: number, change: Partial<ResumeProps['workHistory'][number]>) {
    onChange({ ...doc, workHistory: jobs.map((x, k) => (i === k ? { ...x, ...change } : x)) });
  }
  function project(i: number, change: Partial<ResumeProps['projectExperience'][number]>) {
    onChange({ ...doc, projectExperience: projects.map((x, k) => (i === k ? { ...x, ...change } : x)) });
  }
  return (
    <>
      <details open>
        <summary>个人信息</summary>
        <div className="jh-grid">
          {field('姓名', contact.name, (s) => edit('contact.name', s))}
          {field('求职意向', contact.career, (s) => edit('contact.career', s))}
          {field('电话', contact.phone, (s) => edit('contact.phone', s))}
          {field('邮箱', contact.email, (s) => edit('contact.email', s))}
        </div>
      </details>
      <details open>
        <summary>{doc.sectionTitles?.skills || '个人优势'}</summary>
        {field(
          '技术和经历，每行一条',
          asLines(doc.skills),
          (s) => onChange({ ...doc, skills: points(s) }),
          3,
          '写你真正用过的技术、解决的问题和结果',
        )}
      </details>
      <details open>
        <summary>{doc.sectionTitles?.workHistory || '工作经历'}</summary>
        {jobs.map((item, i) => (
          <div className="jh-part" key={i}>
            <div className="jh-line">
              <b>经历 {i + 1}</b>
              {removeItem('工作经历', () =>
                onChange({ ...doc, workHistory: jobs.filter((_, n) => n !== i) }),
              )}
            </div>
            <div className="jh-grid">
              {field('公司', item.company, (s) => work(i, { company: s }))}
              {field('职位', item.role, (s) => work(i, { role: s }))}
              {field('起止时间', item.dateRange, (s) => work(i, { dateRange: s }))}
              {field('技术栈', item.techStack, (s) => work(i, { techStack: s, hideTechStack: false }))}
            </div>
            {field('职责和业绩，每行一条', asLines(item.bullets), (s) => work(i, { bullets: points(s) }), 3)}
          </div>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() => onChange({ ...doc, workHistory: [...jobs, { bullets: [] }] })}
        >
          添加工作经历
        </Button>
      </details>
      <details open>
        <summary>{doc.sectionTitles?.projectExperience || '项目经历'}</summary>
        {projects.map((item, i) => (
          <div className="jh-part" key={i}>
            <div className="jh-line">
              <b>项目 {i + 1}</b>
              {removeItem('项目经历', () =>
                onChange({ ...doc, projectExperience: projects.filter((_, n) => n !== i) }),
              )}
            </div>
            <div className="jh-grid">
              {field('项目名称', item.name, (s) => project(i, { name: s }))}
              {field('项目时间', item.dateRange, (s) => project(i, { dateRange: s }))}
            </div>
            {field('项目介绍', item.introduction, (s) => project(i, { introduction: s }), 2)}
            {field(
              '主要工作，每行一条',
              asLines(item.mainWork),
              (s) => project(i, { mainWork: points(s) }),
              2,
            )}
            {field('项目成果，每行一条', asLines(item.results), (s) => project(i, { results: points(s) }), 2)}
          </div>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() =>
            onChange({ ...doc, projectExperience: [...projects, { mainWork: [], results: [] }] })
          }
        >
          添加项目经历
        </Button>
      </details>
      <details>
        <summary>教育经历</summary>
        <div className="jh-grid">
          {field('学校', education.school, (s) => edit('education.school', s))}
          {field('专业', education.major, (s) => edit('education.major', s))}
          {field('学历', education.degree, (s) => edit('education.degree', s))}
          {field('入学', education.startDate, (s) => edit('education.startDate', s))}
          {field('毕业', education.endDate, (s) => edit('education.endDate', s))}
        </div>
        {field('补充说明', education.description, (s) => edit('education.description', s), 2)}
      </details>
      <details open={!!doc.customSections?.length}>
        <summary>其他内容</summary>
        {doc.customSections?.map((part, i) => (
          <div key={part.id} className="jh-part">
            <div className="jh-line">
              {field('栏目名称', part.title, (s) =>
                onChange({
                  ...doc,
                  customSections: doc.customSections?.map((x, k) => (k === i ? { ...x, title: s } : x)),
                }),
              )}
              {removeItem('栏目', () =>
                onChange({
                  ...doc,
                  customSections: doc.customSections?.filter((_, k) => k !== i),
                  sectionOrder: doc.sectionOrder?.filter((k) => k !== 'custom:' + part.id),
                }),
              )}
            </div>
            {part.displayMode === 'plain'
              ? field(
                  '每行一条',
                  part.items.map((x) => x.value || '').join('\n'),
                  (s) =>
                    onChange({
                      ...doc,
                      customSections: doc.customSections?.map((x, k) =>
                        k === i ? { ...x, items: points(s) } : x,
                      ),
                    }),
                  4,
                )
              : part.items.map((x, k) => (
                  <div key={k}>
                    {field('标题', x.title, (s) => edit('customSections.' + i + '.items.' + k + '.title', s))}
                    {field(
                      '说明',
                      x.description,
                      (s) => edit('customSections.' + i + '.items.' + k + '.description', s),
                      2,
                    )}
                  </div>
                ))}
          </div>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() => {
            const id = 'extra-' + Date.now();
            onChange({
              ...doc,
              customSections: [
                ...(doc.customSections || []),
                { id, title: '补充经历', displayMode: 'plain', items: [] },
              ],
              sectionOrder: [...(doc.sectionOrder || []), `custom:${id}` as const],
            });
          }}
        >
          添加栏目
        </Button>
      </details>
      <details>
        <summary>版式设置</summary>
        <div className="jh-line">
          <label>
            页眉对齐　
            <Select
              aria-label="页眉对齐"
              value={doc.theme?.headerLayout}
              options={[
                { value: 'left', label: '居左' },
                { value: 'center', label: '居中' },
                { value: 'right', label: '居右' },
              ]}
              onChange={(headerLayout) => onChange({ ...doc, theme: { ...doc.theme, headerLayout } })}
            />
          </label>
          <label>
            标题颜色　
            <input
              type="color"
              value={doc.theme?.heading2Color || '#111827'}
              onChange={(e) => onChange({ ...doc, theme: { ...doc.theme, heading2Color: e.target.value } })}
            />
          </label>
        </div>
        {!!doc.hiddenSections?.length && (
          <Button onClick={() => onChange({ ...doc, hiddenSections: [] })}>
            显示已隐藏的 {doc.hiddenSections.length} 个栏目
          </Button>
        )}
      </details>
    </>
  );
}

export default function ResumeStudio({
  version,
  versions,
  target,
  live,
  blocked,
  saved,
  onChange,
  remove,
  select,
  tailor,
  back,
  apply,
}: Props) {
  const { modal, message } = App.useApp();
  const file = useRef<HTMLInputElement>(null);
  const { doc, job } = version;
  const active = target || live || job;
  const match = active ? compare(doc, active) : null;
  const hasBody = !!evidence(doc);
  const [preview, show] = useState(false);
  const [hasOld] = useState(() => {
    try {
      return !!localStorage.getItem('bol:resume:v1');
    } catch {
      return false;
    }
  });
  const [importing, start] = useState(false);
  useEffect(() => {
    if (saved) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saved]);
  function accept(items: ResumeProps[]) {
    let chosen = 0;
    modal.confirm({
      title: '导入到' + (job ? '这份岗位简历' : '基础简历') + '？',
      content: (
        <>
          <p>将替换当前内容，其他版本保持不变。原稿需要保留时请先备份。</p>
          {items.length > 1 ? (
            <Select
              style={{ width: '100%' }}
              aria-label="选择导入版本"
              defaultValue={0}
              onChange={(i) => {
                chosen = i;
              }}
              options={items.map((item, i) => ({ value: i, label: item.name || String(i + 1) }))}
            />
          ) : (
            <b>{items[0].name}</b>
          )}
        </>
      ),
      okText: '导入',
      cancelText: '取消',
      onOk: () => {
        onChange({ ...items[chosen], name: doc.name });
        message.success('已导入，请检查预览');
      },
    });
  }
  async function load(f: File) {
    if (f.size > 5 * 1024 * 1024) return message.error('请使用 5 MB 以内的文件');
    start(true);
    try {
      const raw = /\.json$/i.test(f.name) ? await f.text() : await readResume(f);
      if (!raw.trim()) throw Error();
      if (/\.json$/i.test(f.name) || /^\s*[[{]/.test(raw)) accept(importDoc(raw));
      else {
        const id = 'imported';
        accept([
          importDoc(
            JSON.stringify({
              name: f.name,
              contact: {},
              skills: [],
              customSections: [{ id, title: '个人经历', displayMode: 'plain', items: points(raw) }],
            }),
          )[0],
        ]);
      }
    } catch {
      message.error('未能导入。请选择 Simple Resume、工坊备份、DOCX、TXT 或 Markdown，现有内容已保留。');
    } finally {
      start(false);
    }
  }
  function backup() {
    const a = document.createElement('a');
    const link = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    a.href = link;
    a.download = doc.name.replace(/[/\\:*?"<>|]/g, '-') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(link), 1500);
  }
  function print() {
    const old = document.title;
    document.title = [doc.contact.name, doc.name].filter(Boolean).join(' - ');
    try {
      window.print();
    } finally {
      document.title = old;
    }
  }
  return (
    <section className={'jh-studio' + (preview ? ' jh-previewing' : '')}>
      <div className="jh-cvbar">
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={back}>
          岗位
        </Button>
        <Select
          aria-label="简历版本"
          className="jh-version"
          value={version.id}
          onChange={select}
          options={versions.map((v) => ({ value: v.id, label: v.id === baseId ? '基础简历' : v.doc.name }))}
        />
        <span className="jh-status">
          {saved ? (version.updated ? '已存本机' : '仅当前浏览器') : '未保存'}
        </span>
        <Button className="jh-mobile-preview" onClick={() => show(!preview)}>
          {preview ? '编辑' : '预览'}
        </Button>
        <Button onClick={backup} icon={<DownloadOutlined />}>
          备份
        </Button>
        <Button type="primary" icon={<PrinterOutlined />} onClick={print} disabled={!hasBody}>
          打印 / 存 PDF
        </Button>
      </div>
      {!saved && (
        <div role="alert" className="jh-alert">
          {blocked ? '无法读取本机旧数据，已保护原稿。' : '本机空间不足或禁止存储。'}
          当前修改为临时内容，离开前请下载备份。
        </div>
      )}
      {active && (
        <div className="jh-target">
          <div>
            <b>
              {active.company} · {active.title}
            </b>
            <p>
              {target ? '先写基础简历，生成岗位版后再针对这家公司修改。' : '正在编辑独立副本，基础简历不变。'}
            </p>
          </div>
          {target ? (
            <Button type="primary" disabled={!hasBody} onClick={() => tailor(target)}>
              生成岗位版
            </Button>
          ) : live ? (
            <div className="jh-actions">
              <Button href={live.url} target="_blank" rel="noreferrer">
                去官网投递 ↗
              </Button>
              {apply}
            </div>
          ) : (
            <span>岗位当前未收录</span>
          )}
        </div>
      )}
      <div className="jh-editor">
        <div className="jh-form">
          <div className="jh-line">
            <h2>简历工坊</h2>
            <Button icon={<FileAddOutlined />} loading={importing} onClick={() => file.current?.click()}>
              导入简历
            </Button>
            <input
              ref={file}
              hidden
              type="file"
              accept=".json,.txt,.md,.docx"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void load(f);
              }}
            />
          </div>
          {hasOld && (
            <Button
              type="link"
              onClick={() => {
                try {
                  accept(importDoc(localStorage.getItem('bol:resume:v1') || ''));
                } catch {
                  message.warning('工坊里暂无可导入的个人版本，示例已排除');
                }
              }}
            >
              选用本机简历工坊版本
            </Button>
          )}
          {match && (
            <div className="jh-match">
              <b>岗位关键词</b>
              <p>已写到　{match.hits.join('、') || '暂无'}</p>
              {match.missing.length > 0 && <p>未写到　{match.missing.join('、')}</p>}
            </div>
          )}
          {!match && (
            <p className="jh-tip">
              支持 Simple Resume 和工坊备份，以及 DOCX、TXT、Markdown。内容只在此浏览器中处理。
            </p>
          )}
          <Fields doc={doc} onChange={onChange} />
          <Button danger type="text" onClick={remove} icon={<DeleteOutlined />}>
            {job ? '删除这个版本' : '清空基础简历'}
          </Button>
        </div>
        <div className="jh-preview">
          <div className="jh-line">
            <b>Simple Resume</b>
            <span>点击文字直接修改，失焦保存</span>
          </div>
          <div className="jh-paper">
            {!hasBody &&
              !doc.contact.name &&
              !doc.contact.career &&
              !doc.contact.phone &&
              !doc.contact.email && (
                <div className="jh-blank">
                  <FileAddOutlined />
                  <b>简历预览</b>
                  <p>填写或导入简历后，这里会实时排版。</p>
                </div>
              )}
            <Editor
              {...doc}
              inlineEditable
              onInlineFieldChange={(path, value) => onChange(updateResumeValueAtPath(doc, path, value))}
              onInlineListRemove={(path, i) => onChange(removeResumeListItemAtPath(doc, path, i))}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
