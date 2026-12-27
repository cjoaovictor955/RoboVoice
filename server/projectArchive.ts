import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import ZipStream from 'zip-stream';
import type { Writable } from 'node:stream';

const SOURCE_DIRECTORIES = [
  'src', 'server', 'tests', 'assets', 'scripts', 'public', 'audio-core/src',
  'android/src', 'android/res', 'android/native', 'android/test',
  'desktop/src', 'desktop/panel', 'desktop/native', 'LICENSES',
] as const;
const SOURCE_ROOT_FILES = [
  '.env.example',
  '.gitignore',
  'README.md',
  'GUIA.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
  'LICENSE',
  'desktop/Cargo.toml',
  'desktop/Cargo.lock',
  'desktop/build.rs',
  'desktop/voice_build.rs',
  'desktop/photo_build.rs',
  'desktop/build-native.ps1',
  'desktop/verify-native.ps1',
  'desktop/test-native.ps1',
  'desktop/server.mjs',
  'desktop/catalog.mjs',
  'desktop/tools.json',
  'desktop/diagnostics.mjs',
  'desktop/diagnostics.test.mjs',
  'desktop/tablet.mjs',
  'desktop/tablet.test.mjs',
  'desktop/build.mjs',
  'desktop/test.mjs',
  'desktop/README.md',
  'PORTABILIDADE.md',
  'index.html',
  'INICIAR_ROBOVOICE.cmd',
  'INICIAR_ROBOVOICE.sh',
  'COMPARTILHAR_NA_REDE.cmd',
  'package.json',
  'package-lock.json',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
  'audio-core/build.rs',
  'audio-core/Cargo.toml',
  'audio-core/Cargo.lock',
  'audio-core/audio-core.wasm',
  'android/AndroidManifest.xml',
  'android/build.ps1',
  'android/BUILD.md',
] as const;
const PORTABLE_OUTPUT = path.join('dist', 'portable', 'ABRIR_ROBOVOICE.html');
const MAX_PROJECT_ARCHIVE_BYTES = 64 * 1024 * 1024;

export interface ProjectSourceFile {
  absolutePath: string;
  archivePath: string;
}

export interface ProjectArchivePlan {
  files: ProjectSourceFile[];
  revision: string;
  generatedAt: string;
  version: string;
  downloadFilename: string;
}

function safeAbsolutePath(projectRoot: string, relativePath: string): string {
  const root = path.resolve(projectRoot);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error('Um caminho fora do projeto foi recusado durante a exportação.');
  }
  return resolved;
}

async function collectDirectoryFiles(
  projectRoot: string,
  relativeDirectory: string,
  output: ProjectSourceFile[],
): Promise<void> {
  const absoluteDirectory = safeAbsolutePath(projectRoot, relativeDirectory);
  const entries = await fs.promises.readdir(absoluteDirectory, { withFileTypes: true });

  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.') ||
      /\.(?:p12|pfx|keystore|jks|pem|key|idsig|dpapi)$/iu.test(entry.name)) continue;
    const relativePath = path.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'build' || entry.name === 'target') continue;
      await collectDirectoryFiles(projectRoot, relativePath, output);
    } else if (entry.isFile() && !entry.name.endsWith('.map') && entry.name !== '.DS_Store') {
      output.push({
        absolutePath: safeAbsolutePath(projectRoot, relativePath),
        archivePath: relativePath.split(path.sep).join('/'),
      });
    }
  }
}

export async function collectProjectSourceFiles(projectRoot: string): Promise<ProjectSourceFile[]> {
  const root = path.resolve(projectRoot);
  const files: ProjectSourceFile[] = [];

  for (const relativeFile of SOURCE_ROOT_FILES) {
    const absolutePath = safeAbsolutePath(root, relativeFile);
    const stats = await fs.promises.lstat(absolutePath).catch(() => null);
    if (stats?.isFile()) files.push({ absolutePath, archivePath: relativeFile });
  }

  for (const relativeDirectory of SOURCE_DIRECTORIES) {
    const absoluteDirectory = safeAbsolutePath(root, relativeDirectory);
    const stats = await fs.promises.lstat(absoluteDirectory).catch(() => null);
    if (stats?.isDirectory()) await collectDirectoryFiles(root, relativeDirectory, files);
  }

  const portablePath = safeAbsolutePath(root, PORTABLE_OUTPUT);
  const portableStats = await fs.promises.stat(portablePath).catch(() => null);
  if (portableStats?.isFile()) {
    files.push({ absolutePath: portablePath, archivePath: 'ABRIR_ROBOVOICE.html' });
  }

  return files.sort((left, right) => left.archivePath.localeCompare(right.archivePath));
}

let portableBuildInProgress: Promise<void> | null = null;

