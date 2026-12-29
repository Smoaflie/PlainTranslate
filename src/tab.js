const files = ['bridge.js','page.js','captions.js','control.js'];
export async function prepareBlock(sender,ready) {
  if (!ready) {
    const target = {tabId:sender.tab.id,documentIds:[sender.documentId]};
    await chrome.scripting.executeScript({target,files});
  }
  return chrome.storage.local.get({target:'zh-CN',channel:'google'});
}
export const isPdfUrl = url => /^(?:https?|file):/i.test(url || '') && /\.pdf$/i.test(new URL(url).pathname);
export async function openPdf(url) {
  let hash = '';
  if (url && /^(?:https?|file):/i.test(url)) {
    const id = 'pdf-'+crypto.randomUUID();
    await chrome.storage.session.set({[id]:{url,time:Date.now()}});
    hash = '#'+id;
  }
  return chrome.tabs.create({url:chrome.runtime.getURL('pdf.html')+hash});
}
export async function pageControl(tabId,key,lang,connected=false,channel='google') {
  const target = {tabId};
  if (!connected) {
    const [frame] = await chrome.scripting.executeScript({target,files});
    if (frame.documentId) target.documentIds = [frame.documentId];
  }
  const [frame] = await chrome.scripting.executeScript({
    target,args:[key || '',lang,channel],
    func:(k,l,c) => {
      if (document.contentType === 'application/pdf') return {pdf:true,url:location.href};
      const embedded = document.querySelector('embed[type="application/pdf"],object[type="application/pdf"],iframe[src*=".pdf" i]');
      const url = embedded?.src || embedded?.data;
      if (url && /^https?:/.test(url) && !document.body.innerText.trim()) return {pdf:true,url};
      return globalThis.plainControl(k,l,c);
    }
  });
  if (!frame?.result) throw Error('页面未响应');
  return frame.result;
}
