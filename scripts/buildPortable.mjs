import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const buildDirectory = path.resolve(projectRoot, 'dist', 'portable-build');
const outputDirectory = path.resolve(projectRoot, 'dist', 'portable');
const outputFile = path.resolve(outputDirectory, 'ABRIR_ROBOVOICE.html');

function safeGeneratedPath(target) {
  const resolved = path.resolve(target);
  const generatedRoot = path.resolve(projectRoot, 'dist');
  if (resolved !== generatedRoot && !resolved.startsWith(`${generatedRoot}${path.sep}`)) {
    throw new Error('O build portátil tentou acessar um caminho fora de dist.');
  }
  return resolved;
}

async function readBuildAsset(reference) {
  const relativeReference = decodeURIComponent(reference).replace(/^\.\//u, '');
  const absolutePath = path.resolve(buildDirectory, relativeReference);
  if (!absolutePath.startsWith(`${buildDirectory}${path.sep}`)) {
    throw new Error('Um recurso externo foi recusado ao montar o HTML portátil.');
  }
  return await fs.readFile(absolutePath, 'utf8');
}

await build({
  root: projectRoot,
  configFile: path.resolve(projectRoot, 'vite.config.ts'),
  mode: 'portable',
  logLevel: 'warn',
});

let html = await fs.readFile(path.resolve(buildDirectory, 'index.html'), 'utf8');
const readAttribute = (tag, attribute) => tag.match(new RegExp(`\\b${attribute}=["']([^"']+)["']`, 'iu'))?.[1];

const stylesheetTags = [...html.matchAll(/<link\b[^>]*>/giu)]
  .map((match) => match[0])
  .filter((tag) => readAttribute(tag, 'rel') === 'stylesheet');
for (const tag of stylesheetTags) {
  const reference = readAttribute(tag, 'href');
  if (!reference) throw new Error('Uma folha de estilo do build não possui href.');
  const css = (await readBuildAsset(reference)).replace(/<\/style/giu, '<\\/style');
  html = html.replace(tag, () => `<style data-robovoice-portable>${css}</style>`);
}

const moduleTags = [...html.matchAll(/<script\b[^>]*><\/script>/giu)]
  .map((match) => match[0])
  .filter((tag) => readAttribute(tag, 'type') === 'module' && Boolean(readAttribute(tag, 'src')));
if (moduleTags.length !== 1) {
  throw new Error(`Era esperado um único pacote JavaScript portátil, mas foram encontrados ${moduleTags.length}.`);
}
for (const tag of moduleTags) {
  const reference = readAttribute(tag, 'src');
  if (!reference) throw new Error('O pacote JavaScript do build não possui src.');
  const javascript = (await readBuildAsset(reference)).replace(/<\/script/giu, '<\\/script');
  html = html.replace(tag, () => `<script type="module" data-robovoice-portable>${javascript}</script>`);
}

const portableIcon = await fs.readFile(path.join(projectRoot, 'public', 'robovoice-icon.svg'));
html = html
  .replace(/<link\b[^>]*>/giu, (tag) => {
    const rel = readAttribute(tag, 'rel');
    return rel && ['modulepreload', 'manifest', 'icon', 'apple-touch-icon'].includes(rel) ? '' : tag;
  })
  .replace('</head>', [
    '    <meta name="robovoice-runtime" content="portable-single-file" />',
    `    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${portableIcon.toString('base64')}" />`,
    '  </head>',
  ].join('\n'));

// A cópia portátil pode ser distribuída sem a árvore do projeto.
const notices = await Promise.all(['LICENSE', 'LICENSE.lame', 'LICENSE.swc-helpers', 'LICENSE.wasm-media-encoders'].map(
  name => fs.readFile(path.join(projectRoot, 'public', 'licenses', 'encode-mp3', name + '.txt'), 'utf8'),
));
notices.push(await fs.readFile(path.join(projectRoot, 'public', 'licenses', 'libm.txt'), 'utf8'));
const licenseText = notices.join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
html = html.replace('</body>', () => `<template id="licencas-mp3">${licenseText}</template></body>`);

const remainingAssetReferences = [
  ...html.matchAll(/\b(?:src|href)=["'](\.\/assets\/[^"']*)/giu),
].map((match) => match[1]);
if (remainingAssetReferences.length > 0) {
  throw new Error(`O HTML portátil ainda contém dependências externas: ${remainingAssetReferences.join(', ')}`);
}

await fs.mkdir(safeGeneratedPath(outputDirectory), { recursive: true });
await fs.writeFile(safeGeneratedPath(outputFile), html, 'utf8');
const digest = crypto.createHash('sha256').update(html).digest('hex');
const buildInfo = {
  generatedAt: new Date().toISOString(),
  sha256: digest,
  bytes: Buffer.byteLength(html),
  entry: 'ABRIR_ROBOVOICE.html',
};
await fs.writeFile(
  safeGeneratedPath(path.resolve(outputDirectory, 'build-info.json')),
  `${JSON.stringify(buildInfo, null, 2)}\n`,
  'utf8',
);
await fs.rm(safeGeneratedPath(buildDirectory), { recursive: true, force: true });
process.stdout.write(`${JSON.stringify(buildInfo)}\n`);
