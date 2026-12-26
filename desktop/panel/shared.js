export const $ = (id) => document.getElementById(id);
export const metrics = {};
export const num = (value, digits = 1) => Number.isFinite(value)
  ? (Math.abs(value) < .5 * 10 ** -digits ? 0 : value).toLocaleString('pt-BR', { maximumFractionDigits: digits }) : '—';

export function el(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

const events = [];
function renderEvents() {
  const filter = $('filter').value;
  function item(entry, full) {
    const node = el('li');
    node.append(el('time', entry.time));
    if (full) node.append(el('span', entry.type, 'category'));
    node.append(el('span', entry.message, entry.type === 'Erro' ? 'error' : ''));
    return node;
  }
  $('count').textContent = events.length;
  $('recent').replaceChildren(...events.slice(0, 3).map((entry) => item(entry, false)));
  const list = events.filter((entry) => !filter || entry.type === filter);
  $('events').replaceChildren(...list.map((entry) => item(entry, true)));
  if (!list.length) $('events').append(el('li', 'Nenhum evento neste filtro.'));
}

// Messages are fixed technical descriptions. Never include transcripts, device names or server bodies.
export function log(message, type = 'Sistema') {
  events.unshift({ time: new Date().toLocaleTimeString('pt-BR'), type, message });
  if (events.length > 100) events.pop();
  renderEvents();
}
export function notice(text, type = 'Erro') {
  log(text, type);
  $('notice').hidden = false;
  $('message').textContent = text;
  $('notice').dataset.error = String(type === 'Erro');
  $('notice').scrollIntoView({ block: 'nearest' });
}
$('dismiss').onclick = () => { $('notice').hidden = true; };
$('filter').onchange = renderEvents;
$('clear').onclick = () => { events.length = 0; renderEvents(); };
export function download(name, object) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(object, null, 2)], { type: 'application/json' }));
  const link = el('a');
  link.href = url;
  link.download = 'robovoice-' + name + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function report(samples) {
  download('medicoes', { date: new Date().toISOString(), metrics, samples, events });
}

export async function request(route, options = {}) {
  const { body, timeout = 5000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch('/tester/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'X-RoboVoice': '1',
        ...(body === undefined ? {} : { 'Content-Type': typeof body === 'string' ? 'application/json' : 'application/octet-stream' }),
      },
      body, cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      window.dispatchEvent(new Event('session-ended'));
      throw new Error('Sessão encerrada');
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    if (response.status === 204) return response.headers;
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Typed allowlist shared by the form, JSON round trips and MCP validation.
const fields = new Map();
export function field(group, id, name, initial, specification = {}) {
  const input = el(specification.options ? 'select' : 'input');
  const label = el('label', name);
  const output = el('output');
  input.id = id;
  label.htmlFor = id;
  if (specification.options) {
    for (const [value, title] of Object.entries(specification.options)) {
      input.add(new Option(title, value));
    }
  } else if (typeof initial === 'boolean') {
    input.type = 'checkbox';
    label.className = 'check';
  } else if (typeof initial === 'number') {
    input.type = 'range';
    input.min = specification.min;
    input.max = specification.max;
    input.step = specification.step ?? 1;
    output.htmlFor = id;
    label.append(output);
  } else {
    input.type = 'color';
  }
  function read() {
    if (input.type === 'checkbox') return input.checked;
    return typeof initial === 'number' ? Number(input.value) : input.value;
  }
  function refresh() {
    if (input.type === 'range') output.textContent = num(read(), 2) + (specification.unit ?? '');
  }
  function valid(value) {
    if (typeof value !== typeof initial) return false;
    if (specification.options) return Object.hasOwn(specification.options, value);
    if (typeof initial === 'number') {
      const steps = (value - specification.min) / (specification.step ?? 1);
      return Number.isFinite(value) && value >= specification.min && value <= specification.max &&
        (group === 'filters' || Math.abs(Math.round(steps) - steps) < 1e-6);
    }
    return typeof initial === 'boolean' || /^#[a-f0-9]{6}$/i.test(value);
  }
  function write(value) {
    if (input.type === 'checkbox') input.checked = value;
    else {
      if (input.type === 'range') input.max = specification.max;
      if (group === 'filters') {
        // MCP accepts fractional values between the slider's normal keyboard increments.
        const step = specification.step ?? 1;
        input.step = Number.isInteger((value - specification.min) / step) ? step : 'any';
      }
      input.value = value;
    }
    refresh();
  }
  write(initial);
  input.addEventListener('input', () => {
    if (input.step === 'any') {
      const step = specification.step ?? 1;
      input.step = step;
      input.value = Math.round(input.valueAsNumber / step) * step;
    }
    refresh();
  });
  if (input.type === 'checkbox') label.prepend(input);
  else label.append(input);
  $(group).append(label);
  fields.set(id, { group, initial, valid, read, write });
}
export function values(...groups) {
  return Object.fromEntries(Array.from(fields)
    .filter(([, f]) => !groups.length || groups.includes(f.group))
    .map(([key, f]) => [key, f.read()]));
}
export function apply(data, ...groups) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const entries = Object.entries(data);
  if (!entries.length || entries.some(([key, value]) => {
    const f = fields.get(key);
    return !f || (groups.length && !groups.includes(f.group)) || !f.valid(value);
  })) return false;
  for (const [key, value] of entries) fields.get(key).write(value);
  return true;
}
export function defaults(group) {
  for (const f of fields.values()) if (f.group === group) f.write(f.initial);
}

export function canvas(id) {
  const node = $(id);
  const w = node.clientWidth, h = node.clientHeight;
  if (!w || !h) return null;
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (node.width !== Math.round(w * ratio)) node.width = Math.round(w * ratio);
  if (node.height !== Math.round(h * ratio)) node.height = Math.round(h * ratio);
  const ctx = node.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
