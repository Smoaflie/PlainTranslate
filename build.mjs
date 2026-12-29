import {cpSync,copyFileSync,mkdirSync,readFileSync,readdirSync,writeFileSync,existsSync,renameSync} from 'node:fs';
import {zipSync} from 'fflate';
const work = `.ga/pack-${Date.now()}`;
mkdirSync(work,{recursive:true});
cpSync('src',work,{recursive:true});
copyFileSync('LICENSE',work+'/LICENSE');
const base = 'node_modules/pdfjs-dist/';
mkdirSync(work+'/vendor');
for (const path of ['LICENSE','cmaps','standard_fonts','wasm','iccs']) {
  cpSync(base+path,work+'/vendor/'+path,{recursive:true,filter:file=>!file.includes('quickjs-eval')});
}
for (const name of ['pdf','pdf.worker','pdf.renderer']) {
  copyFileSync(`${base}legacy/build/${name}.mjs`,`${work}/vendor/${name}.mjs`);
}
const files = {};
for (const item of readdirSync(work,{recursive:true,withFileTypes:true})) {
  if (!item.isFile()) continue;
  const path = `${item.parentPath}/${item.name}`.replaceAll('\\','/');
  files[path.slice(work.length+1)] = readFileSync(path);
}
if (!files['manifest.json']) throw Error('missing manifest');
const zip = zipSync(files,{level:6});
mkdirSync('dist',{recursive:true});
if (existsSync('dist/PlainTranslate')) renameSync('dist/PlainTranslate',work+'-previous');
renameSync(work,'dist/PlainTranslate');
writeFileSync('dist/PlainTranslate.zip',zip);
console.log('PlainTranslate.zip',Object.keys(files).length,'files',zip.length,'bytes');
