'use strict';
// A placeholder is not a transcript. Do not confuse an archive summary with the original text.
const trim = value => typeof value === 'string' ? value.trim() : '';
const noSpeech=value=>/^[（(]?(?:该视频)?未识别到语音内容[，,]可能是纯音乐或无人声画面[）)]?[。.]?$/.test(trim(value));
function usableText(value) {
  return !!trim(value) && !noSpeech(value);
}
const hasTranscript = row => usableText(row?.text);
const hasSummary = row => usableText(row?.summary) && trim(row.summary)!==trim(row?.text) && trim(row.summary)!==trim(row?.item?.title||row?.title);
const isComplete = row => hasTranscript(row) && hasSummary(row) && !!trim(row?.saved);
// The upstream media table also contains titles and transcript-only records. Explicitly
// reject a summary field that merely repeats one of those values, and never synthesize it.
function mediaEvidence(row) {
  const text=trim(row?.text), summary=trim(row?.summary), title=trim(row?.title);
  const transcript_available=usableText(text);
  const summary_available=usableText(summary) && summary!==title && summary!==text;
  return {transcript_available,summary_available,summary:summary_available?summary:'',transcript:transcript_available?text:''};
}
module.exports={usableText,noSpeech,hasTranscript,hasSummary,isComplete,mediaEvidence};
