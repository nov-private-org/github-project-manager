import type { VideoSummary } from '../v2';
import './VideoSummaries.css';

export default function VideoSummaries({ notes }: { notes?: VideoSummary[] }) {
  return notes?.filter(note => !!note.summary).map((note, i) => {
    const [lead, ...items] = note.summary.split(/\n\n(?=\d+\. )/);
    return <article className="inbox-note" key={note.url || i}>
      <header>
        <strong>{note.origin === 'vt-extract' ? '视频转文字原文提要' : note.origin === 'local-cpu' ? '离线视频摘要' : note.origin === 'codex-session' ? 'Codex 会话摘要' : '视频摘要'}</strong>
        {note.videoId && <a href={'/video#archive/note/' + encodeURIComponent(note.videoId)}>对照转写原文 →</a>}
      </header>
      {note.title && note.title !== note.videoId && <h4>{note.title.split('#')[0].trim() || note.title}</h4>}
      <p>{lead}</p>
      {items.length > 0 && <ol>{items.map((point, n) =>
        <li key={n}>{point.replace(/^\d+\. /, '')}</li>)}</ol>}
    </article>;
  });
}
