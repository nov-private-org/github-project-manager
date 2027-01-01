-- Frozen pre-metering cohort. Synthetic row identifiers are NOT gateway request IDs.
INSERT INTO inbox_conversions
  (inspiration_id,request_id,stage,provider,model,channel,outcome,created_at,audit)
SELECT i.id, md5('history:quest:' || q.id)::uuid, '历史任务关联', '', '',
  CASE e.actor WHEN 'system:stream-organize' THEN '自动整理'
               WHEN 'codex:source-review' THEN 'Codex 来源复核'
               WHEN 'gpt dot' THEN '记录署名 gpt dot'
               ELSE '任务关联表' END,
  '已关联任务',coalesce(e.created_at,q.created_at),
  jsonb_build_object('historical',true,'taskId',q.id,'source',CASE WHEN e.id IS NULL THEN 'quest_inspirations' ELSE 'draft_created' END)
FROM quest_inspirations qi
JOIN inspirations i ON i.id=qi.inspiration_id
JOIN quests q ON q.id=qi.quest_id
LEFT JOIN LATERAL (
  SELECT id,actor,created_at FROM quest_events
  WHERE quest_id=q.id AND event_type='draft_created' ORDER BY created_at,id LIMIT 1
) e ON true
WHERE left(i.external_key,3)='om_' AND i.kind NOT IN ('radar','technology')
  AND q.created_at<'2027-01-01T00:00:00+08:00'
ON CONFLICT (inspiration_id,request_id) DO NOTHING;
