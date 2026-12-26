# Histórico do RoboVoice Studio

## [5.1.0-experimental.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.1)

**Prévia experimental.** A [versão 5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1) continua disponível como estável.

- O classificador de perguntas locais do robô agora é compartilhado em Rust entre web, Windows e Android.
- Na web, o núcleo Rust prepara a fala, divide o texto em pausas naturais e calcula quando a boca deve mudar. A exportação de trechos longos usa síntese robótica em Rust. A codificação MP3 usa LAME em C. As duas etapas rodam fora da interface.
- O servidor local usa Rust para ler e validar WAV, calcular cortes, ajustar o volume e construir o cabeçalho. É preciso incluir `audio-core/audio-core.wasm` ao instalar o servidor.
- A edição de posição atualiza só as peças em movimento durante o arrasto. O editor de perfis reutiliza os controles de cor e voz.
- No Windows, a grade de perfis prepara os rostos visíveis e reaproveita os perfis de fábrica. Mantidos o Modo Teste e a configuração de senha por administrador.
- No Android, o processamento de PCM16 e a animação usam C++ via JNI. O APK experimental instala ao lado da versão estável, com configurações independentes. Ainda falta medir em um tablet físico.

## 5.0.1

- **Windows** — ícone do RoboVoice na janela e nos executáveis. O Modo Teste está no ZIP público, com senha definida pelo administrador de cada PC. Bloqueio do Modo Teste e encerramento do MCP após 15 minutos sem interação no painel, com duração máxima de oito horas.
- **Web** — câmera e download de fotos desligados ao reabrir a página. Confirmações separadas para capturar e enviar uma imagem. Verificação da permissão de pesquisa antes de acionar a ferramenta.
- **Site compilado** — política de segurança de conteúdo para scripts, conexões, mídias e formulários.
- **Documentação** — instruções de instalação por plataforma, manual separado e canal privado de segurança.
- **Android** — permanece na versão 4.0.0, sem alteração no APK.

## [5.0.0](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.0)

Aplicativo Windows nativo em Rust e C++, Modo Teste com MCP e ajustes de desempenho no Estúdio e no editor web.
