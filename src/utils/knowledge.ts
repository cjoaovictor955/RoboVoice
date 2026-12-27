import { AI_MAX_KNOWLEDGE_CHARS as LIMIT } from './aiProviders';
import { getBrowserAudioCore } from './browserAudioCore';
import { takeCodePoints } from './unicodeText';

const supported = new Set(['txt', 'md', 'markdown', 'csv', 'json']);

export async function importKnowledgeFiles(previous: string, files: File[], core = getBrowserAudioCore()) {
  if (files.length > 6) throw new Error('Selecione no máximo 6 arquivos por importação. Nenhum arquivo foi adicionado.');
  // Valide o lote inteiro mesmo quando o primeiro arquivo esgota o limite.
  for (const file of files) {
    const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
    if (!file.name.includes('.') || !supported.has(ext)) throw new Error(file.name + ' não é TXT, MD, CSV ou JSON.');
    if (file.size > 1_000_000) throw new Error(file.name + ' ultrapassa 1 MB.');
  }

  let knowledge = previous;
  for (const file of files) {
    const start = knowledge + (knowledge ? '\n\n' : '') + 'FONTE: ' + file.name + '\n';
    // Uma unidade UTF-8 ocupa até quatro bytes por ponto de código. Inclua
    // espaço para o BOM e um ponto adicional para detectar o excesso.
    const bound = 4 * (LIMIT + 1 - Math.ceil(start.length / 2)) + 3;
    const input = start + (bound > 0 ? await file.slice(0, bound).text() : '');
    knowledge = core?.scanText(input, LIMIT)?.text ?? takeCodePoints(input, LIMIT);
    if (knowledge.length < input.length) return { knowledge, truncated: true };
  }
  return { knowledge, truncated: false };
}
