# Guia do RoboVoice Studio

[Início e downloads](README.md) · [Instalação e uso portátil](PORTABILIDADE.md) · [Windows e MCP](desktop/README.md) · [Android](android/BUILD.md) · [Segurança](SECURITY.md)

## Recursos do servidor web local

Aplicação local para síntese e conversa por voz, com foco em português brasileiro. O Groq pode transcrever o microfone, enquanto Groq, Cerebras, OpenRouter ou Google Gemini geram a resposta com prompt próprio, base de conhecimento, pesquisa Web e captura de foto. A fala usa voz do sistema, Azure Speech, ElevenLabs ou Groq Orpheus.

## Robô do CEP Bairro da Juventude

Para escrever uma fala, [abra o Estúdio diretamente](https://cjoaovictor955.github.io/RoboVoice/?estudio=1). O site, o HTML portátil e os aplicativos nativos para Windows e Android estão na [Experimental 5](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.5).

Para um tablet antigo, experimente primeiro **Econômico**. Com o histórico cheio, o site exibe oito falas por vez nesse modo. A pesquisa e os favoritos incluem também os itens que ainda não apareceram na tela. Use **Mostrar mais** para expandir a lista.

O ensaio adicional `node scripts/stressTablet.cjs` usa a mesma prévia e executa dois ciclos no Chrome com CPU 20× mais lenta, heap JavaScript limitado, 50 registros sintéticos e saída de voz simulada. Ele não altera o histórico do navegador pessoal.

**Personalização avançada na web** — em Conversa ou Estúdio, abra a paleta e selecione **Avançado**. Escolha uma parte, arraste o controle ou digite um valor e pressione Enter. Em Posição, desmarque o espelhamento para mudar apenas um lado. O desenho mostra o rosto leve que será aplicado. Se estiver no robô completo, Aplicar também ativa o rosto leve. Guias e os quatro estados de prévia são locais ao editor e não abrem o microfone. Use Comparar e Ver ajuste para alternar as versões. Cancelar ou Esc descarta o rascunho. Aplicar confirma a aparência neste navegador.

**Desempenho do site** — o seletor ao lado de Apresentar permite alternar entre Auto, Econômico e Normal. Auto ativa a economia quando o navegador informa até 4 GB de memória ou 4 processadores lógicos, ou em telas de toque de até 1024 px de largura na abertura. O modo econômico reduz desfoque, sombras e movimento fora da apresentação e limita a frequência de atualização da boca no Estúdio. A escolha fica neste navegador.

**Ajustes no aplicativo** — em Ajustes, abra Ajuste avançado do rosto, selecione um detalhe na lista e use a barra ou os botões de um passo. Salvar confirma as mudanças. Cancelar preserva o visual anterior. A economia em repouso vem ligada e mantém piscadas e olhares. As configurações do APK são independentes das do navegador.

**Medição da versão web** — após `npm.cmd run build`, inicie a prévia com `npm.cmd run preview -- --host 127.0.0.1 --port 48763 --strictPort`. Em outro terminal, com Chrome instalado e `playwright-core` disponível (ou `PLAYWRIGHT_CORE` apontando para sua pasta), execute `node scripts/measureStudio.cjs 12`, `node scripts/measureFace.cjs 6` e `node scripts/measureFace.cjs 6 --advanced`. Os scripts medem tempos de tela, trabalho da thread principal, DOM e memória JavaScript. O limite de heap não reproduz a RAM total, o microfone ou a GPU do Android. Para medir o aplicativo Windows, use **Modo teste → Simular tablet → Medir editor**.

No tablet Android 6 ou superior, use [Baixar APK Android experimental](https://cjoaovictor955.github.io/RoboVoice/robovoice-android.apk?v=5.1.0-experimental.5). Se o aparelho pertence à instituição, siga as regras dela para instalar aplicativos. O mesmo APK assinado está em `public/robovoice-android.apk`. A interface abre diretamente no rosto e funciona sem o navegador. A compilação, os testes e a chave para futuras atualizações estão descritos em [android/BUILD.md](android/BUILD.md).

O rosto leve usa íris com anéis segmentados, sobrancelhas discretas e um sorriso curto. Durante a escuta, as íris pulsam. Na fala, a abertura da boca acompanha a voz. Com a Aura em repouso, toque no rosto para ela olhar na direção do toque e piscar. O gesto usa só a posição do dedo. Segure para ouvir a última resposta desta sessão pela voz do aparelho. Antes da primeira pergunta, a Aura se apresenta para testar o som. A repetição não faz nova consulta ao modelo nem abre o microfone. Para repetir em modo contínuo, encerre a escuta primeiro. O recurso está no aplicativo e na apresentação web com o rosto leve.

Na web, abra **Personalizar rosto** para conferir olhos e cores na miniatura do editor. Selecione **Movimento** para escolher o ritmo ou **Ajustes** para regular a intensidade. Em zero, a Aura mantém a indicação visual dos turnos sem os movimentos de repouso. As animações também respeitam a preferência de movimento reduzido do navegador. No Android, use **Ajustes** para mudar a velocidade, testar a voz e ajustar o movimento.

1. Em ambiente barulhento, deixe **Conversa contínua** desativada. Toque em **Ouvir**, permita o microfone e fale quando aparecer **Ouvindo**. Toque em **Enviar** para a Aura responder. Se o Android concluir a transcrição antes, a fala fica aguardando a confirmação. **Parar** descarta a fala. **Interromper** corta a resposta.
2. Para conversar com pausas naturais, ative **Conversa contínua** em **Ajustes**. Toque em **Conversar**. Após a fala da Aura, o aplicativo aguarda meio segundo antes de reabrir o microfone. Silêncio repetido, erros e saída do app interrompem a escuta.
3. Em **Ajustes**, escolha cor, movimento, velocidade e legendas. **Digitar** funciona mesmo sem microfone. O Android fornece reconhecimento e voz em português. A disponibilidade e o uso de rede dependem dos serviços instalados.
4. Sem chave, experimente “Quem é você?” ou “Como funciona o robô?”. As respostas locais cobrem o projeto e o uso do robô. Para perguntas abertas, a opção **Usar IA da Groq nesta sessão** envia a chave, a pergunta e até três pares de mensagens anteriores diretamente à Groq. Fechar ou colocar o app em segundo plano descarta esse contexto e a chave. Evite informações pessoais.

O APK usa uma tela Android em Java, um controlador de turnos em Rust e funções C++ de animação e integração JNI. A boca acompanha a intensidade do áudio quando o sintetizador fornece PCM compatível. Caso contrário, o movimento é estimado. O app nativo tem ajustes próprios. O estúdio web mantém seus perfis, edição avançada, provedores e exportação.

## Executar a versão web localmente

A execução do site a partir dos fontes requer Node.js 20 ou mais recente. Para compilar o aplicativo nativo, siga o [manual do Windows](desktop/README.md).

Para abrir o site no Windows, dê dois cliques em `INICIAR_ROBOVOICE.cmd`. Esse iniciador instala as dependências quando necessário, recompila a versão atual e dispensa scripts PowerShell. O navegador só abre depois que a verificação `/api/health` confirma que o site está pronto.

1. Instale as dependências:

   ```powershell
   npm.cmd ci
   ```

2. Copie `.env.example` para `.env.local` e preencha somente os provedores que pretende usar:

   ```dotenv
   GROQ_API_KEY=
   CEREBRAS_API_KEY=
   OPENROUTER_API_KEY=
   GEMINI_API_KEY=
   BRAVE_SEARCH_API_KEY=
   AZURE_SPEECH_KEY=
   AZURE_SPEECH_REGION=brazilsouth
   OPENAI_API_KEY=
   ELEVENLABS_API_KEY=
   ```

3. Inicie a interface e o servidor intermediário:

   ```powershell
   npm.cmd run dev
   ```

4. Abra [http://localhost:3000](http://localhost:3000).

Se o PowerShell mostrar “a execução de scripts foi desabilitada neste sistema”, use `npm.cmd` explicitamente ou o arquivo `INICIAR_ROBOVOICE.cmd`. Não é necessário reduzir a política de segurança do Windows com `Set-ExecutionPolicy`.

Se a janela do iniciador continuar aberta e o navegador não aparecer, aguarde a compilação terminar e abra manualmente [http://127.0.0.1:3000](http://127.0.0.1:3000). Uma segunda execução detecta o servidor saudável já existente e apenas reabre o endereço, sem iniciar outra cópia.

Não use `npm.cmd run preview` para testar as APIs: ele entrega somente os arquivos estáticos. O comando `npm.cmd run dev` inicia também as rotas que protegem as chaves e validam as respostas de áudio.

O servidor escuta somente em `127.0.0.1` por padrão. Não use `HOST=0.0.0.0` sem autenticação, HTTPS e limites de requisição: dispositivos da rede poderiam consumir suas cotas, e o microfone não funciona de forma confiável em uma página HTTP remota.

## Tablet, apresentação e pacote sempre atual

Para usar a versão web como aplicativo, procure **Instalar site** ou o menu de instalação do navegador. No iPad, use **Compartilhar → Adicionar à Tela de Início** no Safari.

Na versão web instalada, use **Atualizar → Verificar atualização → Reiniciar e atualizar**. Perfis, histórico e personalização continuam no mesmo dispositivo. Para atualizar o APK, baixe a versão assinada mais recente do mesmo site.

Use **Apresentar** no [RoboVoice Studio](https://cjoaovictor955.github.io/RoboVoice/) ou guarde o [atalho direto para o rosto](https://cjoaovictor955.github.io/RoboVoice/?robo=1). A apresentação mostra o rosto e os controles de voz. O site solicita que a tela fique ligada enquanto o palco está visível. Se o navegador bloquear a tela cheia nativa, o palco ocupa a área disponível. Para mudar as cores, o tamanho ou o desenho dos olhos, saia do palco e abra a paleta. Desmarque **Rosto leve para o tablet** para voltar ao rosto detalhado.

Sem nenhuma chave, a conversa oferece digitação, resposta de demonstração local e voz do próprio dispositivo. Quando o navegador do tablet oferece reconhecimento de fala, o microfone também funciona sem Groq. O navegador controla a permissão de acesso aos dispositivos.

Use **QR Code** no topo para abrir o site em outro dispositivo ou copiar o endereço. Se o Studio estiver em execução em `localhost` ou aberto como arquivo, o QR Code aponta para o site público. Ao acessar pelo endereço de rede, ele compartilha o endereço da rede.

O botão **Baixar ZIP** do site entrega os **fontes e o HTML portátil**. No GitHub Pages, o arquivo vem do GitHub Releases. No servidor web local, ele é recompilado a cada pedido e o nome inclui a versão e a revisão. Em `127.0.0.1` ou `localhost`, o servidor salva o pacote na pasta **Downloads** do computador e mostra o caminho. Para obter o aplicativo nativo, use o [download do Windows](README.md).

Depois de extrair o ZIP de fontes, há três formas de usar a versão web.

1. Abra `ABRIR_ROBOVOICE.html` para uma apresentação portátil. É um único arquivo com interface, estilos e código incorporados; não exige VS Code, Node.js ou terminal. Rosto, personalização e recursos locais funcionam mesmo sem servidor.
2. Apenas em rede isolada e sem credenciais, execute `COMPARTILHAR_NA_REDE.cmd` em um computador e abra no tablet o endereço de rede mostrado na tela. O tablet precisa apenas de um navegador e estar no mesmo Wi-Fi.
3. Publique a aplicação em HTTPS para usar o modo instalável (PWA). No Android use **Instalar**; no iPad/iPhone, **Compartilhar → Adicionar à Tela de Início**. O aplicativo verifica a versão mais recente quando volta a ter conexão.

O navegador pode limitar microfone, câmera e instalação em HTTP. O HTML portátil permite demonstrações locais. No GitHub Pages, a conversa com IA e a transcrição dependem do acesso direto aos provedores. Consulte o [guia de instalação](PORTABILIDADE.md).

## Nuvens de IA para a conversa

Na guia **Conversa por Voz**, abra a **Central da IA**, um painel expansível que reúne a configuração sem duplicá-la em outras áreas, e escolha quem gera a resposta:

| Nuvem | Modelo integrado | Acesso sem pagamento inicial | Obter chave |
|---|---|---|---|
| Groq | GPT-OSS 20B/120B e Qwen 3.8 27B | Plano gratuito sujeito a limites | [Groq Console](https://console.groq.com/keys) |
| Cerebras | GPT-OSS 120B | Crédito de avaliação gratuito após criar a conta | [Cerebras Cloud](https://cloud.cerebras.ai/) |
| OpenRouter | `openrouter/free` | Roteador de modelos gratuitos com limite diário | [OpenRouter Keys](https://openrouter.ai/settings/keys) |
| Google Gemini | Gemini Flash/Flash-Lite | Cota gratuita por modelo e região | [Google AI Studio](https://aistudio.google.com/app/apikey) |

“Grátis” significa cota, roteador gratuito ou crédito de avaliação — nunca uso ilimitado. Confira as condições atuais nas páginas oficiais: [Groq](https://console.groq.com/docs/rate-limits), [Cerebras](https://www.cerebras.ai/pricing), [OpenRouter](https://openrouter.ai/docs/faq) e [Gemini](https://ai.google.dev/gemini-api/docs/pricing).

Cada nuvem possui um cofre com até oito chaves. As chaves digitadas ficam no `sessionStorage` e desaparecem ao terminar a sessão. A chave ativa é tentada primeiro; o aplicativo só avança para a próxima quando a credencial é inválida ou revogada. Erro 429 não provoca rotação para contornar a cota.

Quando uma chave Groq está disponível, o microfone usa o Whisper para obter maior compatibilidade e precisão. Sem Groq, o aplicativo usa automaticamente o reconhecimento de fala do navegador quando ele existir; nos demais navegadores, a digitação e a voz da resposta continuam disponíveis. Uma conversa inteligente com Cerebras, OpenRouter ou Gemini precisa da chave da nuvem escolhida, enquanto o modo demonstração local permanece utilizável sem chave.

## Personalidade e conhecimento

- O **Prompt do sistema** é totalmente editável e já vem preparado para respostas faladas em português brasileiro.
- A **Base de conhecimento** aceita texto colado e importação de até seis arquivos TXT, Markdown, CSV ou JSON por vez, limitados a 1 MB cada e 32 mil caracteres no total.
- Prompt e conhecimento ficam no armazenamento local do navegador; o conteúdo é enviado à nuvem selecionada em cada turno. Não adicione segredos ou dados pessoais sem revisar a política do provedor.
- O servidor delimita a base como dados de referência, reduzindo o risco de um documento substituir as instruções da assistente.

## Editor direto da face

Na Aura Prime, use **Editar face** para transformar o próprio robô em uma área de edição. Clique e arraste olhos, sobrancelhas, ouvidos, nariz, boca, halo ou ombros para reposicionar; use a roda do mouse ou os botões `−` e `+` para redimensionar. A lixeira apenas oculta a parte: ela aparece na faixa **Ocultos** e pode ser restaurada a qualquer momento. As setas do teclado movem a seleção, e `Shift` acelera o deslocamento. O modo **Só rosto** também mantém os botões **Editar** e **Personalizar**, aplicando a edição direta apenas aos elementos faciais. O botão **Restaurar** da personalização continua recuperando todo o visual padrão, e o modo Legacy permanece preservado.

## Chamadas de ferramentas

### Foto pela câmera

Na web, a câmera e o salvamento automático começam desligados. Ative **Tirar foto sob pedido** e confirme cada captura. O navegador também pode solicitar permissão para usar a câmera. Em modelos com visão, uma segunda confirmação permite enviar a imagem ao provedor. Cancele essa segunda etapa para manter a foto no dispositivo.

A conversa permite uma solicitação de foto por pergunta e mostra até seis imagens recentes. O download em JPG é opcional. Apagar o histórico não remove cópias que já foram baixadas.

### Pesquisa na Web

Ative **Pesquisa na Web** e configure uma chave do [Brave Search API](https://api-dashboard.search.brave.com/). O modelo chama `web_search`, recebe até seis resultados atuais e os links usados aparecem abaixo da conversa. Segundo a página oficial, o plano Search inclui créditos mensais gratuitos, embora possa exigir cartão para verificação; consulte os [preços atuais](https://brave.com/search/api/).

Enquanto a consulta está em andamento, a conversa e o rosto exibem um estado animado com a busca atual. O resultado concluído informa quantas fontes foram encontradas.

## Rosto Aura e modo Legacy

O botão de paleta no cartão do rosto permite alternar entre **Rosto Aura**, a nova versão expressiva, e **Legacy**, que preserva a aparência anterior. A nova versão inclui seis formatos de rosto, seis estilos de olhos, partículas, anéis reativos e gestos neon (joinha, aceno, ideia, pensamento e coração) nas cores do perfil. Os gestos aparecem brevemente apenas quando o sentido da fala combina com eles; o editor oferece uma prévia temporária e nunca deixa um joinha preso no rosto.

As mensagens também podem ser restauradas automaticamente neste navegador com **Salvar conversa automaticamente**. Fotos e chaves de API não são incluídas nesse histórico local.

## Provedores de voz

| Provedor | Português brasileiro | Plano gratuito | Melhor uso |
|---|---|---|---|
| Voz do navegador | Depende das vozes instaladas | Sem chave ou cobrança direta | Resposta local, rápida e privada |
| Azure Speech | Sim, com vozes neurais pt-BR | F0: 500 mil caracteres de síntese por mês | Principal opção em PT-BR |
| ElevenLabs | Sim, PT-BR e PT-PT | 10 mil créditos mensais; sem licença comercial | Voz expressiva e conversa com Flash v2.5 |
| Groq Orpheus | Não; somente inglês ou árabe | Limites gratuitos de requisições e caracteres | Áudio em inglês/árabe com baixa latência |
| OpenAI TTS | Multilíngue | Serviço pago | Alternativa de síntese em nuvem |

“Gratuito” significa cota ou plano gratuito, não uso ilimitado. Consulte sempre a página atual do provedor:

- Azure Speech: [criar recurso](https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices), [preços](https://azure.microsoft.com/pricing/details/speech/), [vozes e idiomas](https://learn.microsoft.com/azure/ai-services/speech-service/language-support?tabs=tts) e [API REST](https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech).
- ElevenLabs: [chaves](https://elevenlabs.io/app/settings/api-keys), [preços](https://elevenlabs.io/pricing), [modelos](https://elevenlabs.io/docs/overview/models) e [API de síntese](https://elevenlabs.io/docs/api-reference/text-to-speech/convert).
- Groq: [chaves](https://console.groq.com/keys), [texto para voz](https://console.groq.com/docs/text-to-speech), [fala para texto](https://console.groq.com/docs/speech-to-text) e [limites](https://console.groq.com/docs/rate-limits).
- Voz do navegador: [especificação Web Speech](https://webaudio.github.io/web-speech-api/).
- Piper offline, ainda não integrado: [projeto oficial](https://github.com/OHF-Voice/piper1-gpl).
- Cartesia, ainda não integrada: [chaves](https://play.cartesia.ai/keys), [preços](https://www.cartesia.ai/pricing) e [API](https://docs.cartesia.ai/api-reference/tts/bytes).

## Conversa por voz brasileira

Na guia **Conversa por Voz**:

1. o navegador captura o microfone com cancelamento de eco, redução de ruído e ganho automático;
2. o Groq Whisper Large V3 Turbo transcreve a fala em português; o Whisper Large V3 também está disponível para gravações difíceis;
3. a nuvem escolhida responde com memória curta, prompt personalizado, conhecimento e ferramentas habilitadas;
4. a resposta é enviada ao motor de voz escolhido e a face acompanha o áudio real com análise de volume e visemas.

A detecção de voz calibra o ruído de fundo e reconhece a pausa no fim da fala. Cada gravação do Whisper tem um limite de 35 segundos. A síntese do navegador possui um temporizador de recuperação para os casos em que o sistema não dispara o evento de término.

No site, **Por toque** é o padrão. O fim da gravação, inclusive ao atingir o limite de 35 segundos, deixa o conteúdo disponível para **Enviar** ou **Descartar**. O reconhecimento do navegador pode transmitir áudio ao serviço do dispositivo durante a escuta. O segundo toque controla quando a pergunta segue para a resposta. No modo **Contínua**, faça uma pausa ao terminar de falar. A Aura volta a ouvir após a reprodução. Sair da tela cheia ou ocultar a aba cancela o turno.

Para a melhor pronúncia brasileira, use Azure Neural, ElevenLabs ou uma boa voz pt-BR instalada no sistema. O Groq continua sendo usado para a transcrição. A resposta pode vir de qualquer uma das quatro nuvens integradas; os modelos Orpheus atuais não oferecem português oficial.

O Estúdio pode consultar dinamicamente até 100 vozes disponíveis na conta ElevenLabs pela [API oficial de vozes](https://elevenlabs.io/docs/api-reference/voices/search), evitando depender de um catálogo padrão que pode mudar.

## Chaves e rotação segura

- Use `.env.local` somente no servidor pessoal em 127.0.0.1. Não compartilhe o servidor com credenciais configuradas.
- Chaves digitadas na interface ficam somente em `sessionStorage` e são removidas ao terminar a sessão.
- Os cofres de Groq, Cerebras, OpenRouter, Gemini e Brave aceitam até oito chaves cada e avançam apenas quando uma credencial está inválida ou revogada.
- O aplicativo não troca de chave em erro 429 para contornar os limites do plano.
- O ZIP inclui o código local e Android, o APK e o HTML portátil. Dependências, arquivos de ambiente locais e chaves de assinatura ficam fora da exportação.
- Nunca publique uma chave em mensagens, capturas de tela ou repositórios. Se isso acontecer, revogue-a e crie outra.

## Exportação e histórico

Áudios devolvidos por provedores externos são guardados no IndexedDB somente depois da confirmação da transação. A exportação preserva o motor selecionado; falhas de credencial não são mascaradas por uma troca silenciosa para voz robótica. Se o codificador MP3 precisar devolver WAV, a extensão do arquivo é corrigida automaticamente.

O botão **Baixar ZIP** baixa os arquivos-fonte, iniciadores para Windows/macOS/Linux, instruções, manifesto PWA e um `ABRIR_ROBOVOICE.html` recém-compilado. `EXPORTACAO_ATUAL.json` registra versão, horário e revisão do pacote.

## Verificação

### Núcleo de áudio em Rust

O núcleo em `audio-core/` calcula a intensidade do microfone, analisa o espectro, prepara PCM para WAV e processa emendas de áudio do Groq. Na voz do navegador, o Estúdio e a Conversa usam uma única chamada ao Rust por texto para indexar as palavras em UTF-16 e preparar os movimentos da boca. Se o WebAssembly ainda não estiver pronto, faltar memória linear ou o texto exceder 16.384 unidades UTF-16, o TypeScript mantém um índice próprio e calcula os movimentos sob demanda.

A exportação de MP3 usa [LAME](https://lame.sourceforge.io/) em C compilado para WebAssembly pelo pacote [@audio/encode-mp3](https://github.com/audiojs/encode/tree/main/packages/encode-mp3). O navegador envia blocos de até 16.384 amostras por canal a um Web Worker. A próxima transferência aguarda a anterior terminar. O codificador usa os bytes locais incorporados, sem enviar o áudio para um serviço. Se o navegador não puder iniciar a codificação, o arquivo sai em WAV. Os avisos do codificador e das bibliotecas estão em [public/licenses/encode-mp3](public/licenses/encode-mp3) e no HTML portátil.

Para comparar a busca e os tempos de movimento com Chrome e `playwright-core`, rode `node scripts/measureSpeech.cjs 32`. São quatro ciclos de aquecimento e vinte amostras alternadas por tamanho. A medição soma o processamento de eventos em um roteiro sintético, sem esperar a reprodução, sem voz externa e sem desenhar a interface. Para testar a exportação, compile com `npm.cmd run build` e rode `node scripts/testSpeechBrowser.cjs`. As duas verificações aceitam a variável `PLAYWRIGHT_CORE` apontando para a instalação local.

Os dois arquivos WebAssembly já vêm compilados. Inicie o servidor na raiz do projeto e mantenha `audio-core/audio-core.wasm` e `server/core/request.wasm` nos caminhos originais. O Vite incorpora o primeiro na web e no HTML portátil. O segundo só é usado pelo servidor local.

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd start
```

### Migração gradual para Rust e C++

**Experimental 3 · o que mudou**

- Ao exportar uma fala, o C++ converte as amostras em PCM16. Para WAVs com vários blocos, o Rust lê os cabeçalhos e prepara as emendas. Se o navegador recusar o WebAssembly, a aplicação mantém os caminhos de áudio e texto compatíveis.
- Na exportação JSON, o Rust grava as palavras em blocos de até 128 KiB. Se uma palavra exceder a janela de 8.192 unidades UTF-16, a interface continua do primeiro caractere pendente. O arquivo perde a indentação e preserva os campos, índices e tempos estimados.
- Ao importar fontes de conhecimento, a aplicação valida os seis arquivos permitidos antes da leitura, lê só o prefixo necessário e limita a soma a 32 mil caracteres. Na fala, o Rust trata endereços, marcadores e pausas. O navegador continua tratando emojis e ênfase.
- O servidor seleciona os campos do histórico antes de chamar o Rust. O núcleo só associa resultados válidos às chamadas autorizadas, limita o texto e verifica o formato das fotos. A conversa direta no Pages aplica as mesmas regras. No Windows, a compilação valida os modelos de `src/utils/providers.json` e gera a tabela usada pelo executável nativo.
- A conversão das formas do rosto em pixels e o desenho dos controles permanecem no navegador. O Rust calcula as posições, as escalas e as curvas. O editor avançado mantém o Canvas durante o arraste.

**Medições locais da Experimental 2 para a 3**

| Operação | Anterior | Atual |
| --- | ---: | ---: |
| PCM16 mono, 480.023 quadros | 2,144 ms | 1,059 ms |
| PCM16 estéreo, 480.023 quadros | 4,067 ms | 2,287 ms |
| PCM16 em seis canais, 480.023 quadros | 11,774 ms | 6,679 ms |
| Emenda de oito WAVs de 240 mil quadros | 6,189 ms | 4,705 ms |
| WAV com 10 mil fragmentos sintéticos | 3,230 ms | 0,183 ms |
| Criação do JSON de 50 mil palavras | 36,36 ms | 9,27 ms |
| Fala de um texto com 220 links | 0,296 ms | 0,317 ms |
| URL com 18 mil pontos seguidos de uma letra | 241,88 ms | 0,15 ms |
| 11 mil colchetes e um link incompleto | 107,83 ms | 0,24 ms |

As medianas de áudio usam 32 pares alternados após seis aquecimentos no Node 24.18. Os ensaios de JSON e fala usam 13 e 7 pares, respectivamente, após três aquecimentos, com coleta de lixo antes de cada medição. A criação do JSON inclui a mudança para o formato compacto. A fala comum com links ficou um pouco mais lenta. Os casos extremos são sintéticos. Estes tempos não incluem rede, microfone nem a gravação do arquivo em disco.

**Abertura e uso no Chrome 159**

Comparamos os dois sites estáticos locais em quatro rodadas por versão, alternando a ordem, sem cache e com o service worker bloqueado. Usamos a sequência de abertura do `scripts/measureStudio.cjs` até o Estúdio, tela de 800 × 480, CPU limitada a 12× e heap de 46 MiB. A folha de estilos principal passou de 197.893 para 146.120 bytes antes de compressão. O navegador também baixa os estilos das telas abertas.

| Mediana das quatro rodadas | Experimental 2 | Experimental 3 |
| --- | ---: | ---: |
| Abertura até renderizar a primeira tela | 2.906,5 ms | 2.515 ms |
| Abertura do Estúdio | 730 ms | 642,5 ms |
| Tempo até o quadro seguinte durante a digitação, 38ª de 40 amostras ordenadas | 23 ms | 28 ms |

A digitação ficou mais lenta nessa amostra. A variação entre rodadas foi de 20 a 39 ms antes e de 23 a 36 ms depois. O resultado depende da carga do computador e não garante esses tempos em outro aparelho.

**Ajustes no perfil de tablet**

No Chrome 159 usamos 480 × 320, heap JavaScript de 24 MiB e CPU simulada a 32×. Cada rodada mede 120 quadros em repouso e 80 alterações do controle. O teste confirma também a persistência do valor final. As colunas mostram os FPS nas três rodadas, na ordem de execução.

| Controle | Repouso | Durante o ajuste |
| --- | ---: | ---: |
| Escala dos olhos | 80,3 / 51,6 / 27,1 | 40,4 / 16 / 53,7 |
| Íris no modo avançado | 17,8 / 20,2 / 72,8 | 16,6 / 15,5 / 25,7 |

A prévia não sustentou 30 FPS em todas as rodadas. O limite de heap vale para JavaScript. A simulação não reproduz toda a RAM, a GPU ou os bloqueios de um tablet físico. Para repetir com o servidor local do projeto e Chrome instalado, defina `PLAYWRIGHT_CORE` com o caminho de `playwright-core` e execute `node scripts/measureFace.cjs 32 --tablet` e `node scripts/measureFace.cjs 32 --tablet --advanced`.

**Cobertura da prévia**

Passaram 188 testes do projeto. Comparamos 12.500 textos com a versão anterior, com e sem WebAssembly, e 549 históricos dentro do limite de 2 MiB no servidor e na rota direta. Os testes de integração usaram provedores simulados. No Windows passaram 36 testes regulares e oito testes opcionais com os componentes nativos. Verificamos o aplicativo extraído e a tela de senha do Modo Teste. O acesso autenticado ao MCP ficou fora desta rodada. No Android conferimos a assinatura, a interface JNI e as bibliotecas das três arquiteturas. Falta validar em um tablet físico.

**Experimental 2 · mudanças e testes**

- O Rust calcula as expressões, a posição dos olhos, a geometria da boca e os LEDs. A interface continua renderizando enquanto o WebAssembly é carregado. Sem ele, o navegador mantém os cálculos de compatibilidade.
- Os comandos de falar, pausar, continuar e parar do Estúdio compartilham o controle de reprodução com a conversa e o histórico. A estimativa de progresso entre eventos e a suavização do áudio usam Rust.
- A síntese de uma frase longa usa um bloco de até 512 KiB por chamada. O C++ calcula as fronteiras dos pulsos, a entonação e os coeficientes. O Rust gera as amostras. Em 264 blocos, as versões produziram as mesmas 32.168.334 posições de áudio. A maior diferença absoluta de amplitude observada foi de 4,44 × 10⁻¹⁶.
- O planejador Rust do servidor valida os parâmetros, separa o texto do Orpheus e gera as solicitações de síntese. O Node anexa a chave de API, faz a chamada HTTP e controla tempo e tamanho. O servidor precisa do módulo Rust até para gerar uma fala em nuvem. Em caso de arquivo ausente, restaure o pacote ou escolha a voz do dispositivo.
- A migração da segunda prévia afeta a web e o servidor. Os aplicativos Windows e Android foram recompilados com a nova versão. O APK instala sobre a prévia anterior, separado da versão estável.

**Ajustes rápidos no Chrome 159** — O teste `node scripts/measureFace.cjs 32 --tablet` mediu 80 mudanças na escala dos olhos por rodada, em 480 × 320, com CPU limitada a 32× e heap do JavaScript de 24 MiB. Antes da otimização do controle, nesta mesma prévia, as três rodadas deram 4,2, 4,3 e 3,8 FPS. Depois, deram 38,0, 53,4 e 49,6 FPS. O indicador recebe cada valor. Durante o arraste, a miniatura de 84 px é atualizada no máximo uma vez a cada 120 ms. Ao soltar, o perfil recebe o valor final. Os FPS medem os quadros da página. A emulação não reproduz toda a memória nem a GPU de um tablet físico.

**Recompilação para desenvolvedores**

Para o áudio e o rosto, use Rust 1.91.1 com o alvo `wasm32v1-none`. Disponibilize o Zig 0.14.1 no PATH ou defina `ROBOVOICE_ZIG` como o caminho do executável. Ele fornece o compilador C++ do projeto. Para reproduzir o planejador local desta prévia, use Rust 1.99.1 com `wasm32-unknown-unknown`. Recompile o planejador também após editar `src/utils/voices.json`. Na raiz, selecione com rustup as versões instaladas. Os testes nativos do planejador no Windows usaram Rust 1.100.1 com MSVC.

```powershell
rustup run 1.91.1-x86_64-pc-windows-msvc npm.cmd run build:audio-core
rustup run 1.99.1-x86_64-pc-windows-gnu npm.cmd run build:request-core
cargo +1.100.1-x86_64-pc-windows-msvc test --manifest-path server/core/Cargo.toml --release --locked
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

A primeira etapa atualiza `audio-core/audio-core.wasm` e a segunda atualiza `server/core/request.wasm`. A abertura do app Windows e do APK dispensa esses compiladores.

**Roteiro de uso**

No navegador, abra **Conversa**, digite “Oi, há vagas no CEP?” e confira se o robô encaminha a pergunta à equipe. Teste também “Como usar o microfone?”. Em **Estúdio**, exporte uma frase de pelo menos 100 caracteres e confirme a reprodução em MP3. Em **Perfis**, edite os olhos, a boca, a carcaça e a voz, salve e reabra o perfil. Para comparar com a estável, baixe o [pacote da 5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1).

| Módulo Rust | Uso |
| --- | --- |
| `intent.rs` | Escolhe a resposta local nos três clientes. Cada aplicativo conserva as frases e prioridades da sua interface. Na web também identifica o gesto e a expressão da fala. |
| `segments.rs` e `lib.rs` | Identificam pausas e palavras em UTF-16 e calculam o fim de cada movimento. A web consulta o instante atual mesmo após uma pausa da CPU. |
| `wav.rs` | Lê e valida os blocos RIFF, planeja cortes de silêncio, ganho e sobreposição no servidor. O Node mantém o áudio e passa blocos ao Rust. |
| `synth.rs` | Sintetiza os pulsos da voz robótica em um worker de até 512 KiB por bloco. O áudio final continua ocupando memória proporcional à duração. |

A síntese experimental começa com 24 pulsos estimados quando o navegador oferece os recursos necessários. Fora desses limites ou se o worker falhar, o Estúdio mantém o sintetizador Web Audio. A duração foi preservada nas comparações. A forma de onda pode variar. No Chrome 159, um texto de 296 caracteres com 1.142.190 amostras passou de 665,7 para 14,9 ms de geração e de 1.698,6 para 82,5 ms com CPU emulada a 32×. Foram três medições após um aquecimento. A limitação do Chrome pode afetar a página e o worker de formas diferentes.

Os testes locais do Android rodaram na JVM do Windows. Em 9.680 perguntas, as respostas coincidiram com as anteriores. Em 640.020 poses, os 12 valores comparados permaneceram idênticos. A classificação local passou de 5,45 para 0,80 µs na mediana. A pose em repouso econômico passou de 19,0 para 40,2 ns, incluindo a chamada JNI. Esses resultados não medem um dispositivo Android.

No Windows, a mediana de CPU para rolar seis perfis padrão e 50 personalizados passou de 1,19 para 0,43 ms por quadro em 800 × 480. O teste compara a preparação da grade e a conversão das formas em triângulos. A etapa de exibição na GPU fica fora da medição.

A comparação do README usa os tamanhos dos objetos Git nas seis versões da tabela. O gráfico do GitHub pode levar algum tempo para atualizar.

| Código | 5.0.1 | Experimental 1 | Experimental 2 | Experimental 3 | Experimental 4 | Experimental 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rust, C e C++ | 378.230 bytes | 423.034 bytes | 450.467 bytes | 497.169 bytes | 515.607 bytes | 553.555 bytes |
| TypeScript classificado | 1.006.295 bytes | 1.019.568 bytes | 962.476 bytes | 927.742 bytes | 954.416 bytes | 972.109 bytes |
| TypeScript em `src/`, `server/` e `server.ts`, incluindo declarações | 904.777 bytes | 901.242 bytes | 830.502 bytes | 782.739 bytes | 802.669 bytes | 806.368 bytes |
| Todas as linguagens classificadas | 1.730.019 bytes | 1.802.089 bytes | 1.797.159 bytes | 1.842.586 bytes | 1.916.788 bytes | 1.829.988 bytes |

Na quarta prévia, o núcleo Rust aumentou 18.438 bytes e o WebAssembly passou de 55.687 para 62.409 bytes. O TypeScript classificado aumentou 26.674 bytes, dos quais 19.930 na aplicação. Os percentuais usam o tamanho dos arquivos do Git, incluindo testes e scripts, sem os artefatos do Pages em `docs/`. A integração com o navegador e as alternativas para funcionar sem WebAssembly permanecem em TypeScript.

Entre a primeira e a segunda prévias, o código nativo aumentou 27.433 bytes. A redução de 70.740 bytes de TypeScript na aplicação inclui a eliminação de lógica repetida, o agrupamento de estilos em CSS e o catálogo compartilhado de vozes em JSON. O CSS cresceu 23.204 bytes. O catálogo ocupa 7.771 bytes. A redução líquida do TypeScript classificado, contando também os testes, foi de 57.092 bytes.

Da segunda para a terceira prévia, o código em Rust, C e C++ cresceu 46.702 bytes. A aplicação perdeu 47.763 bytes de TypeScript. A redução líquida no repositório, contando os testes, foi de 34.734 bytes (−3,61%). O CSS cresceu 33.459 bytes. Parte dos dados de modelos e ferramentas passou para JSON. Os percentuais descrevem a composição dos fontes. O tempo de execução é medido à parte.

Para reproduzir, use `git ls-tree -rl` com `1c350fe`, `v5.1.0-experimental.1`, `v5.1.0-experimental.2`, `v5.1.0-experimental.3`, `v5.1.0-experimental.4` e `v5.1.0-experimental.5`. Exclua a saída publicada em `docs/`. Some os arquivos `.ts` e `.tsx`, exceto `.d.ts`, para o TypeScript classificado. Some `.rs` para Rust, `.cpp` e os cabeçalhos `voice_fx.h` e `voice_media.h` para C++ e `rvdsp.h` para C. O denominador inclui ainda `.js`, `.mjs`, `.cjs`, `.java`, `.ps1`, `.css`, `.html`, `.cmd` e `.sh`. Divida os bytes de cada grupo pelo total da coluna e multiplique por 100 antes de arredondar.

As interfaces continuam no React para a web, no egui para o Windows e nas APIs de visualização do Android. O projeto troca os cálculos por trás das telas em etapas (Strangler Fig). O objetivo é reduzir trabalho e uso de memória no aparelho. A porcentagem de cada linguagem no repositório não mede esses custos.

| Caminho | O que mudou | Como verificar |
| --- | --- | --- |
| Estúdio e Conversa | Um índice por fala substitui a busca desde o começo do texto. O Rust prepara os movimentos em lote. | Compare a rota WebAssembly e a alternativa em TypeScript com `tests/speechPlan.test.ts`. |
| MP3 | A conversão em C roda fora da interface e recebe um bloco por vez. | Decodifique o download no Chrome com e sem WebAssembly. Confira a extensão e a duração. |
| Personalização | Durante o gesto, só as peças selecionadas mudam de posição. O React recebe a posição final. | Arraste o olho com o espelhamento ligado, solte, desfaça, refaça e salve. |
| Windows | O Rust reaproveita os parâmetros do rosto durante o desenho. | Rode a [medição da CPU](desktop/README.md#medição-do-desenho-em-cpu). |
| Android | O C++ calcula o pico de PCM16 por JNI a partir de 256 bytes. O Java mantém a comunicação com o sistema e reúne amostras incompletas. | Siga o [guia de compilação](android/BUILD.md) com `-TestNative` e `-CheckAndroid`. O segundo comando não substitui o APK assinado. |

**Medição local a partir da versão 5.0.1** — Chrome 159, CPU limitada a 32×. Os valores abaixo são medianas em milissegundos de processamento acumulado por texto. A implementação original já calculava os movimentos de cada palavra em Rust, mas repetia a busca do início do texto a cada evento.

| Palavras | Versão original | Índice em TypeScript | Lote em Rust/WASM |
| ---: | ---: | ---: | ---: |
| 72 | 8,2 | 4,4 | 2,4 |
| 288 | 69,4 | 15,4 | 4,8 |
| 1.152 | 830,1 | 57,3 | 18,5 |

**Próximos gargalos** — No ajuste horizontal do olho a 32×, a mediana entre quadros passou de 108–110 ms para 66–68 ms. A meta de 30 FPS pede cerca de 33 ms. Antes de trocar o renderizador, meça separadamente o tratamento do gesto, o recálculo de estilo e a pintura. No tablet, compare o mesmo áudio em Java e JNI, incluindo o tempo de cópia e o consumo de memória. Avalie Slint ou Compose em uma tela isolada somente depois de medir abertura, memória e resposta ao toque na interface atual.

Para migrar o próximo módulo, preserve uma entrada comum, compare saídas para os mesmos dados e teste falha ou indisponibilidade do código nativo. Confira a compilação e os testes de cada plataforma afetada antes de retirar a rota anterior. A voz do sistema, as permissões e o armazenamento continuam sob responsabilidade de cada plataforma.

### Medição da abertura e da digitação na web

O tablet abre a conversa por padrão. Para começar a digitar diretamente, use **Abrir Estúdio** nos atalhos do aplicativo web instalado ou acrescente `?estudio=1` ao endereço. Esse acesso dispensa o carregamento da conversa. Para reabrir sem rede, abra o atalho online depois da instalação e deixe o editor carregar para preencher o cache. A limpeza do cache remove os arquivos locais. Em uma tela estreita com abertura padrão, o navegador mostra primeiro a navegação e o rosto. A conversa carrega em seguida e o Estúdio pode ser preparado durante o tempo ocioso. A apresentação direta com `?robo=1` mantém prioridade para os controles de voz. A troca entre Conversa e Estúdio reaproveita o rosto.

Em conexões lentas, o campo inicial aceita o roteiro antes da montagem da interface. Ao tocar ou escrever nele, a aba aguarda **Continuar no Estúdio** ou **Ctrl + Enter**. O texto e a seleção passam ao editor. O desfazer recomeça no novo campo. Se houver uma atualização automática com roteiro editado, o site aguarda a próxima abertura. Copie o texto antes de fechar ou reiniciar a aba. O rascunho permanece na memória.

No Estúdio, o campo conserva a seleção e o histórico de desfazer do teclado. Cada edição atualiza o rascunho. O React redesenha os controles quando uma mudança afeta as ações disponíveis, o limite ou a direção vocal. Textos comuns usam o comprimento da própria string. Para textos longos com pares substitutos, o contador usa o núcleo Rust quando disponível. Esse núcleo também prepara as palavras, os movimentos da boca e os tempos de síntese. O navegador tem uma alternativa para a ausência de WebAssembly.

Para testar os algoritmos de texto, fonemas, intenções e transcrição no computador, rode `cargo test --manifest-path audio-core/Cargo.toml --locked --test host`. Esse alvo não precisa do Zig. Para testar a integração com o navegador depois de alterar Rust ou C++, recompile o WebAssembly com `npm run build:audio-core` antes do build web.

Para reproduzir a comparação, use o Chrome e disponibilize o pacote `playwright-core` localmente ou aponte `PLAYWRIGHT_CORE` para ele. Guarde o conteúdo de `dist/client` da versão anterior em uma pasta separada, por exemplo `build/anterior`. Na versão em teste, execute os comandos abaixo.

```sh
npm run build
node scripts/testStudioInput.cjs
node scripts/measureStudio.cjs 12 --compare build/anterior dist/client
node scripts/measureTyping.cjs build/anterior dist/client
node scripts/measureInput.cjs build/anterior dist/client 32 3
node scripts/measureInput.cjs build/anterior dist/client 32 3 --direto
```

O ensaio de abertura alterna quatro execuções por versão em 800 × 480, sem cache HTTP nem service worker. Os valores de `ready` usam dois callbacks de quadro após a montagem de cada elemento. `rosto` e `conversa` contam desde o início da navegação. `troca` conta do clique em Estúdio até o campo do roteiro. `typing` é o percentil 95 dos intervalos entre quadros em 40 edições simuladas. A opção 12 indica a desaceleração de CPU. O campo `limit` mede o limite do heap JavaScript em MiB.

O segundo ensaio compara dez pares após dois aquecimentos. Ele mede o processamento de 160 eventos e suas microtarefas, sem desaceleração, pintura ou teclado físico. Nenhum dos dois ensaios mede a latência de um provedor de voz.

### Memória e digitação na Experimental 5

O APK usa Canvas nativo. Uma WebView antiga não participa do desenho do rosto. No Android, a síntese entrega áudio PCM16 ao aplicativo. O Rust calcula os picos em janelas de 50 ms e o Java guarda três níveis de abertura por palavra, em páginas de 15 segundos. O áudio bruto não fica guardado nesse cálculo.

| Duração do áudio | Alocação Java anterior | Experimental 5 |
| --- | ---: | ---: |
| Sem áudio | 6.056 bytes | 24 bytes |
| 5 s | 6.056 bytes | 536 bytes |
| 30 s | 6.056 bytes | 952 bytes |
| 150 s | 6.056 bytes | 4.280 bytes |

Ensaio no Windows com JDK 17 e heap de 32 MiB, usando blocos mono de 100 ms a 16 kHz. O cálculo de uma fala de 5 segundos passou de cerca de 7 para 17 microssegundos na mediana de três repetições. O custo extra inclui o processamento via JNI. O ensaio mede a rotina da animação, sem o restante do processo e sem o motor de voz do tablet. [Como reproduzir](android/BUILD.md#testes-locais-e-apk).

Na web, a memória linear inicial do núcleo WebAssembly passou de 1.088 para 192 KiB por instância. O tamanho pode crescer durante o uso. Esse valor não indica a RAM física ocupada pelo navegador.

Para investigar quedas, execute `node scripts/measureInput.cjs <pasta-anterior> dist/client 32 3 --memoria`. O teste compara 55 teclas no Chrome com tela de 800 × 480 e limite de heap de 46 MiB. O rastreamento acrescenta trabalho. Em três pares da Experimental 5 antes e depois do ajuste de memória, não houve coleta de lixo registrada na thread principal durante a digitação. Após o ajuste, as médias foram 50,7, 9,2 e 11,1 FPS. Os piores segundos tiveram 14, 5 e 8 quadros. O teste não garantiu 30 FPS. Essas medições não identificam a causa dos 19 FPS da rodada histórica nem medem a temperatura do tablet.

**Comparação com a versão 3.4.5.** Em um par adicional no Chrome 159 a 32×, sem rastreamento de memória, o primeiro campo apareceu em 10,47 s na 3.4.5 e em 1,36 s na Experimental 5. O Estúdio completo levou 10,47 s e 8,18 s. Ao digitar 55 caracteres, as médias foram 3,7 e 28 FPS, com 2 e 13 quadros no pior segundo. O percentil 95 entre entrada e próximo quadro passou de 221 para 21 ms. É uma amostra isolada. O ensaio completo com `--estudio` excedeu 90 segundos ao abrir a Conversa na 3.4.5. A repetição mediu apenas a abertura e a digitação, sem comparar a troca de tela.

### Resultados da Experimental 4 a 32×

O `measureInput.cjs` usa o Chrome 159, janela de 800 × 480 com toque, serviço local, cache desativado e 46 MiB de limite do heap JavaScript. A CPU foi desacelerada 32 vezes. Cada medição reúne três pares em ordem alternada, com 55 teclas programadas a dez por segundo após 390 caracteres. O script verifica o texto final. Os quadros são oportunidades de desenho do navegador medidas com `requestAnimationFrame`. O limite de heap não simula toda a RAM nem a GPU de um tablet.

| Mediana | Experimental 3 publicada | Experimental 4 |
| --- | ---: | ---: |
| Rosto na abertura padrão | 7.150 ms | 5.814 ms |
| Conversa na abertura padrão | 9.947 ms | 8.671 ms |
| Clique em Estúdio até o editor | 2.234 ms | 1.299 ms |
| FPS médios ao digitar | 10,8 | 48,5 |
| Menor número de quadros em uma janela de um segundo | 9 | 30 |
| Intervalo entre quadros no P95 | 110 ms | 52 ms |
| Evento de entrada até o próximo quadro no P95 | 27 ms | 23 ms |

As três rodadas da Experimental 4 deram 48,5 / 48,5 / 42,4 FPS médios. A contagem no pior segundo de cada rodada foi 30 / 33 / 19. O intervalo P95 representa o tempo abaixo do qual ficam 95% dos intervalos entre quadros. O tempo de entrada começa no evento do campo e termina na próxima oportunidade de pintura. A tela física fica fora da medição.

**Comparação com o protótipo local seguinte à Experimental 3.** Esse protótipo já tinha o atalho direto do Estúdio, mas ainda não tinha o campo inicial. A opção `--direto` exige dois builds com esse atalho. O teste insere “Olá!” após dois quadros, espera outros dois e confirma o roteiro no editor completo. São tempos até a primeira edição visível, sem contar a confirmação manual. O protótipo não foi publicado.

| Mediana | Protótipo local | Experimental 4 |
| --- | ---: | ---: |
| Primeira edição pelo atalho | 9.712 ms | 5.770 ms |
| Rosto na abertura padrão | 6.702 ms | 6.215 ms |
| Conversa na abertura padrão | 9.277 ms | 8.773 ms |
| Clique em Estúdio até o editor | 1.339 ms | 1.315 ms |
| FPS médios ao digitar | 11,9 | 48,2 |
| Intervalo entre quadros no P95 | 123 ms | 53 ms |
| Evento de entrada até o próximo quadro no P95 | 29 ms | 24 ms |

Neste segundo comparativo, a digitação chegou a 50, 37 e 48,2 FPS médios na Experimental 4. Em um ensaio separado com a página já aberta, substituímos o conteúdo inteiro 40 vezes, uma por quadro. A mediana do tempo médio por quadro passou de 58 para 51 ms, cerca de 19,6 FPS no final. O P95 piorou de 80 para 106 ms. Ainda há travamentos sob carga. Não há garantia de 30 FPS mínimos.

## Licença e distribuição

O projeto usa a licença [MIT](LICENSE). A atribuição anterior de src/App.tsx foi preservada em [Apache 2.0](LICENSES/Apache-2.0.txt). As dependências conservam suas licenças.

Para validar o pacote nativo do Windows, siga a seção [Verificação do pacote](desktop/README.md#verificação-do-pacote). O script `desktop/verify-native.ps1` abre a janela em um perfil de teste isolado e executa `desktop/test-native.ps1` para conferir as 31 ferramentas MCP. O painel web antigo foi aposentado. A porta 48763 serve apenas para testar o site quando você inicia a prévia. Use o laboratório no aplicativo Windows para acessar o MCP.

O GitHub Pages publica a pasta docs da branch main. Gere os arquivos com `npm run build`, atualize docs com o conteúdo de dist/client e preserve o arquivo .nojekyll. Os pacotes do Windows e de fontes são distribuídos pelo GitHub Releases.
