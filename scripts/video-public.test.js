const test=require('node:test');
const assert=require('node:assert/strict');
const {identify,captions}=require('../public-video');
const {cleanUrl}=require('../video');
const {valid}=require('../video-history');
test('公开作品地址归一化和历史标识，排除用户凭据、非平台和播放列表',()=>{
  for(const url of ['https://www.youtube.com/shorts/jNQXAC9IVRw','https://youtu.be/jNQXAC9IVRw?si=abc','https://youtube.com/watch?v=jNQXAC9IVRw&list=1'])
    assert.equal(cleanUrl(url),'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  for(const url of ['http://vimeo.com/123','https://example.org/','https://127.0.0.1/','https://a@vimeo.com/123',
    'https://youtube.com/playlist?list=a','https://tiktok.com.evil/@a/video/12','https://tiktok.com/@a'])
    assert.equal(identify(url),undefined);
  for(const url of ['https://www.tiktok.com/@scout2015/video/6718335390845095173','https://vimeo.com/123',
    'https://www.youtube.com/watch?v=BaW_jenozKc','https://vm.tiktok.com/abc','https://www.instagram.com/reel/abc/',
    'https://www.xiaohongshu.com/explore/012345678901234567890123','https://www.dailymotion.com/video/abcdef',
    'https://x.com/x/status/123','https://weibo.com/123/aaa']){
    const item=identify(url);
    assert.ok(valid(item.id));
    assert.equal(cleanUrl(item.url),item.url);
  }
});
test('去字幕时间轴、标签和滚动重复行',()=>{
  assert.equal(captions('WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\n<c>你好</c>\n你好\n下一句'),'你好\n下一句');
});
