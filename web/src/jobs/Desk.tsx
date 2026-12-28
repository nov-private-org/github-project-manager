import { useState } from 'react';
import { Button, Input, Select, Checkbox, App, Modal } from 'antd';
import { visible, type Job } from './rules';
type Company = { name: string; agency: boolean; id: string };
type Application = {
  id: string;
  jobId: string;
  name: string;
  resume: string;
  at: string;
  status: string;
  reply?: string;
  updatedAt?: string;
};
export type Data = {
  companies: Company[];
  applications: Application[];
  jobs: Job[];
  external: Job[];
  partnerDue?: boolean;
  info: {
    terms?: string;
    next?: number;
    collect: boolean;
    name: string;
    at?: number;
    count: number;
    failed: boolean;
  }[];
  at: number;
};
export type Action = (b: Record<string, unknown>) => Promise<boolean>;
export const empty: Data = { companies: [], applications: [], jobs: [], external: [], info: [], at: 0 };
export const mode = (j: Job) =>
  j.work.includes('Hybrid')
    ? '混合办公'
    : j.work.includes('Remote')
      ? '可远程'
      : j.work.includes('Office')
        ? '坐班'
        : '';
export function Apply({
  job,
  resume,
  name,
  act,
  close,
}: {
  job: Job;
  resume: string;
  name: string;
  act: Action;
  close: () => void;
}) {
  const [who, setWho] = useState(name),
    [text, setText] = useState(resume),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      title={'投递给 ' + job.company}
      onCancel={close}
      okText="确认站内投递"
      confirmLoading={busy}
      okButtonProps={{ disabled: !who.trim() || !text.trim() }}
      onOk={async () => {
        setBusy(true);
        if (await act({ op: 'apply', id: job.id, name: who, resume: text })) close();
        setBusy(false);
      }}
    >
      <p>
        {job.title} · {job.city}
      </p>
      <p>仅确认后将以下内容保存到当前工作台服务器，招聘方视图可见。不会发送给站外公司。</p>
      <Input value={who} maxLength={60} onChange={(e) => setWho(e.target.value)} placeholder="称呼" />
      <Input.TextArea
        rows={8}
        maxLength={80000}
        value={text}
        placeholder="只投递这份简历正文"
        onChange={(e) => setText(e.target.value)}
      />
    </Modal>
  );
}
function Review({ entry: a, act }: { entry: Application; act: Action }) {
  const [reply, set] = useState(a.reply || '');
  const [status, select] = useState(a.status === '已投递' ? '已查看' : a.status);
  return (
    <details>
      <summary>
        {a.name} · {a.status}
      </summary>
      <div className="cj-copy">{a.resume}</div>
      <Input.TextArea
        placeholder="给求职者的回复"
        value={reply}
        maxLength={500}
        onChange={(e) => set(e.target.value)}
      />
      <div className="cj-actions">
        <Select
          value={status}
          options={['已查看', '邀约面试', '不合适', '已录用'].map((value) => ({ value }))}
          onChange={select}
        />
        <Button onClick={() => act({ op: 'review', id: a.id, status, reply })}>更新并回复</Button>
      </div>
    </details>
  );
}
export function Desk({
  data,
  act,
  employer,
  children,
}: {
  data: Data;
  act: Action;
  employer: boolean;
  children?: React.ReactNode;
}) {
  const [name, setName] = useState(''),
    [agency, agent] = useState(false),
    [cid, setCid] = useState('');
  const [title, setTitle] = useState(''),
    [city, setCity] = useState(''),
    [description, setDesc] = useState(''),
    [pay, setPay] = useState(''),
    [work, setWork] = useState('Office'),
    [region, setRegion] = useState('国内');
  const [referral, refer] = useState(false),
    [large, mark] = useState(false);
  const { modal } = App.useApp();
  const company = data.companies.find((c) => c.id === cid) || data.companies[0];
  const [adding, add] = useState(false);
  if (!employer)
    return (
      <main className="cj-desk">
        <h1>我的投递</h1>
        {children}
        <h2>站内投递</h2>
        {!data.applications.length && <p>还没有站内投递。</p>}
        {data.applications.map((a) => {
          const j = data.jobs.find((x) => x.id === a.jobId);
          return (
            <article key={a.id} className="cj-post">
              <b>
                {j?.company} · {j?.title}
              </b>
              <p>
                {a.status} · {new Date(a.updatedAt || a.at).toLocaleString()}
              </p>
              <strong>{a.reply}</strong>
              <details>
                <summary>查看投递内容</summary>
                <div className="cj-copy">{a.resume}</div>
                <Button
                  danger
                  onClick={() =>
                    modal.confirm({
                      title: '撤回投递并删除本站申请记录？',
                      onOk: () => act({ op: 'withdraw', id: a.id }),
                    })
                  }
                >
                  撤回投递
                </Button>
              </details>
            </article>
          );
        })}
      </main>
    );
  return (
    <main className="cj-desk">
      <h1>招聘方</h1>
      <p>私人工作台 · 两种身份共用当前账号。发布仅在站内可见，未对外开放注册。</p>
      {(!company || adding) && (
        <div className="cj-fields">
          <Input
            placeholder="企业或机构名称"
            value={name}
            maxLength={70}
            onChange={(e) => setName(e.target.value)}
          />
          <Checkbox checked={agency} onChange={(e) => agent(e.target.checked)}>
            我是猎头机构
          </Checkbox>
          <Button
            type="primary"
            disabled={!name.trim()}
            onClick={async () => {
              if (await act({ op: 'company', name, agency })) {
                setName('');
                setCid('');
                add(false);
                agent(false);
              }
            }}
          >
            登记企业
          </Button>
        </div>
      )}
      {company && (
        <>
          <div className="cj-actions">
            <Select
              aria-label="当前企业"
              value={company.id}
              style={{ minWidth: 160 }}
              options={data.companies.map((c) => ({ value: c.id, label: c.name + (c.agency ? ' · 猎头' : '') }))}
              onChange={setCid}
            />
            <Button onClick={() => add(!adding)}>{adding ? '取消' : '新增企业'}</Button>
          </div>
          <details open={!data.jobs.some((j) => j.company === company.name)}>
            <summary>发布新岗位</summary>
            <div className="cj-fields">
              <Input
                placeholder="岗位名称"
                value={title}
                maxLength={100}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Input placeholder="城市" value={city} maxLength={32} onChange={(e) => setCity(e.target.value)} />
              <Select value={region} options={['国内', '美国'].map((value) => ({ value }))} onChange={setRegion} />
              <Select
                value={work}
                options={[
                  { value: 'Office', label: '坐班' },
                  { value: 'Hybrid', label: '混合办公' },
                  { value: 'Remote', label: '远程办公' },
                ]}
                onChange={setWork}
              />
              <Input
                placeholder="薪资范围及币种"
                value={pay}
                maxLength={48}
                onChange={(e) => setPay(e.target.value)}
              />
              <div>
                {!company.agency && (
                  <Checkbox checked={referral} onChange={(e) => refer(e.target.checked)}>
                    内推
                  </Checkbox>
                )}
                <Checkbox checked={large} onChange={(e) => mark(e.target.checked)}>
                  大厂
                </Checkbox>
              </div>
              <Input.TextArea
                rows={4}
                maxLength={5000}
                placeholder="岗位职责、硬性条件与申请方式"
                value={description}
                onChange={(e) => setDesc(e.target.value)}
              />
              <Button
                type="primary"
                disabled={!title.trim() || !city.trim() || !description.trim()}
                onClick={async () => {
                  if (
                    await act({
                      op: 'publish',
                      companyId: company.id,
                      title,
                      description,
                      city,
                      work,
                      region,
                      pay,
                      referral,
                      large,
                    })
                  ) {
                    setTitle('');
                    setDesc('');
                    setPay('');
                    refer(false);
                    mark(false);
                  }
                }}
              >
                发布到站内
              </Button>
            </div>
          </details>
          <p>发布或确认在招后展示 14 天。到期自动隐藏，可重新确认。</p>
          {data.jobs
            .filter((j) => j.company === company.name)
            .map((j) => {
              const active = visible(j, j.source, '9999-12-31', Date.now());
              const entries = data.applications.filter((a) => a.jobId === j.id);
              return (
                <article key={j.id} className="cj-post">
                  <b>
                    {j.title} · {j.city}
                  </b>
                  <p>
                    {active ? '在招' : j.closed ? '已下架' : '已过期'} · {entries.length} 份申请
                  </p>
                  <div className="cj-actions">
                    <Button onClick={() => act({ op: 'confirm', id: j.id })}>确认在招</Button>
                    {active && <Button onClick={() => act({ op: 'close', id: j.id })}>下架</Button>}
                    <span>{j.commercial ? '已有展示授权' : '仅供内部试用'}</span>
                  </div>
                  {entries.map((a) => (
                    <Review key={a.id} entry={a} act={act} />
                  ))}
                </article>
              );
            })}
        </>
      )}
    </main>
  );
}
