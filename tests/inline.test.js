import {test} from 'node:test';
import assert from 'node:assert/strict';
import {translate} from '../src/translate.js';
import {decode,encode} from '../src/inline.js';
const profile={id:'offline',url:'http://127.0.0.1:8000/v1',model:'fixture'};
const call=()=>translate(['In 2024, Remotion was','slightly profitable',', and in 2025, we grew significantly.'],'zh-CN',false,profile,[[0,1,0]]);
test('模型收到一整段，缺号或重复不缓存；逆序回填并复用整段缓存',async t=>{
  let response;
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {messages}=JSON.parse(options.body);
    assert.match(messages[0].content,/continuous passage/);
    assert.deepEqual(JSON.parse(messages[1].content),['<pre><a i=0>In 2024, Remotion was</a><a i=1> slightly profitable</a><a i=2>, and in 2025, we grew significantly.</a></pre>']);
    return Response.json({choices:[{message:{content:JSON.stringify([response])}}]});
  });
  for(response of ['<a i=0>前</a><a i=2>后</a>','<a i=0>前</a><a i=0>前</a><a i=2>后</a>']) await assert.rejects(call(),/段内标记/);
  response='<pre><a i="2">，2025 年我们大幅增长。</a><a i=1>略有盈利</a><a i=0>2024 年，Remotion</a></pre>';
  const expected=['2024 年，Remotion','略有盈利','，2025 年我们大幅增长。'];
  assert.deepEqual(await call(),expected);
  assert.deepEqual(await call(),expected);
  assert.equal(fetch.mock.callCount(),3);
});
test('原文中的 HTML 特殊字符和伪标签不参与编号解析',()=>{
  const parts=['<a i=1>',' & </a>',' "test"'];
  assert.deepEqual(decode(encode(parts),false),parts);
});
