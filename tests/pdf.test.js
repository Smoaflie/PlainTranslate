import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {batches,structure} from '../src/paragraphs.js';
import {translate} from '../src/translate.js';
function makePDF() {
  const stream='BT /F1 14 Tf 50 720 Td (Hello world) Tj 0 -16 Td (from a PDF.) Tj ET';
  let pdf='%PDF-1.4\n';
  const positions=[];
  for (const value of ['/Type /Catalog /Pages 2 0 R','/Type /Pages /Count 1 /Kids [3 0 R]',
    '/Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R',
    '/Type /Font /Subtype /Type1 /BaseFont /Helvetica',`/Length ${stream.length}`]) {
    positions.push(pdf.length);
    pdf+=`${positions.length} 0 obj\n<< ${value} >>\n`;
    if (positions.length===5) pdf+=`stream\n${stream}\nendstream\n`;
    pdf+='endobj\n';
  }
  const xref=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n';
  for (const n of positions) pdf+=String(n).padStart(10,'0')+' 00000 n \n';
  pdf+=`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
test('PDF.js 解析、渲染、分行合并',async t=>{
  const task=getDocument({data:makePDF(),useSystemFonts:true});
  t.after(()=>task.destroy());
  const doc=await task.promise;
  const page=await doc.getPage(1);
  const viewport=page.getViewport({scale:1});
  const {canvas,context}=doc.canvasFactory.create(viewport.width,viewport.height);
  await page.render({canvasContext:context,viewport}).promise;
  assert.ok(canvas.width>500);
  const content=await page.getTextContent();
  const {layout}=await import('../src/layout.js');
  const lines=layout(content,viewport);
  assert.deepEqual(lines.map(({x,y,text})=>[x,y,text]),[[50,72,'Hello world'],[50,88,'from a PDF.']]);
  const rotated=layout(content,page.getViewport({scale:2,rotation:90}));
  assert.equal(rotated[0].angle,Math.PI/2);
  assert.equal(rotated[0].width,2*lines[0].width);
  assert.deepEqual(batches(lines),[{texts:['Hello world','from a PDF.'],groups:[[0,1]]}]);
  const blocks=batches(lines).map(b=>b.texts.join(' '));
  if (process.env.LIVE_TEST === '1') {
    const [value]=await translate(blocks,'zh-CN');
    console.log('PDF:',value); assert.match(value,/\p{Script=Han}/u);
  }
});
test('批量、去重、缓存、异常对齐回退',async t=>{
  let hits=0;
  t.mock.method(globalThis,'fetch',async url=>{
    hits++; const q=new URL(url).searchParams.get('q');
    return Response.json([[[q.includes('\n')?'merged':'译'+q]]]);
  });
  assert.deepEqual(await translate(['One','Two','One'],'zh-CN'),['译One','译Two','译One']);
  await translate(['One'],'zh-CN'); assert.equal(hits,3);
});

test('PDF.js 标记内容跨行归段，表格单元格和分栏不能串段',()=>{
  const content=id=>({type:'content',id});
  const ids=structure({role:'Root',children:[{role:'P',children:[content('a'),{role:'Span',children:[content('b')]}]},
    ...['c','d'].map(id=>({role:'TD',children:[content(id)]}))]});
  const lines=Array.from('abcde',(id,i)=>({text:id==='a'?'Hello.':id,x:10,y:15*i,h:12,owner:ids.get(id)}));
  assert.deepEqual(batches(lines)[0].groups,[[0,1],[0],[0],[0]]);
  lines[1].x=240;
  assert.deepEqual(batches(lines)[0].groups,[[0],[0],[0],[0],[0]]);
});
