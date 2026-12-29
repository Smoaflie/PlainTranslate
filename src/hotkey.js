addEventListener('keydown',event => {
  if (!event.isTrusted || event.repeat || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.code !== 'KeyA' || event.isComposing || event.target.isContentEditable ||
      event.target.closest?.('input,textarea,select,[role=textbox]')) return;
  if (!chrome.runtime?.id) return;
  chrome.runtime.sendMessage({action:'toggle-page'}).catch(()=>{});
},true);
