// Prefer PDF.js marked-content relationships. Keep unrelated table cells and headings apart.
export function structure(tree) {
  const ids = new Map();
  function visit(node,owner) {
    if (!node) return;
    if (node.type === 'content') { if (owner) ids.set(node.id,owner); return; }
    if (/^(P|H[1-6]?|LI|LBody|TD|TH|Caption|BlockQuote|Code|Figure|Formula)$/.test(node.role)) owner=node;
    for (const child of node.children || []) visit(child,owner);
  }
  visit(tree);
  return ids;
}

// Untagged pages have no logical paragraph IDs. Use conservative viewport geometry.
export function paragraphs(lines) {
  const blocks=[];
  let prev;
  for (const line of lines) {
    const {x,y,h,angle,owner,text} = line;
    const tagged = !!owner && owner === prev?.owner;
    const join = prev && !angle && !prev.angle && prev.owner === owner &&
      y-prev.y >= h*.65 && y-prev.y <= h*1.75 && Math.abs(prev.h-h) <= h*.18 &&
      Math.abs(prev.x-x) <= h*2 && !/^(?:[•▪●]|\d+[.)]\s)/u.test(text) &&
      (tagged || (prev.family === line.family && !/[.!?。！？:：]$/u.test(prev.text)));
    if (!join || blocks.at(-1).length >= 20) blocks.push([]);
    blocks.at(-1).push(line);
    prev=line;
  }
  return blocks;
}

export function batches(lines) {
  const result=[];
  for (const block of paragraphs(lines)) {
    if (!result.length || result.at(-1).texts.length+block.length > 20) result.push({texts:[],groups:[]});
    const {texts,groups}=result.at(-1);
    groups.push(block.map(({text},i)=>{
      texts.push(text);
      return i && !/[-\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(block[i-1].text) ? 1 : 0;
    }));
  }
  return result;
}
