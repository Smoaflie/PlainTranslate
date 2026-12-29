import {getDocument,GlobalWorkerOptions,OPS} from './vendor/pdf.mjs';
import {layout,overlay} from './layout.js';
import {structure,batches} from './paragraphs.js';
import {$,channels} from './settings.js';
GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs');
const path = name => chrome.runtime.getURL(`vendor/${name}/`);
const textOps = new Set([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText]);
const view = $('view'), pagesRoot = $('pages');
let task, doc, observer, serial = 0, lastTranslationView = 'both';
function report(message,busy=false) {
  $('message').textContent = message;
  $('message').classList.toggle('busy',busy);
}
function release(article) {
  if (!article.visible && !article.rendering) {
    for (const pane of article.children) pane.replaceChildren();
    article.ready = false;
  }
}
async function render(article,token) {
  if (article.rendering || token !== serial) return;
  article.rendering = true;
  const valid = () => token === serial && article.visible;
  const note = document.createElement('small'), canvas = document.createElement('canvas');
  const lang = language.value, channel = $('channel').value;
  const progress = text => { note.textContent=text; note.className=text?'busy':''; };
  const [left,right] = article.children;
  left.replaceChildren(canvas);
  right.replaceChildren();
  (view.value === 'original' ? left : right).append(note);
  progress('正在渲染');
  let page;
  try {
    page = await doc.getPage(+article.dataset.number);
    if (!valid()) return;
    const initial = page.getViewport({scale:1});
    const viewport = page.getViewport({scale:Math.min(1800/initial.width,2600/initial.height)});
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    article.style.setProperty('--ratio',`${canvas.width}/${canvas.height}`);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    progress('');
    if (!valid() || view.value === 'original') return;
    right.append(note);
    progress('正在提取文字');
    const retained = [];
    const [content,tree] = await Promise.all([
      page.getTextContent({includeMarkedContent:true}),page.getStructTree().catch(()=>null)
    ]);
    const lines = layout(content,viewport,retained,structure(tree));
    if (!valid() || view.value === 'original') return;
    if (!lines.length) {
      const copy = canvas.cloneNode();
      copy.getContext('2d').drawImage(canvas,0,0);
      right.prepend(copy); progress('');
      note.textContent='本页没有可翻译的文字，已保留原页'; article.ready = true; return;
    }
    const values = [];
    for (const {texts,groups} of batches(lines)) {
      if (!valid() || view.value === 'original') return;
      progress(`第 ${article.dataset.number} 页 · 正在翻译 ${values.length}/${lines.length}`);
      values.push(...await backgroundTranslateText(lang,texts,false,channel,groups));
    }
    if (!valid()) return;
    progress('正在排版');
    const background = canvas.cloneNode();
    await page.render({canvasContext:background.getContext('2d',{willReadFrequently:true}),viewport,
      operationsFilter:(index,list)=>!textOps.has(list.fnArray[index])}).promise;
    if (!valid()) return;
    const text = overlay(background,canvas,lines,values,retained);
    right.replaceChildren(background,text);
    article.ready = true;
    progress('');
  } catch (e) {
    if (!valid()) return;
    progress(''); note.textContent = e.message;
    const retry = document.createElement('button'); retry.textContent = '重试本页';
    retry.onclick = () => render(article,token); note.append(retry);
  } finally {
    article.rendering = false;
    release(article);
    page?.cleanup();
  }
}
function display() {
  if (!doc) return;
  const token = ++serial;
  observer?.disconnect();
  view.hidden = false;
  pagesRoot.dataset.view = view.value;
  $('start').hidden = true; report('');
  const sizes = Array.from(pagesRoot.children,a=>a.style.getPropertyValue('--ratio'));
  const pages = document.createDocumentFragment();
  observer = new IntersectionObserver(entries => {
    if (token !== serial) return;
    for (const {target,isIntersecting} of entries) {
      target.visible = isIntersecting;
      if (isIntersecting) render(target,token);
      else release(target);
    }
  },{rootMargin:'280px'});
  for (let number=1;number<=doc.numPages;number++) {
    const article = document.createElement('article'); article.dataset.number = number;
    article.style.setProperty('--ratio',sizes[number-1] || '1/1.414');
    for (const name of ['original','translated']) {
      const pane = document.createElement('div'); pane.className = name;
      pane.setAttribute('role','group');
      pane.setAttribute('aria-label',`第 ${number} 页 · ${name === 'original' ? '原文' : '译文'}`);
      article.append(pane);
    }
    pages.append(article); observer.observe(article);
  }
  $('pages').replaceChildren(pages);
}

