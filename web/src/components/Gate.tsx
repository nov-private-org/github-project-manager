/* ===== 登录门：Device Flow 三步（Client ID → 验证码 → 轮询授权） ===== */
import { useState, useRef, useEffect } from 'react';
import { Button, Card, Checkbox, Input, Typography, Space, Alert, App } from 'antd';
import { api } from '../api';

export default function Gate({ onAuth }: { onAuth: (login: string) => void }) {
  const { message } = App.useApp();
  const [clientId, setClientId] = useState('');
  const [deleteScope, setDeleteScope] = useState(false);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState<{ userCode: string; url: string } | null>(null);
  const [err, setErr] = useState('');
  const active = useRef(true);
  const [notice,setNotice] = useState('');
  useEffect(()=>{
    active.current = true;
    api.authStatus().then(s=>{
      if (!active.current) return;
      if (s.authenticated) onAuth(s.login);
      else {
        setClientId(old=>old || s.clientId || '');
        if(s.renewal==='network'||s.renewal==='unknown')setNotice('GitHub 暂时无法续期。工作台会自动重试，也可以在此重新授权。')
        else if(s.renewal)setNotice(s.renewal==='incorrect_client_credentials'
          ?'GitHub 拒绝了上次的续期请求。请确认下方应用，再点「开始登录 GitHub」。已有归档保留。'
          :'上一次的续期凭据已失效，请重新授权。已有归档保留。');
      }
    }).catch(()=>setErr('暂时无法读取登录状态，请刷新重试'));
    return ()=>{active.current=false};
  },[onAuth]);

  const wait = (seconds:number) => new Promise(resolve=>setTimeout(resolve,seconds*1000));
  const start = async () => {
    setErr('');
    setNotice('');
    setStarting(true);
    try {
      if (clientId.trim()) await api.authClient(clientId.trim());
      for (let i=0;active.current;i++) {
        try {
          const d = await api.authStart(deleteScope);
          if (!active.current) return;
          setNotice('');
          setCode({ userCode:d.user_code, url:d.verification_uri || 'https://github.com/login/device' });
          await poll(d.device_code, Math.max(d.interval || 5,5),Date.now()+(d.expires_in || 900)*1000);
          return;
        } catch (e) {
          if (i>=2 || !/连不上 GitHub|fetch failed|Failed to fetch|HTTP 50[234]/i.test((e as Error).message)) throw e;
          setNotice('连接 GitHub 超时，正在重新申请验证码…');
          await wait(5);
        }
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setCode(null);
      setNotice('');
      setStarting(false);
    }
  };

  const poll = async (deviceCode:string,interval:number,until:number) => {
    let recover = false;
    while (active.current && Date.now()<until) {
      await wait(interval);
      if (!active.current) return;
      if (Date.now()>=until) break;
      try {
        if (recover) {
          const s = await api.authStatus();
          if (s.authenticated) {onAuth(s.login);return}
          recover=false;
        }
        const d = await api.authPoll(deviceCode);
        if (d.ok && d.login) {onAuth(d.login);return}
        setNotice('');
        if (d.error === 'authorization_pending') continue;
        if (d.error === 'slow_down') {interval=Math.max(interval+5,d.interval||0);continue}
        setErr(d.error === 'access_denied' ? '你拒绝了授权' : d.error === 'expired_token' ? '验证码已过期，请重新开始' : (d.error || '授权失败，请重试'));
        return;
      } catch {
        recover=true;
        setNotice('正在重新连接 GitHub，已确认授权的话无需再次操作。');
      }
    }
    setErr('验证码已过期，请重新开始');
  };

  const copy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code.userCode).then(() => message.success('验证码已复制'));
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
      <Card style={{ width: 520 }} title={<span style={{ fontSize: 18 }}>📦 仓库看板</span>}>
        <Typography.Paragraph type="secondary">
          这个工具可以登录你的 GitHub，读取并管理你的仓库。它<b>不会</b>使用你电脑上已有的 gh CLI 登录态。
        </Typography.Paragraph>
        {!code && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <div>
              <Typography.Text strong>第一步：填入你的 OAuth App Client ID</Typography.Text>
              <Input
                style={{ marginTop: 8 }}
                placeholder="Iv1.xxxxxxxxxxxxxxxx"
                value={clientId}
                onChange={e => setClientId(e.target.value)}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                到 <a href="https://github.com/settings/developers" target="_blank" rel="noreferrer">github.com/settings/developers</a> → New OAuth App，勾选 <b>Enable Device Flow</b>，把 Client ID 贴过来（不需要 secret）。
              </Typography.Text>
            </div>
            <Checkbox checked={deleteScope} onChange={e => setDeleteScope(e.target.checked)}>
              同时申请「删除仓库」权限（delete_repo，默认不申请）
            </Checkbox>
            <Button type="primary" block loading={starting} onClick={start}>开始登录 GitHub</Button>
          </Space>
        )}
        {code && (
          <Space direction="vertical" style={{ width: '100%', alignItems: 'center' }} size="middle">
            <Typography.Text strong>第二步：在 GitHub 页面输入这个验证码</Typography.Text>
            <Typography.Text
              copyable={{ text: code.userCode }}
              style={{ fontSize: 32, fontFamily: 'ui-monospace,monospace', fontWeight: 700, letterSpacing: 4, color: '#3370ff' }}
            >
              {code.userCode}
            </Typography.Text>
            <Space>
              <Button onClick={copy}>📋 复制验证码</Button>
              <Button type="primary" href={code.url} target="_blank">打开 github.com/login/device</Button>
            </Space>
            <Typography.Text type="secondary">等待你完成授权…</Typography.Text>
          </Space>
        )}
        {notice && <Alert style={{ marginTop: 12 }} type="info" message={notice} showIcon />}
        {err && <Alert style={{ marginTop: 12 }} type="error" message={err} showIcon />}
      </Card>
    </div>
  );
}
