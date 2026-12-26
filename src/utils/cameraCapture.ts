export interface CapturedCameraPhoto {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  capturedAt: number;
}

export type ConversationToolActivity =
  | { kind: 'idle' }
  | { kind: 'searching'; query: string }
  | { kind: 'search-complete'; query: string; resultCount: number }
  | { kind: 'capturing-photo' }
  | { kind: 'photo-captured'; photoId: string }
  | { kind: 'tool-error'; tool: 'camera' | 'web'; message: string };

export function downloadCameraPhoto(photo: CapturedCameraPhoto): void {
  if (typeof document === 'undefined') return;
  const capturedAt = new Date(photo.capturedAt);
  const stamp = [
    capturedAt.getFullYear(),
    String(capturedAt.getMonth() + 1).padStart(2, '0'),
    String(capturedAt.getDate()).padStart(2, '0'),
    '-',
    String(capturedAt.getHours()).padStart(2, '0'),
    String(capturedAt.getMinutes()).padStart(2, '0'),
    String(capturedAt.getSeconds()).padStart(2, '0'),
  ].join('');
  const link = document.createElement('a');
  link.href = photo.dataUrl;
  link.download = `robovoice-foto-${stamp}.jpg`;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'A câmera foi bloqueada. Permita o acesso no navegador e peça a foto novamente.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'Nenhuma câmera foi encontrada neste dispositivo.';
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'A câmera está sendo usada por outro aplicativo ou não pôde ser iniciada.';
    }
  }
  return 'Não foi possível capturar a foto com a câmera deste dispositivo.';
}

function canvasToDataUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('A câmera não produziu uma imagem válida.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('A foto não pôde ser preparada para a conversa.'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(blob);
    }, 'image/jpeg', 0.74);
  });
}

export async function captureCameraPhoto(params: {
  facingMode?: 'user' | 'environment';
  signal?: AbortSignal;
} = {}): Promise<CapturedCameraPhoto> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador não oferece acesso à câmera.');
  }
  if (params.signal?.aborted) throw new DOMException('Operação cancelada.', 'AbortError');

  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: params.facingMode || 'user' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    if (params.signal?.aborted) throw new DOMException('Operação cancelada.', 'AbortError');

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('A câmera demorou demais para iniciar.')), 10_000);
      const finish = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.addEventListener('loadeddata', finish, { once: true });
      video.play().catch((error) => {
        window.clearTimeout(timeout);
        reject(error);
      });
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    if (params.signal?.aborted) throw new DOMException('Operação cancelada.', 'AbortError');

    const sourceWidth = Math.max(1, video.videoWidth || 640);
    const sourceHeight = Math.max(1, video.videoHeight || 480);
    const scale = Math.min(1, 960 / sourceWidth, 720 / sourceHeight);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('O navegador não conseguiu preparar a foto.');
    context.drawImage(video, 0, 0, width, height);
    const dataUrl = await canvasToDataUrl(canvas);
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error('A câmera devolveu uma imagem inválida.');
    return {
      id: crypto.randomUUID(),
      dataUrl,
      width,
      height,
      capturedAt: Date.now(),
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    if (error instanceof Error && !error.message.startsWith('Não foi possível')) {
      const translated = cameraErrorMessage(error);
      if (translated !== 'Não foi possível capturar a foto com a câmera deste dispositivo.') {
        throw new Error(translated);
      }
    }
    throw error instanceof Error ? error : new Error(cameraErrorMessage(error));
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}

export async function requestCameraPhoto(
  options: {
    enabled: boolean;
    facingMode: 'user' | 'environment';
    signal: AbortSignal;
    save: boolean;
    visionProvider?: string;
  },
  confirmAction: (message: string) => boolean,
  capture: typeof captureCameraPhoto = captureCameraPhoto,
): Promise<{ photo: CapturedCameraPhoto; send: boolean } | null> {
  const { enabled, facingMode, signal, save, visionProvider } = options;
  if (!enabled || signal.aborted) return null;
  const camera = facingMode === 'user' ? 'frontal' : 'traseira';
  const saving = save ? ' Uma cópia será salva neste dispositivo.' : '';
  if (!confirmAction(`Tirar uma foto agora com a câmera ${camera}?${saving}`) || signal.aborted) return null;

  const photo = await capture({ facingMode, signal });
  if (signal.aborted) return null;
  const send = Boolean(visionProvider && confirmAction(
    `Enviar esta foto para análise por ${visionProvider}? Cancele para manter a imagem apenas neste dispositivo.`,
  ));
  return signal.aborted ? null : { photo, send };
}
