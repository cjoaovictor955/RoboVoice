import { $, apply, defaults, download, field, log, notice, values } from './shared.js';
import { configureAudio, validFilters, busy, hasRecording } from './audio.js';

const appearanceKey = 'robovoice_conversation_appearance_v1';
const presentationKey = 'robovoice_robot_presentation';

field('stage', 'presentation', 'Enquadramento', 'face-only', { options: { 'face-only': 'Só o rosto', complete: 'Completo' } });
field('stage', 'lightweight', 'Rosto leve no robô', true);
field('stage', 'primaryColor', 'Cor primária', '#22d3ee');
field('stage', 'secondaryColor', 'Cor secundária', '#a78bfa');
field('stage', 'useProfileColors', 'Preferir cores do perfil', true);
field('motion', 'motionStyle', 'Movimento', 'natural', { options: { calm: 'Calmo', natural: 'Natural', expressive: 'Expressivo' } });
field('motion', 'gestureMode', 'Gestos', 'contextual', { options: { contextual: 'Contextuais', off: 'Desligados' } });
field('motion', 'animationIntensity', 'Animação', 1, { min: 0, max: 1.5, step: .01, unit: '×' });
field('motion', 'glowIntensity', 'Brilho', 1, { min: 0, max: 1.5, step: .01, unit: '×' });
field('look', 'eyeScale', 'Olhos', 1, { min: .75, max: 1.3, step: .01, unit: '×' });
field('look', 'mouthScale', 'Boca', 1, { min: .75, max: 1.35, step: .01, unit: '×' });
const details = [
  ['motion', 'blink', 'Piscar', 0, 200, 100],
  ['motion', 'travel', 'Olhar', 0, 135, 100],
  ['motion', 'breath', 'Respiração', 0, 180, 100],
  ['motion', 'pulse', 'Pulso', 0, 150, 100],
  ['motion', 'pulseTime', 'Período do pulso', 600, 4000, 1600, ' ms'],
  ['look', 'eyeWidth', 'Largura ocular', 65, 125, 100],
  ['look', 'eyeHeight', 'Altura ocular', 50, 135, 100],
  ['look', 'iris', 'Íris', 50, 115, 100],
  ['look', 'pupil', 'Pupila', 45, 130, 100],
  ['look', 'jaw', 'Abertura', 20, 155, 100],
  ['look', 'lipWeight', 'Traço da boca', 30, 180, 100],
  ['lenses', 'eyeTilt', 'Inclinação ocular', -18, 18, 0, '°'],
  ['lenses', 'rim', 'Aro', 0, 150, 100],
  ['lenses', 'lower', 'Contorno inferior', 0, 100, 74],
  ['lenses', 'glass', 'Vidro', 0, 60, 13],
  ['lenses', 'ring', 'Anel da íris', 10, 150, 100],
  ['lenses', 'sectors', 'Setores', 0, 48, 32, ''],
  ['lenses', 'outer', 'Contorno externo', 0, 100, 60],
  ['lenses', 'reflection', 'Reflexo', 0, 100, 100],
  ['expression', 'browWidth', 'Largura da sobrancelha', 45, 135, 100],
  ['expression', 'browWeight', 'Espessura da sobrancelha', 25, 200, 100],
  ['expression', 'browTilt', 'Inclinação da sobrancelha', -25, 25, 0, '°'],
  ['expression', 'arch', 'Arco', -10, 26, 10, ''],
  ['expression', 'browLift', 'Elevação', 0, 160, 100],
  ['expression', 'lipWidth', 'Largura da boca', 50, 140, 100],
  ['expression', 'smile', 'Sorriso', -16, 27, 11, ''],
  ['expression', 'lipFill', 'Preenchimento da boca', 0, 100, 16],
];
for (const [group, id, name, min, max, initial, unit = '%'] of details) field(group, id, name, initial, { min, max, unit });
const tints = { leftEye: 'Olho esquerdo', rightEye: 'Olho direito', leftBrow: 'Sobrancelha esquerda', rightBrow: 'Sobrancelha direita', mouth: 'Boca', iris: 'Íris' };
const partName = key => key[0].toUpperCase() + key.slice(1);
for (const [key, name] of Object.entries(tints)) {
  field('tints', 'use' + partName(key), name, false);
  field('tints', 'tint' + partName(key), 'Cor · ' + name, '#22d3ee');
}
field('full', 'background', 'Fundo', 'aurora', { options: { aurora: 'Aurora', nebula: 'Nebulosa', sunset: 'Pôr do sol', midnight: 'Meia-noite', matrix: 'Matriz' } });
field('full', 'eyeStyle', 'Estilo dos olhos', 'orb', { options: { orb: 'Orbe', capsule: 'Cápsula', minimal: 'Minimalista', digital: 'Digital', anime: 'Anime', pixel: 'Pixel' } });
for (const [id, label] of Object.entries({ showGrid: 'Grade', showRings: 'Anéis', showParticles: 'Partículas', showHalo: 'Halo', showShoulders: 'Ombros' })) field('full', id, label, true);

