export interface MicrophoneCapability {
  secureContext: boolean;
  hostname: string;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/gu, '');
  return normalized === 'localhost'
    || normalized === '127.0.0.1'
    || normalized === '::1'
    || normalized.endsWith('.localhost');
}

export function microphoneCapabilityError(capability: MicrophoneCapability): string | null {
  if (!capability.secureContext && !isLoopbackHostname(capability.hostname)) {
    return 'O microfone é bloqueado em endereços HTTP de outro dispositivo. Abra o RoboVoice por HTTPS ou use o endereço 127.0.0.1 neste computador.';
  }
  if (!capability.hasGetUserMedia) {
    return 'Este navegador não disponibilizou o microfone. Confira a permissão do site ou use a caixa de texto.';
  }
  if (!capability.hasMediaRecorder) {
    return 'Este navegador acessa o microfone, mas não consegue criar uma gravação compatível. Atualize o navegador ou use a caixa de texto.';
  }
  return null;
}

export function describeMicrophoneAccessError(
  errorName: string,
  capability: Pick<MicrophoneCapability, 'secureContext' | 'hostname'>,
): string {
  if (!capability.secureContext && !isLoopbackHostname(capability.hostname)) {
    return 'O navegador bloqueou o microfone porque este endereço não usa HTTPS. Abra uma versão HTTPS para falar neste dispositivo.';
  }
  if (errorName === 'NotAllowedError' || errorName === 'SecurityError') {
    return 'O acesso ao microfone está bloqueado. Permita o microfone nas configurações deste site e toque em “Ouvir” novamente.';
  }
  if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
    return 'Nenhum microfone foi encontrado neste dispositivo. Conecte ou ative um microfone e tente novamente.';
  }
  if (errorName === 'NotReadableError' || errorName === 'TrackStartError' || errorName === 'AbortError') {
    return 'O microfone está ocupado ou indisponível. Feche outro aplicativo que esteja usando o áudio e tente novamente.';
  }
  if (errorName === 'OverconstrainedError' || errorName === 'ConstraintNotSatisfiedError') {
    return 'O microfone não aceitou o modo de gravação solicitado. O RoboVoice tentou o modo compatível, mas o dispositivo recusou o acesso.';
  }
  return 'Não foi possível acessar o microfone. Confira se ele está conectado, ativado e liberado para este navegador.';
}

export function canUseLiveMicrophoneMeter(audioContextState: string): boolean {
  return audioContextState === 'running';
}