async function load(read) {
  const token = ++serial;
  observer?.disconnect();
  doc = null; view.value = lastTranslationView = 'both';
  view.hidden = $('start').hidden = true;
  $('pages').replaceChildren();
  report('正在打开 PDF',true);
  try {
    await task?.destroy();
    if (token !== serial) return;
    const data = await read();
    if (token !== serial) return;
    task = getDocument({data,cMapUrl:path('cmaps'),cMapPacked:true,standardFontDataUrl:path('standard_fonts'),
      wasmUrl:path('wasm'),iccUrl:path('iccs'),isEvalSupported:false});
    const loaded = await task.promise;
    if (token !== serial) return;
    doc = loaded; display();
  } catch (e) {
    if (token !== serial) return;
    $('start').hidden = false;
    report(e.name === 'PasswordException' ? '请先解密 PDF。' : '无法打开文件：'+e.message+'。可下载后选择本地 PDF。');
  }
}
async function remote(input,automatic) {
  try {
    const url = new URL(input);
    const local = url.protocol === 'file:';
    if ((!local && !/^https?:$/.test(url.protocol)) || url.username || url.password) throw Error('请输入 HTTP(S) 直链');
    const origins = [local ? 'file:///*' : `${url.protocol}//${url.hostname}/*`];
    if (!automatic && !await chrome.permissions.request({origins})) throw Error('未获得文件访问权限');
    await load(async () => {
      let response;
      try {
        response = await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
      } catch (e) {
        if (local) throw Error('请启用扩展的文件网址访问权限或直接选择本地文件');
        if (automatic && !await chrome.permissions.contains({origins})) throw Error('请点击「打开并翻译」授权该站点');
        throw e;
      }
      if (!response.ok) throw Error('HTTP '+response.status);
      return response.arrayBuffer();
    });
  } catch(e) { report(e.message); }
}
$('open').onclick = $('choose').onclick = () => $('file').click();
$('file').onchange = () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) load(()=>file.arrayBuffer());
};
$('remote').onsubmit = event => { event.preventDefault(); remote($('url').value,false); };
function translateAgain() { display(); }
function changeView() {
  const top = document.querySelector('header').getBoundingClientRect().bottom;
  const anchor = Array.from(pagesRoot.children).find(a=>a.getBoundingClientRect().bottom>top);
  const rect = anchor?.getBoundingClientRect();
  pagesRoot.dataset.view = view.value;
  if (rect?.height) {
    const next = anchor.getBoundingClientRect();
    scrollBy(0,next.top-top+(top-rect.top)*next.height/rect.height);
  }
  if (view.value === 'original') return;
  lastTranslationView = view.value;
  for (const article of pagesRoot.children) {
    if (article.visible && !article.ready) render(article,serial);
  }
}
function toggle() {
  view.value = view.value === 'original' ? lastTranslationView : 'original';
  changeView();
}
view.onchange = changeView;
language.addEventListener('change',translateAgain);
const tab = await chrome.tabs.getCurrent();
chrome.runtime.onMessage.addListener((message,sender,reply) => {
  if (message.action === 'toggle-reader' && message.tabId === tab?.id && sender.id === chrome.runtime.id) {
    if (doc) toggle();
    reply(true);
  }
});
await channels(translateAgain);
const id = location.hash.slice(1);
if (/^pdf-[a-f0-9-]{36}$/.test(id)) {
  history.replaceState(null,'',location.pathname);
  const source = (await chrome.storage.session.get(id))[id];
  await chrome.storage.session.remove(id);
  if (source && Date.now()-source.time < 120000) {
    $('url').value = source.url;
    await remote(source.url,true);
  } else report('来源已过期，请重新打开 PDF');
}
