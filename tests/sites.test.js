import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const read = file => readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const web = ['https://*/*','http://*/*'];

test('默认访问所有 HTTP(S) 网站，本地文件仍需单独授权',()=>{
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(new Set(manifest.host_permissions),new Set(web));
  assert.deepEqual(manifest.optional_host_permissions,['file:///*']);
});

test('网站管理直达扩展详情，开关备用键不请求或撤销站点权限',async t=>{
  const {window}=new JSDOM(read('options.html'));
  const scripts=[],calls=[];
  const chrome={
    runtime:{id:'sample'},tabs:{create:({url})=>url},
    storage:{local:{get:async defaults=>defaults,set:async changes=>assert.equal(changes.fallbackEnabled,!!scripts.length)},onChanged:{addListener(){}}},
    commands:{getAll:async()=>[]},
    permissions:{request:async p=>calls.push(p),remove:async p=>calls.push(p)},
    scripting:{getRegisteredContentScripts:async()=>scripts,
      registerContentScripts:async entries=>scripts.push(...entries),
      unregisterContentScripts:async ({ids})=>{assert.deepEqual(ids,[scripts[0].id]);scripts.pop();}}
  };
  Object.assign(globalThis,{chrome,window,document:window.document,Option:window.Option});
  t.after(()=>{
    window.close();
    for (const key of ['chrome','window','document','Option']) delete globalThis[key];
  });
  await import('../src/options.js');
  assert.equal(document.getElementById('sites').onclick(),'chrome://extensions/?id=sample');
  const box=document.getElementById('fallback');
  assert.equal(box.checked,false);
  box.checked=true; await box.onchange();
  assert.deepEqual(scripts[0].matches,web);
  box.checked=false; await box.onchange();
  assert.equal(scripts.length,0);
  assert.deepEqual(calls,[]);
});
