import { memo, useContext, useEffect, useState } from 'react';
import { Economy, type PowerChoice } from '../utils/economy';
import { Download, Expand, MessageCircle, MonitorSmartphone, ShieldCheck, Smartphone } from 'lucide-react';
import { getRoboVoiceRuntimeMode, isDesktopApp } from '../utils/runtimeMode';
import { NATIVE_VERSION, WINDOWS_URL } from '../utils/siteLinks';
import { isLoopbackHostname } from '../utils/voiceRuntime';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface DeviceModeBannerProps {
  power: PowerChoice;
  onPowerChange: (choice: PowerChoice) => void;
  onOpenConversation: () => void;
  onStartPresentation: () => void;
}

export const DeviceModeBanner = memo(function DeviceModeBanner({
  power, onPowerChange,
  onOpenConversation,
  onStartPresentation,
}: DeviceModeBannerProps) {
  const economical = useContext(Economy);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const runtimeMode = getRoboVoiceRuntimeMode();
  const isAppleMobile = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/iu.test(navigator.userAgent);
  const insecureRemoteAddress = typeof window !== 'undefined'
    && !window.isSecureContext
    && !isLoopbackHostname(window.location.hostname);

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setDismissed(true);
    };
    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const showInstall = runtimeMode !== 'installed' && !dismissed;

  if (runtimeMode === 'portable-file') {
    return (
      <aside className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-gradient-to-r from-cyan-400/[0.09] via-sky-400/[0.045] to-violet-400/[0.07] px-4 py-3.5 shadow-[0_16px_50px_rgba(0,0,0,.22)] sm:px-5" aria-label="Modo portátil">
        <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-cyan-300 to-violet-400" />
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/20 bg-cyan-300/10 text-cyan-200"><MonitorSmartphone className="h-5 w-5" /></span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">Modo apresentação portátil</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Este arquivo abre sem Node, VS Code ou instalação. Rosto, personalização, perfis, histórico, laboratório e a voz disponível no dispositivo funcionam localmente.</p>
            <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-100/75"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> IA em nuvem, pesquisa Web, transcrição, câmera e vozes externas precisam da versão completa em um endereço HTTPS.</p>
          </div>
        </div>
      </aside>
    );
  }

  if (insecureRemoteAddress) {
    return (
      <aside className="relative overflow-hidden rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] px-4 py-3" aria-label="Microfone indisponível neste endereço">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <p className="text-xs font-semibold text-amber-50">A interface abre, mas este endereço HTTP bloqueia voz e câmera</p>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-400">Em tablets e outros dispositivos, navegadores liberam microfone e câmera somente por HTTPS. Texto, rosto e apresentação continuam funcionando neste endereço.</p>
          </div>
        </div>
      </aside>
    );
  }



  const install = async () => {
    if (!installPrompt) return;
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setDismissed(true);
    } catch {
      // O menu do navegador continua disponível quando o prompt falha.
    } finally {
      setInstallPrompt(null);
      setInstalling(false);
    }
  };

  return (
    <aside className="rv-robot-launch" aria-label="Robô do CEP Bairro da Juventude">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-white">CEP Bairro da Juventude</h2>
        <p className="mt-0.5 text-sm text-slate-300">Toque em Ouvir, fale e toque em Enviar.</p>
        {showInstall && isAppleMobile && !installPrompt && <p className="mt-1 text-sm text-slate-300">No Safari, use Compartilhar → Adicionar à Tela de Início.</p>}
      </div>
      <div className="rv-robot-actions">
        <select className="rv-power" aria-label="Desempenho do site" value={power}
          onChange={event=>onPowerChange(event.target.value as PowerChoice)}>
          <option value="auto">Auto · {economical ? 'Econômico' : 'Normal'}</option>
          <option value="on">Econômico</option>
          <option value="off">Normal</option>
        </select>
        <button type="button" className="rv-robot-primary" onClick={onStartPresentation}>
          {!economical && <Expand size={18} aria-hidden="true" />}Apresentar
        </button>
        <a href={`./robovoice-android.apk?v=${NATIVE_VERSION}`} download={`RoboVoice-${NATIVE_VERSION}.apk`} title={`Android 6 ou superior · ${NATIVE_VERSION}`}>
          {!economical && <Download size={17} aria-hidden="true" />}Baixar APK Android
        </a>
        {isDesktopApp() ? (
          <a href="/tester/" target="_blank" rel="noopener"><MonitorSmartphone size={17} aria-hidden="true" />Modo teste</a>
        ) : (
          <a href={WINDOWS_URL} title={`Windows x64 · ${NATIVE_VERSION} · extraia o ZIP para abrir o app`}>
            {!economical && <Download size={17} aria-hidden="true" />}Baixar para PC
          </a>
        )}
        <button type="button" onClick={onOpenConversation}>
          {!economical && <MessageCircle size={17} aria-hidden="true" />}Conversar
        </button>
        {showInstall && installPrompt && <button type="button" onClick={() => void install()} disabled={installing}>
          <Smartphone size={17} aria-hidden="true" />{installing ? 'Instalando…' : 'Instalar site'}
        </button>}
      </div>
    </aside>
  );
});
