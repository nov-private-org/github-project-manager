// Adapted from yeeqzhang/xhs-writer@5926454 app.js (MIT, /assets/licenses/xhs-writer.txt).
// Keep platform format warnings separate from factual review.
export function characterCount(value:string) {
  if ("Segmenter" in Intl) {
    return [...new Intl.Segmenter("zh-CN", { granularity: "grapheme" }).segment(value)].length;
  }
  return Array.from(value).length;
}


type Check={level:'ok'|'warning'|'error';title:string;detail:string};
function addCheck(items:Check[],level:Check['level'],title:string,detail:string){
  items.push({level,title,detail});
}

export function analyzeDraft(text:string,xhs:boolean,hasCover:boolean,fields?:{title:string;body:string}){
  const [first,...lines]=text.trim().split('\n');
  const title=fields?fields.title.trim():xhs?first.trim():'';
  const body=fields?fields.body.trim():xhs?lines.join('\n').trim():text.trim();
  const currentLimits={title:20,body:1000};
  const items:Check[]=[];
  const bodyCount = characterCount(body);
  const titleCount = characterCount(title);
  const paragraphs = body.split(/\n+/).filter(Boolean);
  const sentences = body.split(/[。！？!?]/).filter((sentence) => sentence.trim());
  const tags = body.match(/#[^\s#]+/g) || [];
  const longParagraphs = paragraphs.filter((paragraph) => characterCount(paragraph) > 120);
  const longSentences = sentences.filter((sentence) => characterCount(sentence) > 60);
  const repeatedPunctuation = body.match(/([!！?？。,.，])\1+/g) || [];

  if(xhs) addCheck(items, title ? "ok" : "error", "标题", title ? `${titleCount} 字，标题已填写` : "还没有标题");
  if(xhs) addCheck(
    items,
    body ? (bodyCount <= currentLimits.body ? "ok" : "error") : "error",
    "正文长度",
    body ? `${bodyCount} / ${currentLimits.body} 字` : "还没有正文",
  );
  if(xhs) addCheck(
    items,
    titleCount <= currentLimits.title ? "ok" : "error",
    "标题长度",
    titleCount <= currentLimits.title ? `没有超过 ${currentLimits.title} 字` : `超过上限 ${titleCount - currentLimits.title} 字`,
  );
  addCheck(
    items,
    longParagraphs.length ? "warning" : "ok",
    "段落节奏",
    longParagraphs.length ? `${longParagraphs.length} 个段落超过 120 字，手机上可能显得拥挤` : "段落长度适合手机阅读",
  );
  addCheck(
    items,
    longSentences.length ? "warning" : "ok",
    "句子长度",
    longSentences.length ? `${longSentences.length} 个句子超过 60 字，可以考虑断句` : "句子长度清楚",
  );
  addCheck(
    items,
    repeatedPunctuation.length ? "warning" : "ok",
    "标点",
    repeatedPunctuation.length ? `发现 ${repeatedPunctuation.length} 处连续标点` : "没有发现连续标点",
  );
  addCheck(
    items,
    tags.length > 10 ? "warning" : "ok",
    "话题数量",
    tags.length > 10 ? `${tags.length} 个话题略多，建议保留最相关的` : `${tags.length} 个话题`,
  );
  if(xhs&&!hasCover)addCheck(items,'warning','封面','尚未配图，可在核验时安排');
  return {title,body,titleCount,bodyCount,issues:items.filter(i=>i.level!=='ok')};
}
