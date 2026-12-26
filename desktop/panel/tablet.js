import { $, el, log, request } from './shared.js';

// Deliberately outside the shared profile and the MCP configuration registry.
const form = $('tabletForm');
const colors = { normal: 'Normal', washed: 'Desbotada', warm: 'Quente', rgb565: 'RGB565' };
const specs = {
  ramMB: ['RAM declarada (MB)', [512, 1024, 1536]],
  cores: ['Núcleos declarados', [1, 2, 4]],
  storageGB: ['Capacidade (GB)', [8, 16]],
  freeMB: ['Espaço livre (MB)', null, 8, 1024],
  cpu: ['Desaceleração da CPU', [4, 8, 12, 20, 32]],
  width: ['Largura (px)', null, 480, 1280],
  height: ['Altura (px)', null, 320, 900],
  colors: ['Cores', Object.keys(colors)],
  stallMs: ['Bloqueio (ms)', null, 0, 400],
  periodMs: ['Intervalo (ms)', null, 1000, 5000],
};
const basic = { ramMB: 1024, cores: 2, storageGB: 8, freeMB: 256, cpu: 8, width: 800, height: 480, colors: 'normal', stallMs: 0, periodMs: 3000 };
const profiles = {
  basic,
  low: { ...basic, ramMB: 512, cores: 1, freeMB: 32, cpu: 20, width: 640, height: 360, colors: 'rgb565', stallMs: 160 },
  busy: { ...basic, freeMB: 64, cpu: 12, colors: 'washed', stallMs: 240, periodMs: 1500 },
  wide: { ...basic, ramMB: 1536, cores: 4, storageGB: 16, freeMB: 1024, cpu: 4, width: 1280, height: 800, colors: 'warm' },
};
for (const [name, [title, options, min, max]] of Object.entries(specs)) {
  const label = el('label', title);
  const control = el(options ? 'select' : 'input');
  control.name = name;
  control.required = true;
  if (options) {
    for (const option of options) control.add(new Option(colors[option] ?? option + (name === 'cpu' ? '×' : ''), option));
  } else {
    Object.assign(control, { type: 'number', min, max, step: 1 });
  }
  label.append(control);
  $(['width', 'height', 'colors', 'stallMs', 'periodMs'].includes(name) ? 'tabletDisplay' : 'tabletHardware').append(label);
}
const preset = $('tabletPreset');
preset.onchange = () => {
  for (const [key, value] of Object.entries(profiles[preset.value])) form.elements.namedItem(key).value = value;
};
preset.onchange();
form.oninput = event => { if (event.target !== preset) preset.value = 'custom'; };

let timer;
let sequence = 0;
let pending = false;
const visible = () => !$('tablet').hidden && !document.hidden;
function showStatus(status) {
  const { running, config, cpuApplied, pressureApplied, heapMB } = status;
  if (typeof running !== 'boolean') throw new Error();
  $('tabletStatus').textContent = running ? 'Em execução' : 'Encerrada';
  $('tabletStatus').dataset.state = status.error ? 'error' : 'ready';
  $('tabletError').hidden = !status.error;
  $('tabletError').textContent = status.error ? 'O simulador informou uma falha. Confira o navegador e tente novamente.' : '';
  $('tabletOpen').disabled = running;
  $('tabletClose').disabled = !running;
  const applied = value => value === true ? 'aplicada' : 'sem confirmação';
  $('tabletInfo').textContent = running && config
    ? [config.width + ' × ' + config.height + ' px', config.ramMB + ' MB de RAM declarada',
      'Limite do heap JS ' + (Number.isFinite(heapMB) ? heapMB + ' MB' : 'indisponível'),
      'CPU ' + config.cpu + '× ' + applied(cpuApplied), 'Pressão ' + applied(pressureApplied)].join(' · ')
    : 'Escolha um perfil ou personalize os campos. O editor será aberto em uma janela isolada.';
}
async function update(action, payload) {
  clearTimeout(timer);
  const id = ++sequence;
  if (action) {
    pending = true;
    $('tabletOpen').disabled = $('tabletClose').disabled = true;
    $('tabletStatus').textContent = action === 'open' ? 'Abrindo…' : 'Encerrando…';
  }
  try {
    const route = action === 'close' ? 'tablet/close' : 'tablet';
    const state = await request(route, action ? { body: JSON.stringify(payload), timeout: 30000 } : {});
    if (id !== sequence) return;
    showStatus(state);
    if (action) log(state.running ? 'Simulação de tablet em execução.' : 'Simulação encerrada.');
  } catch {
    if (id !== sequence) return;
    $('tabletOpen').disabled = $('tabletClose').disabled = true;
    $('tabletStatus').textContent = 'Sem confirmação';
    $('tabletStatus').dataset.state = 'error';
    $('tabletError').hidden = false;
    $('tabletError').textContent = 'Não foi possível confirmar o estado da janela. Consultando novamente…';
    if (action) log('Falha ao controlar a simulação do tablet.', 'Erro');
  } finally {
    if (id === sequence) {
      pending = false;
      if (visible()) timer = setTimeout(refreshTablet, 2500);
    }
  }
}
export function refreshTablet() {
  clearTimeout(timer);
  if (!pending && visible()) void update();
}
form.onsubmit = event => {
  event.preventDefault();
  if ($('tabletOpen').disabled || !form.reportValidity()) return;
  const config = {};
  for (const key of Object.keys(specs)) {
    const value = form.elements.namedItem(key).value;
    config[key] = key === 'colors' ? value : Number(value);
  }
  void update('open', config);
};
$('tabletClose').onclick = () => update('close', {});
document.addEventListener('visibilitychange', refreshTablet);