export async function prepareLatestPortableBuild(projectRoot: string): Promise<void> {
  if (portableBuildInProgress) return await portableBuildInProgress;
  portableBuildInProgress = new Promise<void>((resolve, reject) => {
    const root = path.resolve(projectRoot);
    const scriptPath = safeAbsolutePath(root, path.join('scripts', 'buildPortable.mjs'));
    const child = spawn(process.execPath, [scriptPath], {
      cwd: root,
      env: { ...process.env, NODE_ENV: 'production' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errorOutput = '';
    child.stdout.on('data', (chunk) => { output = `${output}${String(chunk)}`.slice(-20_000); });
    child.stderr.on('data', (chunk) => { errorOutput = `${errorOutput}${String(chunk)}`.slice(-20_000); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`O HTML portátil não pôde ser atualizado.${errorOutput || output ? `\n${errorOutput || output}` : ''}`));
    });
  }).finally(() => {
    portableBuildInProgress = null;
  });
  return await portableBuildInProgress;
}

async function calculateRevision(files: ProjectSourceFile[]): Promise<string> {
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    hash.update(file.archivePath);
    hash.update('\0');
    hash.update(await fs.promises.readFile(file.absolutePath));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

export async function createProjectArchivePlan(projectRoot: string): Promise<ProjectArchivePlan> {
  const files = await collectProjectSourceFiles(projectRoot);
  if (!files.some((file) => file.archivePath === 'ABRIR_ROBOVOICE.html')) {
    throw new Error('O arquivo portátil atualizado não foi encontrado.');
  }
  const revision = await calculateRevision(files);
  const generatedAt = new Date().toISOString();
  const packageJson = JSON.parse(await fs.promises.readFile(safeAbsolutePath(projectRoot, 'package.json'), 'utf8')) as { version?: unknown };
  const version = typeof packageJson.version === 'string' ? packageJson.version : 'sem-versao';
  const timestamp = generatedAt.replace(/[-:]/gu, '').replace(/\.\d{3}Z$/u, 'Z');
  return {
    files,
    revision,
    generatedAt,
    version,
    downloadFilename: `robovoice-studio-v${version}-${timestamp}-${revision}.zip`,
  };
}

export async function writeProjectSourceZip(
  projectRoot: string,
  output: Writable,
  suppliedPlan?: ProjectArchivePlan,
): Promise<ProjectArchivePlan> {
  const plan = suppliedPlan || await createProjectArchivePlan(projectRoot);
  const archive = new ZipStream({ zlib: { level: 6 } });
  const append = (source: string | Buffer, name: string) => new Promise<void>((resolve, reject) => {
    archive.entry(source, { name: `robovoice-studio/${name}`, store: name.endsWith('.apk') },
      (error) => error ? reject(error) : resolve());
  });
  const metadata = `${JSON.stringify({
    version: plan.version,
    revision: plan.revision,
    generatedAt: plan.generatedAt,
    sourceFileCount: plan.files.length,
    portableEntry: 'ABRIR_ROBOVOICE.html',
  }, null, 2)}\n`;
  const instructions = [
    'ROBOVOICE STUDIO — PACOTE ATUALIZADO',
    '',
    `Versão: ${plan.version}`,
    `Revisão: ${plan.revision}`,
    `Gerado em: ${plan.generatedAt}`,
    '',
    'APP ANDROID: public/robovoice-android.apk. Instale somente se confiar na origem.',
    'APRESENTAÇÃO PORTÁTIL: extraia o ZIP e abra ABRIR_ROBOVOICE.html.',
    'SITE LOCAL: execute INICIAR_ROBOVOICE.cmd. Para o aplicativo Windows, consulte README.md.',
    'REDE ISOLADA, SEM CHAVES DE API: execute COMPARTILHAR_NA_REDE.cmd no computador.',
    '',
  ].join('\n');
  const writeEntries = async () => {
    // zip-stream expects one entry at a time. Never load the entire tree at once.
    for (const file of plan.files) {
      await append(await fs.promises.readFile(file.absolutePath), file.archivePath);
    }
    await append(metadata, 'EXPORTACAO_ATUAL.json');
    await append(instructions, 'COMECE_AQUI.txt');
    archive.finalize();
  };
  const completion = new Promise<void>((resolve, reject) => {
    archive.once('error', reject);
    output.once('error', reject);
    output.once('finish', resolve);
  });
  archive.pipe(output);
  try {
    await Promise.all([writeEntries(), completion]);
  } catch (error) {
    archive.destroy();
    output.destroy();
    throw error;
  }
  return plan;
}

export async function createProjectSourceZipBuffer(
  projectRoot: string,
  suppliedPlan?: ProjectArchivePlan,
): Promise<{ plan: ProjectArchivePlan; buffer: Buffer }> {
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  let byteLength = 0;

  const readableEnded = new Promise<void>((resolve, reject) => {
    output.on('data', (chunk: Buffer) => {
      byteLength += chunk.byteLength;
      if (byteLength > MAX_PROJECT_ARCHIVE_BYTES) {
        output.destroy(new Error('O ZIP ultrapassou o limite seguro de 64 MB.'));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    output.once('end', resolve);
    output.once('error', reject);
  });

  const [plan] = await Promise.all([writeProjectSourceZip(projectRoot, output, suppliedPlan), readableEnded]);
  const buffer = Buffer.concat(chunks, byteLength);
  if (buffer.byteLength === 0) throw new Error('O ZIP preparado ficou vazio.');
  return { plan, buffer };
}

export async function saveProjectSourceZipToDirectory(
  projectRoot: string,
  downloadDirectory: string,
  suppliedPlan?: ProjectArchivePlan,
): Promise<{ plan: ProjectArchivePlan; filePath: string; bytes: number }> {
  const directory = path.resolve(downloadDirectory);
  await fs.promises.mkdir(directory, { recursive: true });
  const { plan, buffer } = await createProjectSourceZipBuffer(projectRoot, suppliedPlan);
  const extension = path.extname(plan.downloadFilename) || '.zip';
  const stem = path.basename(plan.downloadFilename, extension);

  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const filename = attempt === 1 ? `${stem}${extension}` : `${stem}-${attempt}${extension}`;
    const filePath = path.resolve(directory, filename);
    if (path.dirname(filePath) !== directory) throw new Error('O destino do ZIP saiu da pasta permitida.');

    try {
      await fs.promises.writeFile(filePath, buffer, { flag: 'wx' });
      return { plan: { ...plan, downloadFilename: filename }, filePath, bytes: buffer.byteLength };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }

  throw new Error('Não foi possível escolher um nome livre para o ZIP na pasta Downloads.');
}
