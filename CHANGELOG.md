# Histórico do RoboVoice Studio

## [5.1.0-experimental.6](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.6)

- As 31 ferramentas do MCP local do Windows declaram os quatro indicadores de leitura, substituição ou descarte de dados, repetição e acesso externo. O cliente recebe os indicadores em `tools/list`.
- As descrições esclarecem o que acontece ao redefinir medições, substituir a cópia de ajustes e encerrar uma simulação. A autorização do Modo Teste permanece a mesma.
- Os links do Windows e do Android usam versões independentes. O APK continua na Experimental 5.

## [5.1.0-experimental.5](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.5)

- Android, Windows, web, HTML portátil e fontes têm a mesma versão experimental. Confira os arquivos em `SHA256.txt`.
- No Android, Rust calcula a abertura da boca com blocos PCM16. As páginas de 15 segundos são criadas sob demanda. O APK nativo mantém o pacote experimental e usa o código 514.
- A memória linear inicial do WebAssembly de áudio caiu de 1.088 para 192 KiB. O teste de digitação aceita `--memoria` para verificar coletas de lixo no pior segundo.

- Removido o painel de navegador anterior do Windows. A prévia web na porta 48763 volta a oferecer o download para PC. O Modo Teste e o MCP continuam disponíveis no aplicativo nativo.
- O diagnóstico do Windows recebe apenas 48 bytes de métricas por bloco de áudio. Os comandos de processamento que devolvem o áudio continuam compatíveis.
- O Windows lê os perfis e o histórico sob demanda. O editor só guarda uma cópia para desfazer após uma alteração real. A apresentação oculta avisos anteriores do operador.
- A busca local abrange todas as páginas. A gravação do histórico volta a ser tentada após falha, inclusive quando se repete a mesma fala.
- Na exportação do Windows, C++ monta o WAV diretamente no bloco de saída. Rust o grava sem duplicar esse bloco. No navegador, o processo de síntese reaproveita o módulo já compilado.
- O núcleo de áudio reúne a análise de voz e o planejamento de fonemas e prazos. Pausar e retomar a fala preserva o ponto da animação.
- A interface do tablet abre o campo de mensagem pelo botão **Conversar**, carrega ferramentas visuais sob demanda e guarda os arquivos essenciais do Estúdio para uso offline após concluir a instalação.
- No servidor, a validação de chamadas de ferramentas passou para Rust. Os pedidos de voz e conversa da Groq compartilham o tratamento de falhas e limites de espera.

## [5.1.0-experimental.4](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.4)

**Prévia da web e do HTML portátil.** Os [instaladores do Android e do Windows](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.3) continuam na Experimental 3. A [versão estável](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1) continua sendo a 5.0.1.

- O primeiro campo de roteiro aceita texto enquanto a interface carrega. **Continuar no Estúdio** ou **Ctrl + Enter** leva o texto e a seleção ao editor. O desfazer recomeça após a transferência.
- O site evita reiniciar automaticamente uma aba com roteiro editado. Se o módulo principal falhar, a tela inicial mantém o texto disponível para cópia.
- Em modo econômico, a prévia do rosto ocioso sai do desenho quando fica fora da tela no Estúdio. A animação volta ao rolar até o rosto.
- O atalho **Abrir Estúdio** entra direto no editor e permite reabrir a tela sem rede depois que o aplicativo web instalado tiver carregado os arquivos em cache.
- A troca entre Estúdio e Conversa reaproveita o rosto. Os ajustes de voz e da assistente carregam quando o usuário abre os painéis.
- O editor preserva a seleção e a composição de acentos. O contador trata cada par substituto UTF-16 como um único ponto de código.
- O Rust trata formatação de texto e emojis, calcula os tempos de síntese, prepara índices de palavras e organiza os movimentos da boca. O contador incremental evita reprocessar um roteiro longo ao editar as pontas.

## [5.1.0-experimental.3](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.3)

**Experimental.** A versão estável continua sendo a [5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1).

- O Estúdio converte áudio PCM16 e ajusta o ganho em C++. O Rust processa WAV fragmentado e exporta roteiros em páginas JSON com as mesmas palavras, índices e tempos. O JSON passou a ser compacto.
- A fala usa Rust para tratar links, listas e pausas. A importação da base de conhecimento valida todos os arquivos e interrompe a leitura quando o conteúdo chega a 32 mil caracteres.
- A geometria da boca, das pupilas e dos indicadores de voz passou para o núcleo Rust. Perfis, histórico e configurações de voz agora compartilham controles e estilos carregados por tela.
- O servidor usa Rust na preparação do histórico de ferramentas, das solicitações e dos resultados de busca. Corrigimos erros 500 causados por campos extras e texto Unicode incompleto no histórico.
- A compilação nativa do Windows valida os modelos no catálogo usado pela web. O APK usa o código 512 e mantém o pacote experimental separado da versão estável.
- O TypeScript classificado passou de 53,56% para 50,35%. Rust, C e C++ juntos passaram de 25,07% para 26,98%. [Critérios e ensaios](GUIA.md#migração-gradual-para-rust-e-c).

## [5.1.0-experimental.2](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.2)

**Prévia experimental.** A [5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1) continua estável.

- O Estúdio, a conversa e o histórico compartilham o controle de reprodução e cancelamento. O Rust calcula a amplitude, a duração dos movimentos da boca e o progresso entre eventos de voz.
- As prévias e o rosto usam Rust para calcular os olhos, a boca, os LEDs e o equalizador. O navegador mantém um caminho local quando o WebAssembly está indisponível.
- Na exportação offline, o C++ organiza até 131.072 amostras por chamada e o Rust sintetiza cada pulso.
- O servidor local usa `server/core/request.wasm` para preparar pedidos de voz. Os parâmetros de síntese seguem o catálogo compartilhado em `src/utils/voices.json`. A autenticação e a conexão HTTP ficam no Node.
- O lockfile do npm volta a registrar corretamente a dependência `event-target-shim` 5.0.1. O Android experimental usa o código de versão 511.
- Nos ajustes rápidos, o indicador acompanha o controle durante o arraste. A miniatura é atualizada no máximo uma vez a cada 120 ms e recebe o valor final ao soltar.
- O TypeScript da aplicação caiu 7,85% em bytes. A [comparação](README.md#linguagens-antes-e-depois) também mostra os testes e o código nativo.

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
