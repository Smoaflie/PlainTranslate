import {translate} from './translate.js';
import {isPdfUrl,pageControl,openPdf,prepareBlock} from './tab.js';
import {site} from './providers.js';

chrome.storage.local.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'});
chrome.runtime.onInstalled.addListener(async () => {
  const id = 'page-hotkey';
  const {fallbackEnabled} = await chrome.storage.local.get({fallbackEnabled:true});
  if (!fallbackEnabled || (await chrome.scripting.getRegisteredContentScripts({ids:[id]})).length) return;
  await chrome.scripting.registerContentScripts([{id,matches:['https://*/*','http://*/*'],js:['hotkey.js'],runAt:'document_start'}]);
});
const recent = new Map();
async function toggle(tab,source) {
  tab ??= (await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0];
  if (tab?.id == null) return;
  if (source === 'fallback') {
    const shortcut = (await chrome.commands.getAll()).find(c=>c.name === 'toggle-page')?.shortcut;
    if (shortcut && shortcut !== 'Alt+A') return;
    if (!(await chrome.storage.local.get({fallbackEnabled:true})).fallbackEnabled) return;
  }
  const last = recent.get(tab.id);
  if (last && last.source !== source && Date.now()-last.time < 350) return;
  recent.set(tab.id,{source,time:Date.now()});
  if (recent.size > 50) recent.delete(recent.keys().next().value);
  try {
    if (tab.url?.startsWith(chrome.runtime.getURL('pdf.html'))) {
      await chrome.runtime.sendMessage({action:'toggle-reader',tabId:tab.id}); return;
    }
    if (isPdfUrl(tab.url)) return await openPdf(tab.url);
    const {target,channel} = await chrome.storage.local.get({target:'zh-CN',channel:'google'});
    const state = await pageControl(tab.id,'page',target,false,channel);
    if (state.pdf) await openPdf(state.url || tab.url);
    await chrome.action.setBadgeText({tabId:tab.id,text:''});
  } catch {
    await chrome.action.setBadgeText({tabId:tab.id,text:'!'}).catch(()=>{});
    await chrome.action.setTitle({tabId:tab.id,title:'素译：此页面无法翻译，请刷新网页或检查站点权限'}).catch(()=>{});
  }
}
chrome.commands.onCommand.addListener((command,tab) => {
  if (command === 'toggle-page') return toggle(tab,'command');
});
async function run(message) {
  const {channel,profiles} = await chrome.storage.local.get({channel:'google',profiles:[]});
  if (message.channel && message.channel !== channel) throw Error('渠道已切换，请重新翻译');
  const profile = profiles.find(p=>p.id === channel);
  if (channel !== 'google' && !profile) throw Error('请重新选择翻译渠道');
  if (profile && !await chrome.permissions.contains({origins:[site(profile.url)]})) throw Error('接口权限已撤销，请在设置中重新保存渠道');
  return translate(message.sourceArray,message.targetLanguage,message.captions === true,profile,message.groups);
}
chrome.runtime.onMessage.addListener((message,sender,respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message.action === 'prepare-block' && sender.tab && sender.frameId === 0 && sender.documentId) {
    prepareBlock(sender,message.ready).then(respond,()=>respond(null)); return true;
  }
  if (message.action === 'toggle-page' && sender.tab && sender.frameId === 0) {
    toggle(sender.tab,'fallback').then(()=>respond(true)); return true;
  }
  if (message.action !== 'translateText') return;
  run(message).then(values => respond({values}), err => respond({error:err.name === 'TypeError' ? '无法连接翻译服务，请检查网络与接口地址' : err.message}));
  return true;
});
