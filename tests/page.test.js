import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
async function until(check) {
  for (let i=0; i<100; i++) {
    if (check()) return;
    await delay(20);
  }
  assert.fail('Timed out: '+check);
}
function fixture(html,send) {
  const {window:w} = new JSDOM(html,{runScripts:'outside-only'});
  w.IntersectionObserver = class {
    constructor(callback) { this.callback=callback; }
    observe(target) { this.callback([{target,isIntersecting:true}]); }
    disconnect() {} unobserve() {}
  };
  w.chrome = {runtime:{sendMessage:send}};
  for (const script of ['bridge','page','captions','control']) w.eval(readFileSync(`src/${script}.js`,'utf8'));
  return w;
}
test('Alt+A 直接翻译再恢复，沿用目标语言并跳过 PDF',async t=>{
  const manifest=JSON.parse(readFileSync('src/manifest.json','utf8'));
  assert.equal(manifest.commands['toggle-page'].suggested_key.default,'Alt+A');
  assert.ok(manifest.permissions.includes('storage'));
  const w=fixture('<p>Hello</p>',async ({targetLanguage})=>({values:[targetLanguage+' translated']}));
  t.after(()=>{ w.close(); delete globalThis.chrome; });
  const tab={id:17,url:'https://example.org/'};
  let press, injections=0, opened, source;
  let install, listener, registered, shortcut='', enabled=true;
  globalThis.chrome={
    runtime:{getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener(fn){listener=fn;}},onInstalled:{addListener(fn){install=fn;}}},
    commands:{getAll:async()=>[{name:'toggle-page',shortcut}],onCommand:{addListener(fn){ press=fn; }}},
    storage:{local:{get:async defaults=>({...defaults,target:'ja',fallbackEnabled:enabled})},session:{set:async value=>{source=value;}}},
    tabs:{create:async ({url})=>{opened=url;},query:async()=>[tab]},
    action:{setBadgeText:async ({text})=>assert.equal(text,'')},
    scripting:{getRegisteredContentScripts:async()=>registered || [],registerContentScripts:async entries=>{registered=entries;},async executeScript({target,files,func,args}){
      assert.equal(target.tabId,17);
      if (files) {
        injections++;
        for (const f of files) w.eval(readFileSync(`src/${f}`,'utf8'));
        return [{documentId:'current'}];
      }
      assert.deepEqual(target.documentIds,['current']);
      return [{result:w.eval(`(${func})`)(...args)}];
    }}
  };
  await import('../src/worker.js');
  await install();
  assert.deepEqual(registered,[{id:'page-hotkey',matches:['https://*/*','http://*/*'],js:['hotkey.js'],runAt:'document_start'}]);
  registered=null; enabled=false; await install(); assert.equal(registered,null);
  enabled=true;
  await press('toggle-page',{...tab,url:'https://example.org/a.pdf#page=2'});
  assert.equal(injections,0);
  await press('toggle-page',tab); await delay(110);
  assert.equal(w.document.body.textContent,'ja translated');
  await press('toggle-page',tab);
  assert.equal(w.document.body.textContent,'Hello');
  assert.equal(injections,2);
  const fallback=()=>new Promise(resolve=>listener({action:'toggle-page'},{tab:{...tab,id:17},frameId:0,id:chrome.runtime.id},resolve));
  await fallback(); assert.equal(injections,2);
  await delay(380); shortcut='Ctrl+Q'; await fallback(); assert.equal(injections,2);
  shortcut=''; await fallback(); await delay(110); assert.equal(injections,3);
  assert.equal(w.document.body.textContent,'ja translated');
});
test('原位翻译、事件不丢、跳过编辑区、动态替换后恢复最近原文', async t => {
  const w = fixture('<a> Hello </a><code>skip</code><span contenteditable>draft</span><p translate="no">omit</p>',
    async ({sourceArray})=>({values:sourceArray.map(s=>'译'+s)}));
  t.after(()=>w.close());
  const link=w.document.querySelector('a'), node=link.firstChild;
  let clicks=0; link.addEventListener('click',()=>clicks++);
  w.plainControl('page','zh-CN'); await delay(110);
  assert.equal(w.document.body.textContent,' 译Hello skipdraftomit');
  node.data='New'; await delay(110);
  assert.equal(link.textContent,'译New'); link.click(); assert.equal(clicks,1);
  w.plainControl('page','zh-CN'); assert.equal(link.firstChild,node); assert.equal(node.data,'New');
});
test('关闭后在途请求不能写回',async t=>{
  let resolve;
  const w=fixture('<p>Before</p>',()=>new Promise(r=>resolve=r)); t.after(()=>w.close());
  w.plainControl('page','en'); await delay(90); w.plainControl('page','en');
  resolve({values:['After']}); await delay(1); assert.equal(w.document.body.textContent,'Before');
});
test('原生字幕跳转丢弃旧请求，停止后恢复原轨',async t=>{
  const pending=[];
  const w=fixture('<video></video>',()=>new Promise(r=>pending.push(r))); t.after(()=>w.close());
  const track=Object.assign(new w.EventTarget(),{kind:'subtitles',mode:'disabled',activeCues:[{text:'A'}]});
  const video=w.document.querySelector('video');
  Object.defineProperties(video,{clientWidth:{value:700},clientHeight:{value:450},textTracks:{value:[track]}});
  let overlay;
  const attach=w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow=function(o){overlay=attach.call(this,o);return overlay;};
  w.plainControl('captions','zh-CN'); assert.equal(track.mode,'showing');
  track.activeCues[0].text='B'; track.dispatchEvent(new w.Event('cuechange'));
  assert.equal(pending.length,2,'cuechange 不等轮询');
  pending[1]({values:['乙']}); pending[0]({values:['甲']}); await delay(210);
  assert.equal(overlay.textContent,'乙'); assert.ok(overlay.host.isConnected);
  track.activeCues=[]; await delay(210); assert.ok(!overlay.host.isConnected);
  w.plainControl('captions','zh-CN'); assert.equal(track.mode,'disabled');
});
test('Remotion：同段链接前后按 DOM 顺序送译，切回时保留同一链接',async t=>{
  const calls=[];
  const w=fixture('<p>In 2024, Remotion was <a href="/report">slightly profitable</a>, and in 2025, we grew significantly.</p>',async msg=>{
    calls.push(JSON.parse(JSON.stringify(msg)));
    return {values:['2024 年，Remotion','略有盈利','，2025 年我们大幅增长。']};
  });
  t.after(()=>w.close());
  const p=w.document.querySelector('p'), a=p.querySelector('a'), original=p.innerHTML;
  const session=w.plainPage.start('zh-CN');
  await until(()=>a.textContent==='略有盈利');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].sourceArray,['In 2024, Remotion was','slightly profitable',', and in 2025, we grew significantly.']);
  assert.deepEqual(calls[0].groups,[[0,1,0]]);
  assert.equal(p.textContent,'2024 年，Remotion 略有盈利，2025 年我们大幅增长。');
  session.stop(); assert.equal(p.innerHTML,original); assert.equal(p.querySelector('a'),a);
});

