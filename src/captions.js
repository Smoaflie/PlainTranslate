(() => {
  function start(lang,channel) {
    const host = document.createElement('div');
    host.className = 'notranslate'; host.translate = false;
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;text-align:center';
    const label = document.createElement('span');
    label.style.cssText = 'display:inline-block;background:rgba(14,18,24,.88);color:white;line-height:1.45;font-family:system-ui,sans-serif;white-space:pre-line;overflow-wrap:anywhere;padding:.12em .5em;border-radius:.28em';
    host.attachShadow({mode:'closed'}).append(label);
    let alive = true, previous = '', error = '', info = '', version = 0, video, activated, oldMode;
    let listening;
    function listen(track) {
      if (track === listening) return;
      listening?.removeEventListener?.('cuechange',tick);
      listening = track;
      track?.addEventListener?.('cuechange',tick);
    }
    function release() {
      listen(null);
      for (const event of ['change','addtrack','removetrack']) video?.textTracks.removeEventListener?.(event,tick);
      if (activated?.mode === 'showing') activated.mode = oldMode;
      activated = null;
    }
    function source() {
      const videos = Array.from(document.querySelectorAll('video')).filter(v => v.clientWidth && v.clientHeight);
      videos.sort((a,b) => Number(a.paused)-Number(b.paused) || b.clientWidth-a.clientWidth);
      const candidate = videos[0];
      if (candidate !== video) {
        release(); video = candidate;
        for (const event of ['change','addtrack','removetrack']) video?.textTracks.addEventListener?.(event,tick);
      }
      if (!video) { info = '等待视频播放'; return ''; }
      const dom = Array.from(document.querySelectorAll(plainPage.captionSelector))
        .filter(el => el.getClientRects().length && el.checkVisibility?.({visibilityProperty:true}) !== false)
        .map(el => (el.innerText || el.textContent).trim()).filter(Boolean).join(' ');
      info = '等待字幕，请打开播放器字幕';
      if (dom) { listen(null); return dom; }
      const tracks = Array.from(video.textTracks).filter(t => ['subtitles','captions'].includes(t.kind));
      if (activated && !tracks.includes(activated)) activated = null;
      let track = tracks.find(t => t !== activated && t.mode === 'showing');
      if (track && activated?.mode === 'showing') {
        activated.mode = oldMode;
        activated = null;
      }
      track ??= tracks.find(t => t.mode === 'showing');
      if (!track && !activated && tracks.length) {
        activated = track = tracks[0]; oldMode = track.mode; track.mode = 'showing';
      }
      listen(track);
      return Array.from(track?.activeCues || []).map(cue => cue.getCueAsHTML?.().textContent || cue.text || '').join(' ').trim();
    }
    function tick() {
      if (!alive) return;
      const text = source();
      if (text !== previous) {
        const stamp = ++version;
        previous = text; label.textContent = text ? '正在翻译…' : ''; error = '';
        if (text) backgroundTranslateText(lang,[text],true,channel).then(([value]) => {
          if (alive && stamp === version && source() === text) label.textContent = value;
        }).catch(e => { if (stamp === version) label.textContent = error = e.message; });
      }
      if (!text || !label.textContent) { host.remove(); return; }
      info = '字幕翻译中';
      const container = document.fullscreenElement || document.body;
      if (host.parentNode !== container) container.append(host);
      const rect = video.getBoundingClientRect();
      const size = Math.max(14,Math.min(36,rect.width/36));
      label.style.fontSize = size+'px';
      Object.assign(host.style,{width:rect.width*.92+'px',left:rect.left+rect.width*.04+'px',
        bottom:innerHeight-rect.bottom+rect.height*.19+'px'});
    }
    tick();
    const timer = setInterval(tick,160);
    return {
      status:() => ({lang,error,info}),
      stop() { alive=false; clearInterval(timer); host.remove(); release(); }
    };
  }
  globalThis.plainCaptions = {start};
})();
