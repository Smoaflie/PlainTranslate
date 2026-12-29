const language = document.getElementById('lang');
for (const [value,name] of Object.entries({'zh-CN':'简体中文','zh-TW':'繁體中文',en:'English',ja:'日本語',ko:'한국어',de:'Deutsch',fr:'Français',es:'Español',ru:'Русский'})) {
  language.add(new Option(name,value));
}
language.value = localStorage.target || 'zh-CN';
// Mirror the existing preference for the service worker, which has no localStorage.
if (localStorage.target) chrome.storage.local.set({target:language.value});
language.addEventListener('change',() => {
  localStorage.target = language.value;
  chrome.storage.local.set({target:language.value});
});
