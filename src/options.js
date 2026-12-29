import {endpoint,site} from './providers.js';
import {$,store,defaults,channels,showShortcut} from './settings.js';
let editing;
const fields = ['name','model','key','url'];
function closeEditor() {
  editing = null;
  $('editor').hidden = true;
  $('key').value = '';
  $('edit').disabled = $('channel').value === 'google';
  $('note').textContent = '';
}
function template() {
  const deep = $('preset').value === 'deepseek';
  $('name').value = deep ? 'DeepSeek' : '';
  $('url').value = deep ? 'https://api.deepseek.com' : '';
  $('model').value = deep ? 'deepseek-v4-flash' : '';
  $('key').value = '';
}
async function open(edit) {
  closeEditor();
  if (edit) {
    const {profiles} = await store.get(defaults);
    editing = profiles.find(p=>p.id === $('channel').value);
    if (!editing) return;
    for (const field of fields) $(field).value = editing[field];
    $('preset').value = new URL(editing.url).hostname === 'api.deepseek.com' ? 'deepseek' : 'custom';
  } else {
    $('preset').value = 'deepseek'; template();
  }
  $('remove').hidden = !editing;
  $('editor').hidden = false;
  $('name').focus();
}
$('preset').onchange = template;
$('url').oninput = () => { if (editing && $('key').value === editing.key) $('key').value = ''; };
$('add').onclick = () => open(false);
$('edit').onclick = () => open(true);
$('cancel').onclick = closeEditor;
$('editor').onsubmit = async event => {
  event.preventDefault();
  try {
    const profile = Object.fromEntries(fields.map(k=>[k,$(k).value.trim()]));
    profile.url = endpoint(profile.url);
    if (!profile.model || !profile.name) throw Error('请填写渠道名称和模型 ID');
    if (new URL(profile.url).hostname === 'api.deepseek.com' && !profile.key) throw Error('请填写 DeepSeek API Key');
    const old = editing?.id;
    if (!await chrome.permissions.request({origins:[site(profile.url)]})) throw Error('未授权访问此接口，尚未保存');
    const {profiles} = await store.get(defaults);
    if (profiles.some(p=>p.id !== old && p.name === profile.name) || profile.name === 'Google 翻译') throw Error('渠道名称重复');
    profile.id = crypto.randomUUID();
    await store.set({profiles:[...profiles.filter(p=>p.id !== old),profile],channel:profile.id});
    closeEditor(); $('note').textContent = '已保存并选用 '+profile.name;
  } catch (e) { $('note').textContent = e.message; }
};
$('remove').onclick = async () => {
  if (!editing || !confirm('删除该渠道和密钥并切回 Google 翻译？')) return;
  const {profiles} = await store.get(defaults);
  await store.set({profiles:profiles.filter(p=>p.id !== editing.id),channel:'google'});
  closeEditor();
};
const extensionsUrl = () => /Edg\//.test(navigator.userAgent) ? 'edge://extensions/' : 'chrome://extensions/';
$('sites').onclick = () => chrome.tabs.create({url:extensionsUrl()+'?id='+chrome.runtime.id});
$('configure').onclick = () => chrome.tabs.create({url:extensionsUrl()+'shortcuts'});
window.addEventListener('focus',showShortcut);
const fallback = $('fallback');
const origins = ['https://*/*','http://*/*'];
const id = 'page-hotkey';
fallback.onchange = async () => {
  try {
    if (fallback.checked) {
      await chrome.scripting.registerContentScripts([{id,matches:origins,js:['hotkey.js'],runAt:'document_start'}]);
    } else await chrome.scripting.unregisterContentScripts({ids:[id]});
    await store.set({fallbackEnabled:fallback.checked});
    await showShortcut();
    $('feedback').textContent = '已更新，请刷新网页';
  } catch(e) { fallback.checked = !fallback.checked; $('feedback').textContent = e.message; }
};
fallback.checked = !!(await chrome.scripting.getRegisteredContentScripts({ids:[id]})).length;
await channels(()=>{
  $('edit').disabled = $('channel').value === 'google';
  if ($('editor').hidden) $('note').textContent = '当前渠道：'+$('channel').selectedOptions[0].textContent;
});
$('channel').addEventListener('change',closeEditor);
closeEditor(); showShortcut();
