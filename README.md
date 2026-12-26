# RoboVoice Studio

Projeto desenvolvido para o CEP Bairro da Juventude de Criciúma.

[Site](https://cjoaovictor955.github.io/RoboVoice/) · [Windows x64](https://github.com/cjoaovictor955/RoboVoice/releases/latest/download/RoboVoice-Windows-x64.zip) · [Android](https://cjoaovictor955.github.io/RoboVoice/robovoice-android.apk) · [Fontes e HTML portátil](https://github.com/cjoaovictor955/RoboVoice/releases/latest/download/RoboVoice-fontes.zip)

Extraia o ZIP do Windows e execute **RoboVoice.exe**. O iniciador em Rust abre o servidor Node.js incluído no ZIP e a interface web em uma janela do Chrome ou Edge instalado. Em **Modo teste**, a senha libera ajustes, medições e o MCP opcional. [Configuração e compilação](desktop/README.md).

O GitHub Pages serve a interface estática. Com uma chave própria, a conversa e a transcrição vão diretamente ao provedor se ele permitir o acesso pelo navegador. Para síntese em nuvem e busca na Web, use o app Windows ou execute o servidor local. Perfis, chaves e personalizações não são transferidos automaticamente entre endereços.

## Recursos do servidor local

Aplicação local para síntese e conversa por voz, com foco em português brasileiro. O Groq pode transcrever o microfone, enquanto Groq, Cerebras, OpenRouter ou Google Gemini geram a resposta com prompt próprio, base de conhecimento, pesquisa Web e captura de foto. A fala usa voz do sistema, Azure Speech, ElevenLabs ou Groq Orpheus.

## Robô do CEP Bairro da Juventude

Para um tablet antigo, experimente primeiro **Econômico**. Com o histórico cheio, o site exibe oito falas por vez nesse modo. A pesquisa e os favoritos incluem também os itens que ainda não apareceram na tela. Use **Mostrar mais** para expandir a lista.

O ensaio adicional `node scripts/stressTablet.cjs` usa a mesma prévia e executa dois ciclos no Chrome com CPU 20× mais lenta, heap JavaScript limitado, 50 registros sintéticos e saída de voz simulada. Ele não altera o histórico do navegador pessoal.

**Personalização avançada na web** — em Conversa ou Estúdio, abra a paleta e selecione **Avançado**. Escolha uma parte, arraste o controle ou digite um valor e pressione Enter. Em Posição, desmarque o espelhamento para mudar apenas um lado. O desenho mostra o rosto leve que será aplicado. Se estiver no robô completo, Aplicar também ativa o rosto leve. Guias e os quatro estados de prévia são locais ao editor e não abrem o microfone. Use Comparar e Ver ajuste para alternar as versões. Cancelar ou Esc descarta o rascunho. Aplicar confirma a aparência neste navegador.

**Desempenho do site** — o seletor ao lado de Apresentar permite alternar entre Auto, Econômico e Normal. Auto ativa a economia quando o navegador informa até 4 GB de memória ou 4 processadores lógicos, ou em telas de toque de até 1024 px de largura na abertura. O modo econômico reduz desfoque, sombras e movimento fora da apresentação e limita a frequência de atualização da boca no Estúdio. A escolha fica neste navegador.

**Ajustes no aplicativo** — em Ajustes, abra Ajuste avançado do rosto, selecione um detalhe na lista e use a barra ou os botões de um passo. Salvar confirma as mudanças. Cancelar preserva o visual anterior. A economia em repouso vem ligada e mantém piscadas e olhares. As configurações do APK são independentes das do navegador.

**Medição local** — com o aplicativo Windows em 127.0.0.1 na porta 48763, o Chrome instalado e playwright-core disponível (ou PLAYWRIGHT_CORE apontando para sua pasta), execute `node scripts/measureStudio.cjs 12`, `node scripts/measureFace.cjs 6` e `node scripts/measureFace.cjs 6 --advanced`. Cada comando faz três rodadas com o protocolo do DevTools. Os vetores por tela indicam tempo até o conteúdo em ms, trabalho da thread principal em ms incluindo 500 ms de estabilização, elementos DOM e heap usado em MiB. A digitação mede o p95 de intervalo entre quadros em 40 entradas sintéticas. O teste de controle usa 10 movimentos de aquecimento e 80 medidos. Os limites da V8 não simulam a RAM total, o microfone ou a GPU do Android.

No tablet Android 6 ou superior, use [Baixar APK Android](https://cjoaovictor955.github.io/RoboVoice/robovoice-android.apk?v=4.0.0). Se o aparelho pertence à instituição, siga as regras dela para instalar aplicativos. O mesmo APK assinado está em `public/robovoice-android.apk`. A interface abre diretamente no rosto e funciona sem o navegador. A compilação, os testes e a chave para futuras atualizações estão descritos em [android/BUILD.md](android/BUILD.md).

O rosto leve usa íris com anéis segmentados, sobrancelhas discretas e um sorriso curto. Durante a escuta, as íris pulsam. Na fala, a abertura da boca acompanha a voz. Com a Aura em repouso, toque no rosto para ela olhar na direção do toque e piscar. O gesto usa só a posição do dedo. Segure para ouvir a última resposta desta sessão pela voz do aparelho. Antes da primeira pergunta, a Aura se apresenta para testar o som. A repetição não faz nova consulta ao modelo nem abre o microfone. Para repetir em modo contínuo, encerre a escuta primeiro. O recurso está no aplicativo e na apresentação web com o rosto leve.

Na web, abra **Personalizar rosto** para conferir olhos e cores na miniatura do editor. Selecione **Movimento** para escolher o ritmo ou **Ajustes** para regular a intensidade. Em zero, a Aura mantém a indicação visual dos turnos sem os movimentos de repouso. As animações também respeitam a preferência de movimento reduzido do navegador. No Android, use **Ajustes** para mudar a velocidade, testar a voz e ajustar o movimento.

1. Em ambiente barulhento, deixe **Conversa contínua** desativada. Toque em **Ouvir**, permita o microfone e fale quando aparecer **Ouvindo**. Toque em **Enviar** para a Aura responder. Se o Android concluir a transcrição antes, a fala fica aguardando a confirmação. **Parar** descarta a fala. **Interromper** corta a resposta.
2. Para conversar com pausas naturais, ative **Conversa contínua** em **Ajustes**. Toque em **Conversar**. Após a fala da Aura, o aplicativo aguarda meio segundo antes de reabrir o microfone. Silêncio repetido, erros e saída do app interrompem a escuta.
3. Em **Ajustes**, escolha cor, movimento, velocidade e legendas. **Digitar** funciona mesmo sem microfone. O Android fornece reconhecimento e voz em português. A disponibilidade e o uso de rede dependem dos serviços instalados.
4. Sem chave, experimente “Quem é você?” ou “Como funciona o robô?”. As respostas locais cobrem o projeto e o uso do robô. Para perguntas abertas, a opção **Usar IA da Groq nesta sessão** envia a chave, a pergunta e até três pares de mensagens anteriores diretamente à Groq. Fechar ou colocar o app em segundo plano descarta esse contexto e a chave. Evite informações pessoais.

O APK usa uma tela Android em Java, um controlador de turnos em Rust e funções C++ de animação e integração JNI. A boca acompanha a intensidade do áudio quando o sintetizador fornece PCM compatível. Caso contrário, o movimento é estimado. O app nativo tem ajustes próprios. O estúdio web mantém seus perfis, edição avançada, provedores e exportação.

## Executar localmente

Requisito: Node.js 20 ou mais recente.

Para executar o código-fonte no Windows, dê dois cliques em `INICIAR_ROBOVOICE.cmd`. Esse iniciador instala as dependências quando necessário, recompila a versão atual e não depende da execução de scripts PowerShell. O navegador só é aberto depois que a verificação `/api/health` confirma que o site está pronto, evitando a tela de conexão recusada em computadores mais lentos.

1. Instale as dependências:

   ```powershell
   npm.cmd install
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

Sem nenhuma chave, a conversa oferece digitação, resposta de demonstração local e voz do próprio dispositivo. Quando o navegador do tablet oferece reconhecimento de fala, o microfone também funciona sem Groq. Permissões de microfone e câmera continuam sendo mostradas pelo próprio navegador somente no primeiro uso — essa confirmação não pode ser removida por um site.

Use **QR Code** no topo para abrir o site em outro dispositivo ou copiar o endereço. Se o Studio estiver em execução em `localhost` ou aberto como arquivo, o QR Code aponta para o site público. Ao acessar pelo endereço de rede, ele compartilha o endereço da rede.

**Baixar ZIP** entrega o pacote pela lista de downloads do navegador no site público e em outros dispositivos da rede local. No GitHub Pages e no aplicativo Windows, o ZIP vem do GitHub Releases. No servidor local, ele é recompilado a cada pedido e o nome inclui a versão e a revisão. Na execução a partir dos fontes em `127.0.0.1` ou `localhost`, o servidor salva o pacote diretamente na pasta **Downloads** do computador e mostra o caminho confirmado na tela.

Depois de extrair o ZIP, há três formas de uso:

1. Abra `ABRIR_ROBOVOICE.html` para uma apresentação portátil. É um único arquivo com interface, estilos e código incorporados; não exige VS Code, Node.js ou terminal. Rosto, personalização e recursos locais funcionam mesmo sem servidor.
2. Execute `COMPARTILHAR_NA_REDE.cmd` em um computador e abra no tablet o endereço de rede mostrado na tela. O tablet precisa apenas de um navegador e estar no mesmo Wi-Fi.
3. Publique a aplicação em HTTPS para usar o modo instalável (PWA). No Android use **Instalar**; no iPad/iPhone, **Compartilhar → Adicionar à Tela de Início**. O aplicativo verifica a versão mais recente quando volta a ter conexão.

Por segurança dos navegadores, câmera, microfone e instalação PWA podem ser bloqueados em um endereço HTTP da rede. IA em nuvem, pesquisa, transcrição e vozes externas também dependem do servidor; o HTML único não inclui chaves privadas. Consulte [PORTABILIDADE.md](PORTABILIDADE.md) para escolher o modo correto.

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

Ative **Tirar foto sob pedido**. Quando o usuário pedir para tirar, bater ou capturar uma foto, o modelo chama `take_photo` e o navegador abre a câmera automaticamente. A primeira utilização ainda mostra a permissão obrigatória do navegador. A foto aparece no histórico e também sobre o rosto quando ele está em tela cheia. É possível baixá-la manualmente ou ativar **Salvar fotos automaticamente**.

Modelos com visão, como o Qwen 3.8 no Groq e os modelos multimodais do Gemini, podem receber a imagem para análise. A Central da IA indica quando o modelo selecionado pode analisar a imagem.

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

- Prefira `.env.local`: a chave permanece no servidor e não precisa chegar ao navegador.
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

O núcleo em `audio-core/` calcula a intensidade do microfone, analisa o espectro para sincronizar a boca, classifica fonemas em português, prepara amostras PCM para WAV e MP3 e acelera as emendas de áudio do Groq. A geração do MP3 continua a cargo do codificador existente. O site e a versão portátil incluem o WebAssembly, carregado ao usar funções de voz.

Após alterar o código Rust, use Rust 1.91.1, instale o alvo com `rustup target add wasm32v1-none` e execute `npm run build:audio-core` para atualizar os dois artefatos entregues. Rode `npm test` para conferir a equivalência das saídas.

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd start
```

## Licença e distribuição

O projeto usa a licença [MIT](LICENSE). A atribuição anterior de src/App.tsx foi preservada em [Apache 2.0](LICENSES/Apache-2.0.txt). As dependências conservam suas licenças.

Para testar o aplicativo compilado, configure PLAYWRIGHT_CORE para a instalação de playwright-core e RV_TEST_PASSWORD com a senha do build. Com a porta 48763 livre, rode `node desktop/test.mjs`. O teste abre a janela do Modo teste em um perfil temporário, confere o build, entra no painel, chama as 31 ferramentas de RoboVoice-MCP.exe por stdio e verifica o editor e o Estúdio sob restrições simuladas. Não usa microfone nem provedores externos.

O GitHub Pages publica a pasta docs da branch main. Gere os arquivos com `npm run build`, atualize docs com o conteúdo de dist/client e preserve o arquivo .nojekyll. Os pacotes do Windows e de fontes são distribuídos pelo GitHub Releases.
