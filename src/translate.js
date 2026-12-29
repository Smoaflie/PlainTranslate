import {chat} from './providers.js';
import {encode,decode,parse,googleRequest} from './inline.js';
const pending = [], cache = new Map();
let running = 0, cooldown = 0;
function pump() {
  while (pending.length && running < 3) {
    const { task, resolve, reject } = pending.shift();
    running++;
    task().then(resolve, reject).finally(() => { running--; pump(); });
  }
}
function schedule(task, urgent) {
  return new Promise((resolve, reject) => {
    pending[urgent ? 'unshift' : 'push']({task, resolve, reject});
    pump();
  });
}
async function request(lines, lang, inline=false) {
  if (Date.now() < cooldown) throw Error('请求过多，请稍后重试');
  const {url,...options} = inline ? googleRequest(lines,lang) : {
    url:'https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({client:'gtx',sl:'auto',tl:lang,dt:'t',q:lines.join('\n')})
  };
  const res = await fetch(url, { ...options,
    credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer', redirect:'error', signal:AbortSignal.timeout(12000)
  });
  if (res.status === 429) {
    cooldown = Date.now() + 60000;
    throw Error('翻译服务限流，请 1 分钟后重试');
  }
  if (!res.ok) throw Error(`翻译请求失败 (${res.status})`);
  const data = await res.json();
  if (inline) return parse(data).map(row=>row.text);
  const value = data[0].map(row => row?.[0] ?? '').join('').trim();
  if (!value) throw Error('翻译服务未返回译文');
  const parts = lines.length === 1 ? [value] : value.split(/\r?\n/).map(s => s.trim());
  // Refuse ambiguous alignment instead of assigning text to the wrong node.
  if (parts.length !== lines.length || parts.some(p => !p)) {
    const middle = Math.ceil(lines.length / 2);
    return [...await request(lines.slice(0, middle), lang), ...await request(lines.slice(middle), lang)];
  }
  return parts;
}
function split(text) {
  const chars = Array.from(text.toWellFormed().trim().replace(/\s+/gu, ' '));
  const chunks = [];
  for (let i=0; i<chars.length;) {
    let end = Math.min(chars.length, i+450);
    if (end < chars.length) {
      let j = end;
      while (j > i+225 && !/[。！？.!?\s]/u.test(chars[j-1])) j--;
      if (j > i+225) end = j;
    }
    chunks.push(chars.slice(i,end).join('').trim());
    i = end;
  }
  return chunks;
}
export async function translate(texts, lang, urgent=false, profile=null, runs) {
  const prefix = JSON.stringify([profile?.id,profile?.url,profile?.model,lang]);
  if (!Array.isArray(texts) || texts.length > 32 || texts.some(t => typeof t !== 'string' || t.length > 100000) ||
      !['zh-CN','zh-TW','en','ja','ko','fr','de','es','ru'].includes(lang)) throw Error('不支持的翻译参数');
  if (runs !== undefined) {
    if (!Array.isArray(runs) || runs.length > texts.length || runs.some(r=>!Array.isArray(r) || !r.length ||
        r.length > texts.length || r.some(n=>n!==0 && n!==1)) || runs.flat().length !== texts.length) throw Error('段落分组无效');
    if (runs.some(r=>r.length>1)) return passages(texts,runs,lang,urgent,profile,prefix);
  }
  const groups = texts.map(split);
  const result = await fetchBatch(groups.flat(),lang,urgent,profile,prefix+'plain:');
  return groups.map(g => g.map(s => result.get(s)).join(' '));
}

// Keep inline passages and literal HTML-looking plaintext in separate cache spaces.
async function fetchBatch(lines,lang,urgent,profile,prefix,counts=null) {
  const result = new Map();
  let batch = [], size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const values = await schedule(() => profile ? chat(batch,lang,profile,!!counts) : request(batch,lang,!!counts), urgent);
    if (values.length !== batch.length) throw Error('段落数量不符，已保留原文');
    const checked = counts ? values.map((value,i)=>unpack(value,counts.get(batch[i]),!!profile)) : values;
    batch.forEach((s,i) => {
      result.set(s,checked[i]);
      cache.set(prefix+s,checked[i]);
      if (cache.size > 2000) cache.delete(cache.keys().next().value);
    });
    batch = []; size = 0;
  };
  for (const s of new Set(lines)) {
    const hit = cache.get(prefix+s);
    if (hit) { result.set(s,hit); continue; }
    const len = encodeURIComponent(s).length+3;
    if (size+len > 5600) await flush();
    batch.push(s); size += len;
  }
  await flush();
  return result;
}

function unpack(value,count,model) {
  const error = Error('段内标记与原文不符，已保留原文');
  if (typeof value !== 'string') throw error;
  const html = value.replace(/<a\s+i=["']?(\d+)["']?\s*>/gi,'<a i=$1>');
  if (model) {
    const ids = [...html.matchAll(/<a i=(\d+)>([^<>]*)<\/a>/g)].map(m=>Number(m[1]));
    if (ids.length !== count || new Set(ids).size !== count || ids.some(n=>n>=count) ||
        html.replace(/<\/?pre>|<a i=\d+>[^<>]*<\/a>/g,'').trim()) throw error;
  }
  const parts = decode(html,false);
  if (parts.length !== count || Array.from(parts).some(s=>!s?.trim())) throw error;
  return parts.map(s=>s.trim());
}

async function passages(texts,runs,lang,urgent,profile,prefix) {
  const counts = new Map(), plain = [], slots = [];
  let offset = 0;
  for (const run of runs) {
    const nodes = texts.slice(offset,offset+run.length);
    offset += run.length;
    if (nodes.length === 1 || nodes.join('').length > 4000) {
      for (const text of nodes) slots.push({index:plain.push(text)-1});
      continue;
    }
    const html = encode(nodes.map((s,i)=>(i && run[i] ? ' ' : '')+s.toWellFormed().trim().replace(/\s+/gu,' ')));
    counts.set(html,nodes.length);
    slots.push({html});
  }
  const grouped = await fetchBatch(counts.keys(),lang,urgent,profile,prefix+'inline:',counts);
  const singles = plain.length ? await translate(plain,lang,urgent,profile) : [];
  return slots.flatMap(({html,index})=>html ? grouped.get(html) : [singles[index]]);
}