const groups = ['stage', 'motion', 'look', 'full', 'lenses', 'expression'];
const detailNames = new Set(details.map(([, key]) => key));
let baseline;

function draft() {
  $('draft').textContent = 'Rascunho local. Clique em “Aplicar ao Estúdio” para usar estes ajustes.';
}
function read() {
  return { appearance: localStorage.getItem(appearanceKey), presentation: localStorage.getItem(presentationKey) };
}
function load() {
  try {
    baseline = read();
    const look = JSON.parse(baseline.appearance ?? '{}');
    if (!look || typeof look !== 'object' || Array.isArray(look)) throw new Error();
    for (const group of [...groups, 'tints']) defaults(group);
    for (const key of Object.keys(tints)) {
      const part = partName(key);
      apply({ ['use' + part]: true, ['tint' + part]: look.details?.colors?.[key] }, 'tints');
    }
    for (const key of Object.keys(values(...groups))) {
      const value = key === 'presentation' ? baseline.presentation : detailNames.has(key) ? look.details?.[key] : look[key];
      if (value !== undefined && value !== null) apply({ [key]: value });
    }
    $('draft').textContent = 'Ao aplicar, as janelas abertas do Estúdio recebem as alterações.';
    $('save').disabled = false;
  } catch {
    $('save').disabled = true;
    $('draft').textContent = 'Não foi possível ler os dados deste Estúdio. Verifique o armazenamento e tente reler.';
  }
}
$('rosto').oninput = draft;
$('reload').onclick = () => { load(); if (!$('save').disabled) log('Ajustes atualizados a partir do Estúdio.', 'Estúdio'); };
$('save').onclick = () => {
  try {
    const current = read();
    if (current.appearance !== baseline.appearance || current.presentation !== baseline.presentation) {
      notice('Os ajustes mudaram em outra aba. Releia o Estúdio antes de aplicar.');
      return;
    }
    // Preserve individual part transforms and other fields that the panel does not edit.
    const look = JSON.parse(current.appearance ?? '{}');
    const { presentation, ...changes } = values(...groups);
    look.details = { ...look.details, colors: {} };
    const colors = values('tints');
    for (const key of Object.keys(tints)) {
      const part = partName(key);
      if (colors['use' + part]) look.details.colors[key] = colors['tint' + part];
    }
    for (const [id, value] of Object.entries(changes)) {
      if (detailNames.has(id)) look.details[id] = value;
      else look[id] = value;
    }
    const appearance = JSON.stringify(look);
    localStorage.setItem(appearanceKey, appearance);
    try {
      localStorage.setItem(presentationKey, presentation);
    } catch (error) {
      if (current.appearance === null) localStorage.removeItem(appearanceKey);
      else localStorage.setItem(appearanceKey, current.appearance);
      throw error;
    }
    baseline = { appearance, presentation };
    $('draft').textContent = 'Ajustes salvos e enviados ao Estúdio.';
    log('Ajustes de apresentação salvos.', 'Estúdio');
  } catch {
    notice('Falha ao salvar. Verifique o espaço e as permissões de armazenamento.');
  }
};
load();

let snapshot;
export function snapshotDraft() {
  snapshot = values();
  return true;
}
export function configureDraft(patch) {
  if (!patch || busy() || !validFilters({ ...values(), ...patch })) return false;
  if (hasRecording() && patch.rate !== undefined && patch.rate !== values().rate) return false;
  if (!apply(patch)) return false;
  if (Object.keys(patch).some(key => key === 'rate' || Object.hasOwn(values('filters'), key))) configureAudio();
  if (Object.keys(patch).some(key => Object.hasOwn(values(...groups, 'tints'), key))) draft();
  $('suitePreset').dispatchEvent(new Event('change'));
  return true;
}
export function restoreDraft() { return configureDraft(snapshot); }

$('export').onclick = () => {
  download('ajustes', { format: 'robovoice-panel/1', values: values() });
  log('Perfil de teste exportado.');
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  try {
    if (file.size > 32768) throw new Error();
    const config = JSON.parse(await file.text());
    if (busy()) return notice('Encerre o teste de áudio antes de importar um perfil.');
    if (config?.format !== 'robovoice-panel/1' || !config.values ||
        !validFilters(config.values) || !configureDraft(config.values)) throw new Error();
    draft();
    notice('Perfil importado. Os ajustes do rosto continuam como rascunho até você aplicar.', 'Estúdio');
  } catch {
    notice('Perfil inválido. Use um JSON exportado pelo painel, com até 32 KiB.');
  }
};
