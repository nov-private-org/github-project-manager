/* ===== 本地项目发布：任选目录 → git init/规范 main → 必要时建 GitHub 仓 → 推送 main/分支/tag ===== */
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Checkbox, Input, Modal, Space, Tag, Typography } from 'antd';
import { api } from '../api';
import { useBoard } from '../store';
import type { LocalProjectInspect, PublishJobEvent, PublishJobResult } from '../types';

export default function PublishProjectModal({ open, onClose, initialPath, onPublished }: {
  open: boolean;
  onClose: () => void;
  initialPath?: string;
  onPublished?: () => void;
}) {
  const { message, modal } = App.useApp();
  const [path, setPath] = useState('');
  const [inspect, setInspect] = useState<LocalProjectInspect | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [owner, setOwner] = useState('');
  const [repoName, setRepoName] = useState('');
  const [priv, setPriv] = useState(true);
  const [description, setDescription] = useState('');
  const [commitMessage, setCommitMessage] = useState('');
  const [branches, setBranches] = useState('');
  const [tags, setTags] = useState('');
  const [ensureGitignore, setEnsureGitignore] = useState(true);
  const [allowRisky, setAllowRisky] = useState(false);
  const [allowRemoteRewrite, setAllowRemoteRewrite] = useState(false);
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState<PublishJobEvent[]>([]);
  const [result, setResult] = useState<PublishJobResult | null>(null);
  const stop = useRef(false);

  async function inspectPath(target?: string) {
    const p = String(target ?? path).trim();
    if (!p) { message.warning('先选择或输入项目目录'); return; }
    setInspecting(true);
    try {
      const d = await api.localProjectInspect(p);
      setInspect(d);
      setPath(d.path);
      setOwner(d.suggestedOwner || d.login || '');
      setRepoName(d.suggestedName || '');
      setAllowRisky(false);
      setAllowRemoteRewrite(false);
    } catch (e) {
      setInspect(null);
      message.error((e as Error).message);
    } finally {
      setInspecting(false);
    }
  }

  useEffect(() => {
    if (!open) { stop.current = true; return; }
    stop.current = false;
    setEvents([]);
    setResult(null);
    if (initialPath) {
      setPath(initialPath);
      void inspectPath(initialPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPath]);

  const pick = async () => {
    try {
      const d = await api.pickDir();
      if (d.path) {
        setPath(d.path);
        await inspectPath(d.path);
      }
    } catch { /* 用户取消 */ }
  };

  const doPublish = async () => {
    if (!inspect) return;
    setRunning(true);
    setEvents([]);
    setResult(null);
    try {
      const r = await api.localProjectPublish({
        path: inspect.path,
        owner: owner.trim() || undefined,
        repoName: repoName.trim() || undefined,
        private: priv,
        description: description.trim() || undefined,
        commitMessage: commitMessage.trim() || undefined,
        branches,
        tags,
        ensureGitignore,
        allowRisky,
        allowRemoteRewrite,
      });
      for (;;) {
        await new Promise(x => setTimeout(x, 900));
        if (stop.current) return;
        const s = await api.localProjectPublishStatus(r.job);
        setEvents(s.events || []);
        if (s.finished) {
          if (s.error) {
            message.error('发布失败：' + s.error);
          } else if (s.result) {
            setResult(s.result);
            message.success('已推送到 GitHub');
            void useBoard.getState().loadRepos();
            onPublished?.();
          }
          break;
        }
      }
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const publish = () => {
    if (!inspect) return;
    const extra = [
      branches.trim() ? `分支：${branches.trim()}` : '',
      tags.trim() ? `tag：${tags.trim()}` : '',
    ].filter(Boolean).join('；');
    modal.confirm({
      title: '确认发布这个本地项目？',
      content: (
        <div style={{ fontSize: 13, lineHeight: 1.8 }}>
          <div>目录：<code>{inspect.path}</code></div>
          <div>目标：<code>{owner.trim() || inspect.login}/{repoName.trim() || inspect.suggestedName}</code>（{priv ? '私有' : '公开'}，默认分支 main）</div>
          <div>会把当前未提交文件一起提交；GitHub 没有仓库会自动创建；远端历史冲突时会中止，绝不 force push。</div>
          {extra && <div>{extra}</div>}
        </div>
      ),
      okText: '开始发布',
      cancelText: '再检查一下',
      onOk: doPublish,
    });
  };

  const canPublish = !!inspect && !inspect.empty && !!repoName.trim() && (!inspect.risky.length || allowRisky) && !running;

  return (
    <Modal title="☁️ 发布本地项目到 GitHub" open={open} onCancel={onClose} footer={null} width={720}
      styles={{ body: { maxHeight: '76vh', overflow: 'auto' } }}>
      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        <Alert
          type="info" showIcon
          message="适用于任意本地项目：没初始化 Git 会自动 init；统一用 main 做默认分支；GitHub 缺仓库会自动创建；可同时创建指定分支和 tag。"
        />
        <div>
          <Typography.Text strong>项目目录</Typography.Text>
          <Space.Compact style={{ width: '100%', marginTop: 6 }}>
            <Input value={path} onChange={e => setPath(e.target.value)} placeholder="~/code/my-project 或绝对路径" />
            <Button onClick={pick}>📂 选择</Button>
            <Button type="primary" loading={inspecting} onClick={() => inspectPath()}>检查</Button>
          </Space.Compact>
        </div>

        {inspect && (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Tag color={inspect.isGit ? 'blue' : 'purple'}>{inspect.isGit ? '已是 Git 仓库' : '未初始化 Git'}</Tag>
              {inspect.branch && <Tag>当前分支 {inspect.branch}</Tag>}
              <Tag color={inspect.dirty ? 'gold' : 'green'}>{inspect.dirty ? `${inspect.dirty} 处未提交` : '工作区干净'}</Tag>
              <Tag>{inspect.fileCount} 个顶层条目</Tag>
              {inspect.remoteRepo && <Tag color="cyan">origin {inspect.remoteRepo.full}</Tag>}
            </div>
            {inspect.remote && !inspect.remoteRepo && (
              <Alert type="warning" showIcon message={`当前 origin 不是 GitHub 地址：${inspect.remote}`} />
            )}
            {inspect.empty && <Alert type="error" showIcon message="这个目录是空的，没有可发布内容" />}
            {inspect.risky.length > 0 && (
              <Alert
                type="warning" showIcon
                message="检测到疑似密钥/凭证文件"
                description={
                  <div>
                    <div>{inspect.risky.slice(0, 8).join('、')}</div>
                    <div style={{ marginTop: 4 }}>默认会阻止「会被提交的」疑似文件。若它们会被 gitignore 排除，或确认其中不含真实密钥，再勾选下方确认；如果密钥曾提交进历史，需要先清理 git 历史。</div>
                  </div>
                }
              />
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label style={{ fontSize: 12, color: '#646a73' }}>
                账号/组织
                <Input style={{ marginTop: 4 }} value={owner} onChange={e => setOwner(e.target.value)} placeholder="默认你的登录名" />
              </label>
              <label style={{ fontSize: 12, color: '#646a73' }}>
                GitHub 仓库名
                <Input style={{ marginTop: 4 }} value={repoName} onChange={e => setRepoName(e.target.value)} placeholder="英文/数字/. _ -" />
              </label>
            </div>
            <label style={{ fontSize: 12, color: '#646a73', display: 'block' }}>
              仓库描述（可选）
              <Input.TextArea style={{ marginTop: 4 }} rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="一句话说明这个项目" />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label style={{ fontSize: 12, color: '#646a73' }}>
                额外分支（逗号分隔，可选）
                <Input style={{ marginTop: 4 }} value={branches} onChange={e => setBranches(e.target.value)} placeholder="develop, release/v1" />
              </label>
              <label style={{ fontSize: 12, color: '#646a73' }}>
                tag（逗号分隔，可选）
                <Input style={{ marginTop: 4 }} value={tags} onChange={e => setTags(e.target.value)} placeholder="v0.1.0" />
              </label>
            </div>
            <label style={{ fontSize: 12, color: '#646a73', display: 'block' }}>
              commit message（可选）
              <Input style={{ marginTop: 4 }} value={commitMessage} onChange={e => setCommitMessage(e.target.value)} placeholder="chore: initial commit (repo-board)" />
            </label>
            <Space direction="vertical" size={4}>
              <Checkbox checked={priv} onChange={e => setPriv(e.target.checked)}>创建为私有仓库（推荐）</Checkbox>
              <Checkbox checked={ensureGitignore} onChange={e => setEnsureGitignore(e.target.checked)}>没有 .gitignore 时自动补基础版（忽略依赖目录和 .env）</Checkbox>
              {inspect.risky.length > 0 && (
                <Checkbox checked={allowRisky} onChange={e => setAllowRisky(e.target.checked)}>我已检查；若疑似文件会被提交，确认其中不含真实密钥/敏感凭证</Checkbox>
              )}
              {inspect.remote && (
                <Checkbox checked={allowRemoteRewrite} onChange={e => setAllowRemoteRewrite(e.target.checked)}>允许改写本地 origin 到目标仓库（原指向不同时必须勾选）</Checkbox>
              )}
            </Space>
            <Button type="primary" block disabled={!canPublish} loading={running} onClick={publish}>
              {running ? '发布中…' : '确认发布到 GitHub'}
            </Button>
          </>
        )}

        {events.length > 0 && (
          <div style={{ background: '#f7f9fc', borderRadius: 8, padding: 8, maxHeight: 190, overflow: 'auto', fontSize: 12 }}>
            {events.map((ev, i) => (
              <div key={i} style={{ color: ev.status === 'fail' ? '#cf222e' : ev.status === 'ok' ? '#1a7f37' : '#9a6700', lineHeight: 1.7 }}>
                {ev.status === 'ok' ? '✓' : ev.status === 'fail' ? '✗' : '▸'} {ev.msg}
              </div>
            ))}
          </div>
        )}
        {result && (
          <Alert
            type="success" showIcon
            message={
              <span>
                发布完成：<Typography.Link href={result.url} target="_blank">{result.repo}</Typography.Link>
                {result.createdRepo ? '（新仓库已创建）' : '（复用已有仓库）'}
              </span>
            }
            description={
              <div style={{ fontSize: 12 }}>
                {!!result.branches?.length && <div>分支：{result.branches.map(x => `${x.name}${x.ok ? '✓' : '✗'}`).join('，')}</div>}
                {!!result.tags?.length && <div>tag：{result.tags.map(x => `${x.name}${x.ok ? '✓' : '✗'}`).join('，')}</div>}
              </div>
            }
          />
        )}
      </Space>
    </Modal>
  );
}
