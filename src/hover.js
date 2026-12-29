// A trusted tap, not a modifier chord. Resolve the hovered element before waking the worker.
(() => {
  let press, buttons = 0;
  const cancel = () => { press = null; };
  const editing = e => e.isComposing || e.composedPath().some(el => el.isContentEditable ||
    el.matches?.('input,textarea,select,[role=textbox]'));
  addEventListener('keydown',e => {
    if (!e.isTrusted) return;
    const alone = !press && e.key === 'Control' && !e.repeat && !buttons &&
      !e.shiftKey && !e.altKey && !e.metaKey && !editing(e);
    press = alone ? {code:e.code,time:e.timeStamp} : null;
  },true);
  for (const type of ['pointerdown','pointerup','pointercancel','wheel']) {
    addEventListener(type,e => {
      if (!e.isTrusted) return;
      if (type !== 'wheel') buttons = e.buttons;
      cancel();
    },{capture:true,passive:true});
  }
  addEventListener('blur',() => { buttons = 0; cancel(); });
  addEventListener('keyup',async e => {
    if (!e.isTrusted) return;
    const tap = press;
    cancel();
    if (!tap || e.key !== 'Control' || tap.code !== e.code || e.timeStamp-tap.time > 500 ||
        e.altKey || e.metaKey || e.shiftKey || editing(e) || !chrome.runtime?.id ||
        document.contentType === 'application/pdf') return;
    // Bare :hover misses non-links in quirks mode.
    const hovered = root => [...root.querySelectorAll(':is(*):hover')].at(-1);
    let target = hovered(document);
    while (target?.shadowRoot) {
      const inner = hovered(target.shadowRoot);
      if (!inner) break;
      target = inner;
    }
    if (!target || target === document.documentElement) return;
    const config = await chrome.runtime.sendMessage({action:'prepare-block',ready:!!globalThis.plainControl}).catch(()=>null);
    if (config && target.isConnected) globalThis.plainControl?.('block',config.target,config.channel,target);
  },true);
})();
