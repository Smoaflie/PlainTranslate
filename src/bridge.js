// MPL-2.0. Based on old-immersive-translate/src/contentScript/pageTranslator.js.
async function backgroundTranslateText(targetLanguage,sourceArray,captions=false,channel,groups) {
  const response = await chrome.runtime.sendMessage({action:'translateText',targetLanguage,sourceArray,captions,channel,groups});
  if (!response?.values) throw Error(response?.error || '翻译中断，请重试');
  return response.values;
}
