import {isPdfUrl,pageControl,openPdf} from './tab.js';
import {$,channels,showShortcut} from './settings.js';
let tab, isPDF, state = {}, connected = false;
$('settings').onclick = () => chrome.runtime.openOptionsPage();
showShortcut();
await channels(paint);
$('channel').addEventListener('change',paint);
function paint() {
  for (const key of ['page','captions']) {
    const el = $(key), on = state[key], same = on?.lang === language.value && on.channel === $('channel').value;
    el.disabled = !connected || isPDF;
    el.querySelector('span').textContent = same ? (key === 'page' ? '恢复原文' : '关闭字幕翻译') :
      (on ? '重新翻译' : '翻译') + (key === 'page' ? '网页' : '视频字幕');
  }
  $('pdf').classList.toggle('primary',!!isPDF);
  $('page').classList.toggle('primary',!isPDF);
  $('pdf').querySelector('span').textContent = isPDF ? '翻译当前 PDF' : '翻译 PDF';
  $('status').classList.toggle('busy',!!state.page?.busy);
  $('status').textContent = state.page?.error || state.captions?.error || state.captions?.info ||
    (state.page?.busy ? '正在翻译，可关闭此窗口' : '');
}
async function invoke(key) {
  try {
    state = await pageControl(tab.id,key,language.value,connected,$('channel').value);
    isPDF ||= state.pdf; connected = true; paint();
  } catch {
    connected = false; paint();
    if (!isPDF) $('status').textContent = '此页不允许脚本运行，请在普通网页使用';
  }
}
for (const key of ['page','captions']) $(key).onclick = () => invoke(key);
language.addEventListener('change',paint);
$('pdf').onclick = async () => {
  const url = isPDF ? state.url || tab.url : '';
  $('pdf').disabled = true;
  try { await openPdf(url); }
  catch (e) { $('status').textContent = e.message; }
  finally { $('pdf').disabled = false; }
};
chrome.tabs.query({currentWindow:true,active:true}).then(async ([current]) => {
  tab = current;
  isPDF = isPdfUrl(tab.url);
  if (isPDF) return paint();
  await invoke();
  setInterval(() => { if (connected && (state.page || state.captions)) invoke(); },700);
});
