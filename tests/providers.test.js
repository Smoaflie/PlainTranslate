import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {endpoint,site} from '../src/providers.js';
import {translate} from '../src/translate.js';

const profile = {id:'a', model:'model-a', key:'mock-only', url:'https://example.test/v1'};
const reply = content => Response.json({choices:[{message:{content}}]});

test('DeepSeek 和自定义模型地址：规范化、授权范围和安全限制',()=>{
  assert.equal(endpoint('https://api.deepseek.com/'),'https://api.deepseek.com/chat/completions');
  const url = endpoint('http://127.0.0.1:8080/v1/');
  assert.equal(url,'http://127.0.0.1:8080/v1/chat/completions');
  assert.equal(endpoint(url),url);
  assert.equal(site(url),'http://127.0.0.1/*');
  for (const bad of ['http://example.test','https://a:b@example.test','https://example.test/?key=x','file:///x']) {
    assert.throws(()=>endpoint(bad));
  }
});

test('Chat Completions：按渠道和语言隔离缓存，不把密钥放进消息',async t=>{
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,profile.url+'/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer mock-only');
    assert.equal(options.redirect,'error');
    assert.equal(options.method,'POST');
    assert.ok(!options.body.includes('mock-only'));
    const {model,stream,messages}=JSON.parse(options.body);
    assert.equal(stream,false);
    assert.deepEqual(JSON.parse(messages[1].content),['Hello']);
    calls.push(model);
    return reply('```json\n["译文'+calls.length+'"]\n```');
  });
  const run = (p,lang='zh-CN')=>translate(['Hello','Hello'],lang,false,p);
  assert.deepEqual(await run(profile),['译文1','译文1']);
  assert.deepEqual(await run(profile),['译文1','译文1']);
  assert.deepEqual(await run({...profile,id:'b',model:'model-b'}),['译文2','译文2']);
  assert.deepEqual(await run(profile,'ja'),['译文3','译文3']);
  assert.deepEqual(calls,['model-a','model-b','model-a']);
});

test('模型鉴权失败、JSON 损坏、行数错误不改用其他渠道或缓存错误结果',async t=>{
  const responses=[new Response('denied',{status:401}),reply('broken'),reply('["一"]'),reply('["一","二"]')];
  const urls=[];
  t.mock.method(globalThis,'fetch',async url=>{urls.push(url);return responses.shift();});
  const run=()=>translate(['One','Two'],'zh-CN',true,profile);
  await assert.rejects(run(),/401/);
  await assert.rejects(run(),/JSON/);
  await assert.rejects(run(),/数量/);
  assert.deepEqual(await run(),['一','二']);
  assert.deepEqual(urls,Array(4).fill(profile.url+'/chat/completions'));
});

test('设置页：切换渠道时关闭旧编辑器、清除密钥并更新提示',async t=>{
  const {window}=new JSDOM(readFileSync(new URL('../src/options.html',import.meta.url),'utf8'));
  const $=id=>window.document.getElementById(id);
  const data={profiles:[{...profile,name:'模型甲'},{...profile,id:'b',name:'模型乙'}],channel:'a'};
  let listener,update;
  const chrome={
    storage:{local:{get:async()=>structuredClone(data),set:async change=>{
      Object.assign(data,change); update=listener(change,'local');
    }},onChanged:{addListener:fn=>{listener=fn;}}},
    commands:{getAll:async()=>[{name:'toggle-page',shortcut:'Alt+A'}]},
    scripting:{getRegisteredContentScripts:async()=>[]}
  };
  Object.assign(globalThis,{chrome,window,document:window.document,Option:window.Option});
  t.after(()=>{
    window.close();
    for (const key of ['chrome','window','document','Option']) delete globalThis[key];
  });
  await import('../src/options.js');
  assert.equal($('shortcut').textContent,'Alt+A');
  await $('edit').onclick();
  assert.equal($('key').value,profile.key);
  $('note').textContent='已保存并选用 模型甲';
  $('channel').value='b';
  $('channel').dispatchEvent(new window.Event('change'));
  await update;
  assert.equal(data.channel,'b');
  assert.equal($('editor').hidden,true);
  assert.equal($('key').value,'');
  assert.equal($('note').textContent,'当前渠道：模型乙');
});