test('待译段尾每段一圈，跨批次保留，失败或取消后移除', async t=>{
  const requests=[];
  const html='<p>'+Array.from({length:25},(_,i)=>`<em>Word${i}</em>`).join('')+'</p><p>Last</p>';
  const w=fixture(html,({sourceArray})=>new Promise(resolve=>requests.push({sourceArray,resolve})));
  t.after(()=>w.close());
  const rings=()=>w.document.querySelectorAll('p > .plain-pending:last-child').length;
  const session=w.plainPage.start('zh-CN');
  assert.equal(rings(),2);
  await until(()=>requests.length===1);
  assert.equal(requests[0].sourceArray.length,24);
  requests[0].resolve({values:requests[0].sourceArray.map(s=>'译'+s)});
  await until(()=>requests.length===2);
  assert.equal(rings(),2);
  requests[1].resolve({error:'模拟失败'});
  await delay(20);
  assert.equal(rings(),0);
  session.stop();
  const again=w.plainPage.start('zh-CN');
  assert.equal(rings(),2);
  again.stop();
  assert.equal(rings(),0);
});

test('单块只发送悬停段的行内文字，保留链接、嵌套块和相邻段', async t=>{
  const calls=[];
  const w=fixture('<div>Hello <a>there</a><code>skip</code><p>Nested</p></div><p>Next</p>',async msg=>{
    calls.push(msg); return {values:msg.sourceArray.map(s=>'译'+s)};
  });
  t.after(()=>w.close());
  const doc=w.document, link=doc.querySelector('a');
  const tap=el=>w.plainControl('block','ja','custom',el);
  tap(doc.querySelector('code'));
  assert.equal(tap(link).page,null);
  assert.equal(doc.querySelectorAll('div > .plain-pending').length,1);
  await until(()=>link.textContent==='译there');
  assert.equal(doc.body.textContent,'译Hello 译thereskipNestedNext');
  assert.equal(calls.length,1);
  assert.deepEqual([...calls[0].sourceArray],['Hello','there']);
  assert.equal(calls[0].targetLanguage,'ja'); assert.equal(calls[0].channel,'custom');
  tap(link);
  assert.equal(doc.querySelector('a'),link);
  assert.equal(doc.body.textContent,'Hello thereskipNestedNext');
});

