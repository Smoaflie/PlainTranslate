(() => {
  if (globalThis.plainControl) return;
  const active = {page:null,captions:null};
  let partial;
  globalThis.plainControl = (key,lang,channel='google',element) => {
    if (key === 'block' && element) {
      const session = active.page || (partial ??= plainPage.start(lang,channel,false));
      session.toggleBlock(element,lang,channel);
    }
    if (key === 'page') { partial?.stop(); partial = null; }
    if (key === 'page' || key === 'captions') {
      const current = active[key];
      const same = current?.status().lang === lang && current.channel === channel;
      current?.stop();
      active[key] = same ? null : (key === 'page' ? plainPage : plainCaptions).start(lang,channel);
      if (!same) active[key].channel = channel;
    }
    const state = item => item && {...item.status(),channel:item.channel};
    return {page:state(active.page),captions:state(active.captions),pdf:false};
  };
})();
