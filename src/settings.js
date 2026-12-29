export const $ = id => document.getElementById(id);
export const store = chrome.storage.local;
export const defaults = {profiles:[],channel:'google'};
export async function channels(onChange) {
  const select = $('channel');
  async function refresh() {
    const {profiles,channel} = await store.get(defaults);
    select.replaceChildren(new Option('Google 翻译','google'));
    for (const p of profiles) select.add(new Option(p.name,p.id));
    select.value = channel;
    if (!select.value) select.add(new Option('请选择渠道',channel,true,true));
  }
  select.onchange = () => store.set({channel:select.value});
  chrome.storage.onChanged.addListener(async (changes,area) => {
    if (area !== 'local' || !(changes.profiles || changes.channel)) return;
    const previous = select.value;
    await refresh();
    if (changes.channel || previous !== select.value) onChange?.();
  });
  await refresh();
}
export async function showShortcut() {
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find(c=>c.name === 'toggle-page')?.shortcut;
  const enabled = shortcut || (await chrome.scripting.getRegisteredContentScripts({ids:['page-hotkey']})).length;
  $('shortcut').textContent = shortcut || (enabled ? 'Alt+A（网页）' : '未分配');
}
