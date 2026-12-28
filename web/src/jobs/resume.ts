// Read just the document body in memory. Never follow embedded relationships.
export async function readResume(file: File) {
  if (file.size > 5 * 1024 * 1024) throw Error('请使用 5 MB 以内的文件。');
  if (/\.(txt|md)$/i.test(file.name)) return (await file.text()).trim();
  if (!/\.docx$/i.test(file.name)) throw Error('支持 DOCX、TXT 和 Markdown。PDF 请复制正文粘贴。');
  const data = new DataView(await file.arrayBuffer());
  const u32 = (at: number) => data.getUint32(at, true),
    u16 = (at: number) => data.getUint16(at, true);
  let e = data.byteLength - 22;
  for (; e >= Math.max(0, data.byteLength - 65557); e--) if (u32(e) === 0x06054b50) break;
  if (e < 0 || u32(e) !== 0x06054b50) throw Error('无法读取 Word 文件，请粘贴正文。');
  let at = u32(e + 16);
  for (let i = 0; i < u16(e + 10) && u32(at) === 0x02014b50; i++) {
    const len = u16(at + 28);
    const path = new TextDecoder().decode(new Uint8Array(data.buffer, at + 46, len));
    if (path === 'word/document.xml') {
      const start = u32(at + 42);
      const offset = start + 30 + u16(start + 26) + u16(start + 28);
      const body = file.slice(offset, offset + u32(at + 20));
      const raw =
        u16(at + 10) === 0 ? body.stream() : body.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const reader = raw.getReader(),
        decoder = new TextDecoder();
      let size = 0,
        xml = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 5 * 1024 * 1024) {
          await reader.cancel();
          throw Error('文档过大，请粘贴正文。');
        }
        xml += decoder.decode(value, { stream: true });
      }
      if (/<!DOCTYPE/i.test(xml)) break;
      const doc = new DOMParser().parseFromString(xml + decoder.decode(), 'application/xml');
      return Array.from(doc.getElementsByTagNameNS('*', 'p'), (p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join(''),
      )
        .join('\n')
        .trim();
    }
    at += 46 + len + u16(at + 30) + u16(at + 32);
  }
  throw Error('请复制简历文字粘贴到输入框。');
}
