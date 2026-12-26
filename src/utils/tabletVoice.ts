export interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

export interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

export interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

export function readBrowserSpeechTranscript(results: ArrayLike<BrowserSpeechRecognitionResult>): string {
  // Each event includes earlier finalized segments as well as the newest words.
  return Array.from(results, (result) => result[0]?.transcript.trim() || '').filter(Boolean).join(' ');
}

export interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

type SpeechRecognitionWindow = Window & typeof globalThis & {
  SpeechRecognition?: BrowserSpeechRecognitionConstructor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
};

export function getBrowserSpeechRecognitionConstructor(
  currentWindow: Window & typeof globalThis = window,
): BrowserSpeechRecognitionConstructor | null {
  const speechWindow = currentWindow as SpeechRecognitionWindow;
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition || null;
}

export function describeBrowserRecognitionError(error: string): string {
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    return 'O acesso ao microfone foi bloqueado. Libere o microfone nas permissões deste site e toque novamente.';
  }
  if (error === 'audio-capture') return 'Nenhum microfone disponível foi encontrado neste dispositivo.';
  if (error === 'no-speech') return 'Não consegui ouvir uma fala. Aproxime-se do microfone e tente novamente.';
  if (error === 'network') return 'O reconhecimento de voz do navegador precisa de conexão neste dispositivo.';
  if (error === 'aborted') return '';
  return 'O reconhecimento de voz do navegador não pôde ser concluído. Você ainda pode digitar a mensagem.';
}

export function createLocalDemoReply(input: string): string {
  const normalized = input.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/gu, '');
  if (/\b(matriculas?|inscricoes|inscricao|cursos?|horarios?|vagas?|endereco|telefone|contato)\b/u.test(normalized)) {
    return 'A equipe do CEP Bairro da Juventude pode confirmar essa informação para você. Ainda não tenho esses dados aqui.';
  }
  if (/\b(cep|bairro da juventude|projeto|robo)\b/u.test(normalized)) {
    return 'Faço parte de um projeto do CEP Bairro da Juventude. Sou a Aura e uso o tablet para conversar com você.';
  }
  if (/\b(barulho|microfone|como (falo|falar|conversar))\b/u.test(normalized)) {
    return 'Se estiver barulhento, escolha o modo por toque. Toque em Ouvir, fale perto do microfone e depois toque em Enviar.';
  }
  if (/\b(obrigad[oa]|valeu|tchau|ate mais)\b/u.test(normalized)) {
    return 'Foi bom conversar com você. Até mais!';
  }
  if (/\b(oi|ola|bom dia|boa tarde|boa noite)\b/u.test(normalized)) {
    return 'Oi! Eu sou a Aura, do CEP Bairro da Juventude. Quer saber como funciona o robô?';
  }
  if (/\b(seu nome|quem e voce|como voce se chama)\b/u.test(normalized)) {
    return 'Sou a Aura, a voz do robô do CEP Bairro da Juventude.';
  }
  if (/\b(o que voce faz|o que pode fazer|suas funcoes|ajuda)\b/u.test(normalized)) {
    return 'Posso ouvir sua voz, ler mensagens e responder em voz alta. Pergunte sobre o robô ou como usar o microfone.';
  }
  if (/\b(tablet|apresentacao|tela cheia)\b/u.test(normalized)) {
    return 'Este modo foi preparado para apresentações em tablet. Use o botão Apresentar para deixar somente o robô em destaque e toque em sair quando terminar.';
  }
  if (/\b(foto|fotografia|camera)\b/u.test(normalized)) {
    return 'A câmera está disponível por comando quando uma nuvem de inteligência artificial estiver conectada. O navegador pedirá sua permissão apenas na primeira foto.';
  }
  if (/\b(pesquis\w*|internet|web)\b/u.test(normalized)) {
    return 'A pesquisa na Web fica disponível quando uma chave do Brave e uma nuvem de inteligência artificial estão conectadas.';
  }
  return 'Estou no modo demonstração local e ainda não sei responder a isso. Você pode me perguntar sobre o robô ou o microfone.';
}
