// MPL-2.0. Adapted from immersive-translate/old-immersive-translate
// src/contentScript/pageTranslator.js (6df13da). Preserve text nodes and their owners.
(() => {
  const htmlTagsInlineIgnore = ['BR','CODE','KBD','WBR','PRE'];
  const htmlTagsNoTranslate = ['TITLE','SCRIPT','STYLE','TEXTAREA','SVG','svg','INPUT','SELECT',
    'DATALIST','TEMPLATE','NOSCRIPT','CANVAS','VIDEO','AUDIO','IFRAME','MATH'];
  const captionSelector = '.ytp-caption-segment,.bpx-player-subtitle-panel-text,.bilibili-player-video-subtitle-panel-text,.vjs-text-track-display,.plyr__captions,.player-timedtext,.shaka-text-container,.dplayer-subtitle,.art-subtitle,.jw-text-track-display,.xgplayer-subtitles';
  function skip(node) {
    return htmlTagsInlineIgnore.includes(node.nodeName) || htmlTagsNoTranslate.includes(node.nodeName) ||
      node.classList.contains('notranslate') || node.getAttribute('translate') === 'no' ||
      node.isContentEditable || node.matches('[hidden],[aria-hidden="true"],[role="textbox"],[contenteditable]:not([contenteditable=false]),'+captionSelector);
  }
  function eligible(el) {
    for (let n=el; n; n=n.parentElement || n.getRootNode().host) if (skip(n)) return false;
    return el.isConnected && el.checkVisibility?.({visibilityProperty:true,opacityProperty:true}) !== false;
  }
  function blockOf(el) {
    while (el.parentElement && !el.matches('p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,body,button') &&
           /^(inline|contents|)$/.test(getComputedStyle(el).display)) el = el.parentElement;
    return el;
  }
  function start(lang,channel,whole=true) {
    const host = document.createElement('div');
    host.className = 'notranslate'; host.translate = false;
    host.style.cssText = 'all:initial;position:fixed;top:18px;right:18px;z-index:2147483647;pointer-events:none';
    const label = document.createElement('div');
    label.setAttribute('role','status');
    label.style.cssText = 'background:#12483f;color:white;font:14px/1.5 system-ui;border-radius:20px;padding:8px 16px;box-shadow:0 3px 16px #0002';
    host.attachShadow({mode:'closed'}).append(label);
    let hide;
    function progress(text,loading=false) {
      if (!active) return;
      clearTimeout(hide);
      label.textContent = text;
      if (loading) {
        const ring = document.createElement('span');
        ring.style.cssText = 'display:inline-block;width:11px;height:11px;border:2px solid #fff5;border-top-color:white;border-radius:50%;margin-right:8px;vertical-align:-2px';
        label.prepend(ring);
        ring.animate?.([{transform:'rotate(360deg)'}],{duration:750,iterations:Infinity});
      } else hide = setTimeout(()=>host.remove(),error ? 5500 : 1400);
      if (!host.isConnected) document.documentElement.append(host);
    }
    const records = new Map(), queue = new Map(), observed = new WeakSet();
    const excluded = new WeakSet(), jobs = new WeakMap();
    let active = true, busy = false, timer, error = '';
    const pending = new Map(), groups = new Map();
    function mark(node,block) {
      if (pending.get(node) === block && groups.get(block).ring.isConnected) return;
      unmark(node);
      if (!groups.has(block)) {
        const ring = document.createElement('span');
        ring.className = 'notranslate plain-pending';
        ring.setAttribute('aria-hidden','true');
        ring.style.cssText = 'all:initial;display:inline-block!important;box-sizing:border-box!important;width:15px!important;height:15px!important;border:2px solid #65bdae80!important;border-top-color:#008573!important;border-right-color:#008573!important;border-radius:50%!important;margin-inline-start:6px!important;vertical-align:-2px!important;pointer-events:none!important';
        ring.animate?.([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:720,iterations:Infinity});
        groups.set(block,{ring,count:0});
      }
      const group = groups.get(block);
      group.count++;
      pending.set(node,block);
      if (block.lastChild !== group.ring) block.append(group.ring);
    }
    function unmark(node) {
      const block = pending.get(node);
      if (!block) return;
      pending.delete(node);
      const group = groups.get(block);
      if (!--group.count) { group.ring.remove(); groups.delete(block); }
    }
    function enqueue(node,block,target,provider,run) {
      const job = {block,target,provider,run};
      jobs.set(node,job);
      queue.set(node,job);
      mark(node,block);
    }
    // Adapt upstream pieces: collect the entire inline run in document order,
    // even when IntersectionObserver reported only the link or only its parent.
    function pieces(block) {
      const runs = [];
      let run, gap = false;
      function collect(parent) {
        for (const child of parent.childNodes) {
          if (child.nodeType === 3) {
            if (!child.data.trim() && !records.has(child) && !pending.has(child)) {
              if (child.data) gap = true;
              continue;
            }
            if (!run) runs.push(run=[]);
            if (gap && run.length) (run.spaces ??= new WeakSet()).add(child);
            gap = false;
            run.push(child);
          } else if (child.nodeType === 1) {
            if (blockOf(child) === block && eligible(child)) collect(child);
            else run = null;
          }
        }
      }
      collect(block);
      return runs.filter(nodes=>nodes.some(n=>/\p{L}/u.test(n.data) || records.has(n) || pending.has(n)));
    }
    function toggleBlock(el,target,provider) {
      if (!eligible(el)) return;
      const block = blockOf(el);
      if (block === document.body && el === block) return;
      const runs = pieces(block), nodes = runs.flat();
      if (!nodes.length) return;
      const restore = nodes.some(n => pending.has(n) || records.get(n)?.output === n.data);
      if (restore) excluded.add(block); else excluded.delete(block);
      for (const node of nodes) {
        const row = records.get(node);
        if (row && row.output === node.data) node.data = row.original;
        records.delete(node);
        jobs.delete(node);
        queue.delete(node);
        unmark(node);
      }
      if (!restore) for (const run of runs) for (const node of run) enqueue(node,block,target,provider,run);
      if (!whole) observe(block.getRootNode());
      schedule();
    }
    const io = new IntersectionObserver(entries => {
      if (!active) return;
      const blocks = new Set();
      for (const {target,isIntersecting} of entries) if (isIntersecting && eligible(target)) blocks.add(blockOf(target));
      for (const block of blocks) {
        if (excluded.has(block)) continue;
        for (const run of pieces(block)) for (const node of run) {
          if (!pending.has(node) && records.get(node)?.output !== node.data) enqueue(node,block,lang,channel,run);
        }
      }
      schedule();
    }, {rootMargin:'500px'});
    function schedule() {
      if (active && queue.size && !busy && !timer) timer = setTimeout(pump,40);
    }
    async function pump() {
      timer = null;
      if (!active) return;
      const batch = [];
      for (const [node,job] of queue) {
        if (batch.length && (job.target !== batch[0].job.target || job.provider !== batch[0].job.provider ||
            (job.run !== batch.at(-1).job.run && batch.length + job.run.length > 24))) break;
        queue.delete(node);
        const el = node.parentElement;
        if (!el || !eligible(el) || records.get(node)?.output === node.data || !node.data.trim() ||
            blockOf(el) !== job.block || excluded.has(job.block)) {
          unmark(node); continue;
        }
        batch.push({node,job,original:node.data});
        if (batch.length === 24) break;
      }
      if (!batch.length) return;
      busy = true;
      try {
        if (whole) progress('素译 · 正在翻译',true);
        const {target,provider} = batch[0].job;
        const groups = [];
        for (const [i,{job,original}] of batch.entries()) {
          const prev = batch[i-1];
          if (prev?.job.run !== job.run) groups.push([]);
          groups.at(-1).push(prev?.job.run === job.run && (job.run.spaces?.has(batch[i].node) || /\s$/.test(prev.original) || /^\s/.test(original)) ? 1 : 0);
        }
        const values = await backgroundTranslateText(target,batch.map(b => b.original.trim()),false,provider,groups);
        if (!active) return;
        batch.forEach(({node,job,original},i) => {
          if (jobs.get(node) !== job || !node.isConnected || node.data !== original || !node.parentElement ||
              blockOf(node.parentElement) !== job.block || !eligible(node.parentElement)) return;
          const output = original.match(/^\s*/)[0]+values[i]+original.match(/\s*$/)[0];
          records.set(node,{original,output});
          if (output !== original) node.data = output;
        });
      } catch (e) {
        if (batch.some(({node,job})=>jobs.get(node) === job)) error = e.message;
      } finally {
        for (const {node,job} of batch) if (jobs.get(node) === job) {
          unmark(node); jobs.delete(node);
        }
        busy = false; schedule();
        if (!queue.size && (whole || error)) progress(error || '已翻译当前内容');
        if (!whole) error = '';
      }
    }
    function scan(node) {
      if (node.nodeType === 3) {
        if (records.get(node)?.output === node.data) return;
        records.delete(node);
        const el = node.parentElement;
        if (el && /\p{L}/u.test(node.data)) { io.unobserve(el); io.observe(el); }
        return;
      }
      if (node.nodeType === 1) {
        if (skip(node)) return;
        if (node.shadowRoot) watch(node.shadowRoot);
      }
      for (const child of node.childNodes) scan(child);
    }
    const observer = new MutationObserver(changes => {
      if (whole) for (const change of changes) {
        if (change.type !== 'childList') scan(change.target);
        else for (const node of change.addedNodes) scan(node);
      }
      if (!changes.some(c => c.removedNodes.length)) return;
      for (const node of pending.keys()) if (!node.isConnected) { jobs.delete(node); queue.delete(node); unmark(node); }
      for (const [node,row] of records) {
        if (node.isConnected) continue;
        if (node.data === row.output) node.data = row.original;
        records.delete(node);
      }
    });
    function observe(root) {
      if (observed.has(root)) return false;
      observed.add(root);
      observer.observe(root,whole ? {childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden']} : {childList:true,subtree:true});
      return true;
    }
    function watch(root) {
      if (observe(root)) scan(root);
    }
    if (whole) watch(document.body);
    return {
      toggleBlock,
      status:() => ({lang,error,busy:busy || queue.size>0}),
      stop() {
        clearTimeout(hide); host.remove();
        active = false; clearTimeout(timer); observer.disconnect(); io.disconnect(); queue.clear();
        for (const node of pending.keys()) unmark(node);
        for (const [node,row] of records) if (node.data === row.output) node.data = row.original;
        records.clear();
      }
    };
  }
  globalThis.plainPage = {start,captionSelector};
})();
