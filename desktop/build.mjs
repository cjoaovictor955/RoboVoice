import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { catalog } from './catalog.mjs';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Requer Windows x64.');
const root = path.resolve('desktop/out/RoboVoice');
const runtime = path.join(root,'runtime');
const keyFile = path.join(runtime,'lock.json');
if (!process.env.RV_TEST_PASSWORD && !fs.existsSync(keyFile)) throw Error('Defina RV_TEST_PASSWORD para o primeiro build.');
fs.mkdirSync(runtime,{recursive:true});
if (process.env.RV_TEST_PASSWORD) {
  const salt = randomBytes(24).toString('hex');
  const digest = scryptSync(process.env.RV_TEST_PASSWORD,salt,32).toString('hex');
  delete process.env.RV_TEST_PASSWORD;
  fs.writeFileSync(keyFile,JSON.stringify({salt,digest}));
}
const run = (exe,args)=>execFileSync(exe,args,{stdio:'inherit'});
if (!process.argv.includes('--assembled')) {
  fs.writeFileSync('desktop/tools.json', JSON.stringify(catalog,null,2)+'\n');
  const flags = process.env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') || process.env.RUSTFLAGS?.split(/\s+/).filter(Boolean) || [];
  for (const src of [process.cwd(),process.env.USERPROFILE,process.env.CARGO_HOME].filter(Boolean)) {
    flags.push('--remap-path-prefix='+src+'=/build');
  }
  process.env.CARGO_ENCODED_RUSTFLAGS = flags.join('\x1f');
  run('cargo',['build','--manifest-path','desktop/Cargo.toml','--release','--locked']);
  run('pwsh',['-NoProfile','-File','desktop/native/build.ps1']);
  if (!process.argv.includes('--use-client')) run(process.execPath,['node_modules/vite/bin/vite.js','build']);
}
const {metafile} = await build({entryPoints:['server.ts'],platform:'node',target:'node24',format:'cjs',
  outfile:path.join(runtime,'studio.cjs'),bundle:true,minify:true,metafile:true,external:['vite']});
const copy = (src,to) => fs.copyFileSync(src,path.join(to,path.basename(src)));
for (const item of ['RoboVoice.exe','RoboVoice-MCP.exe']) copy('desktop/target/release/'+item,root);
for (const item of ['rvtool.exe','rvdsp.dll']) copy('desktop/native/build/'+item,runtime);
copy(process.execPath,runtime);
copy('LICENSE',root);
copy('LICENSES/Apache-2.0.txt',runtime);
copy('desktop/README.md',root);
for (const [src,dest] of [['desktop/panel','runtime/panel'],['dist/client','dist/client']]) {
  const target = path.join(root,dest);
  if (fs.existsSync(target)) fs.rmSync(target,{recursive:true});
  fs.cpSync(src,target,{recursive:true});
}
const nodeLicense = path.join(runtime,'LICENSE-node-'+process.version+'.txt');
if (!fs.existsSync(nodeLicense)) {
  const res = await fetch('https://raw.githubusercontent.com/nodejs/node/'+process.version+'/LICENSE');
  if (!res.ok) throw Error('Não foi possível obter a licença da versão do Node.');
  const license = await res.text();
  if (!license.includes('Copyright Node.js contributors')) throw Error('Licença inesperada');
  fs.writeFileSync(nodeLicense,license);
}
const deps = new Set(['react','react-dom','scheduler','lucide-react','motion','motion-dom','framer-motion','motion-utils','qrcode-generator','lamejs','canvas-confetti']);
for (const file of Object.keys(metafile.inputs)) {
  const name = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
  if (name) deps.add(name);
}
const notices = [];
for (const dep of [...deps].sort()) {
  const dir = path.resolve('node_modules',dep);
  const license = fs.readdirSync(dir).find(f=>/^(licen[sc]e|copying)(\..*)?$/i.test(f));
  const pkg = JSON.parse(fs.readFileSync(path.join(dir,'package.json')));
  notices.push(dep+' '+pkg.version+' · '+pkg.license+'\n'+(license ? fs.readFileSync(path.join(dir,license),'utf8') : 'https://www.npmjs.com/package/'+dep+'/v/'+pkg.version));
}
const cargo = path.join(process.env.CARGO_HOME || path.join(process.env.USERPROFILE,'.cargo'),'registry','src');
for (const [,pkg,version] of fs.readFileSync('desktop/Cargo.lock','utf8').matchAll(/name = "(.*?)"\r?\nversion = "(.*?)"/g)) {
  for (const index of fs.readdirSync(cargo)) {
    const file = path.join(cargo,index,pkg+'-'+version,'LICENSE-MIT');
    if (fs.existsSync(file)) { notices.push(pkg+' '+version+'\n'+fs.readFileSync(file,'utf8'));break; }
  }
}
fs.writeFileSync(path.join(runtime,'NOTICES.txt'),notices.join('\n\n'));
const manifest = {};
for (const item of fs.readdirSync(root,{recursive:true,withFileTypes:true})) {
  if (!item.isFile()) continue;
  const file=path.join(item.parentPath,item.name);
  const relative=path.relative(root,file).split(path.sep).join('/');
  if (!['runtime/integrity.json','runtime/lock.json'].includes(relative)) {
    manifest[relative]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  }
}
fs.writeFileSync(path.join(runtime,'integrity.json'),JSON.stringify(manifest));
if (!process.argv.includes('--no-zip')) {
  run('tar.exe',['-a','-cf','desktop/out/RoboVoice-Windows-x64.zip','-C','desktop/out','RoboVoice']);
}
console.log('RoboVoice pronto em '+root);