test('单块取消后再次触发，旧响应不能写回或移除新圆环', async t=>{
  const requests=[];
  const w=fixture('<p>Before</p><p>Next</p>',()=>new Promise(resolve=>requests.push(resolve)));
  t.after(()=>w.close());
  const p=w.document.querySelector('p');
  const tap=()=>w.plainControl('block','ja','custom',p);
  tap(); await until(()=>requests.length===1); tap();
  assert.equal(p.querySelector('.plain-pending'),null);
  tap(); requests[0]({values:['Stale']});
  await until(()=>requests.length===2);
  assert.equal(p.textContent,'Before'); assert.ok(p.querySelector('.plain-pending'));
  requests[1]({values:['After']}); await until(()=>p.textContent==='After');
  tap(); assert.equal(w.document.body.textContent,'BeforeNext');
});

test('单块切到整页不重复翻译，整页中的单块恢复不被重扫，关闭后还原所有段', async t=>{
  const w=fixture('<p>One</p><p>Two</p>',async ({sourceArray})=>({values:sourceArray.map(s=>'译'+s)}));
  t.after(()=>w.close());
  const [a,b]=w.document.querySelectorAll('p');
  const tap=()=>w.plainControl('block','zh-CN','google',a);
  const all=()=>w.plainControl('page','zh-CN');
  tap(); await until(()=>a.textContent==='译One');
  all(); await until(()=>b.textContent==='译Two');
  assert.equal(a.textContent,'译One'); tap();
  b.firstChild.data='New'; await until(()=>b.textContent==='译New');
  assert.equal(a.textContent,'One');
  tap(); await until(()=>a.textContent==='译One');
  all(); assert.equal(w.document.body.textContent,'OneNew');
});

test('相邻行内元素间的空白独立成节点时，仍保留词间分隔',async t=>{
  const calls=[];
  const w=fixture('<p><em>In</em> <a>2024</a>, <b>Remotion</b></p>',async msg=>{
    calls.push(JSON.parse(JSON.stringify(msg))); return {values:['在','2024','，','Remotion']};
  });
  t.after(()=>w.close());
  const session=w.plainPage.start('zh-CN');
  await until(()=>w.document.querySelector('em').textContent==='在');
  assert.deepEqual(calls[0].groups,[[0,1,0,1]]);
  assert.deepEqual(calls[0].sourceArray,['In','2024',',','Remotion']);
  session.stop();
});
test('播放器换轨时立即切换字幕来源，解绑旧轨，停止后不改动手选轨',t=>{
  const calls=[];
  const w=fixture('<video></video>',async msg=>{calls.push(...msg.sourceArray);return {values:['译']};});
  t.after(()=>w.close());
  const [a,b]=['A','B'].map(text=>Object.assign(new w.EventTarget(),{kind:'subtitles',mode:'disabled',activeCues:[{text}]}));
  const tracks=Object.assign(new w.EventTarget(),{0:a,1:b,length:2});
  Object.defineProperties(w.document.querySelector('video'),{clientWidth:{value:600},clientHeight:{value:360},textTracks:{value:tracks}});
  w.plainControl('captions','zh-CN');
  b.mode='showing'; tracks.dispatchEvent(new w.Event('change'));
  assert.deepEqual(calls,['A','B']); assert.equal(a.mode,'disabled');
  b.activeCues[0].text='C'; a.dispatchEvent(new w.Event('cuechange')); assert.equal(calls.length,2);
  b.dispatchEvent(new w.Event('cuechange')); assert.deepEqual(calls,['A','B','C']);
  w.plainControl('captions','zh-CN'); assert.equal(b.mode,'showing');
});
