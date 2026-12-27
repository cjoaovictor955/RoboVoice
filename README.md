# RoboVoice Studio · Experimental

> **Web e HTML portátil 5.1.0-experimental.4** em testes. Os aplicativos para Android e Windows permanecem na [5.1.0-experimental.3](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.3). Para uso diário, a [versão estável 5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1) continua disponível.

Assistente de voz em português brasileiro com rosto animado, desenvolvido para o robô do **CEP Bairro da Juventude, em Criciúma**.

[**Abrir o site**](https://cjoaovictor955.github.io/RoboVoice/) · [**Abrir o Estúdio**](https://cjoaovictor955.github.io/RoboVoice/?estudio=1) · [**Abrir só o rosto**](https://cjoaovictor955.github.io/RoboVoice/?robo=1) · [Versões e arquivos](https://github.com/cjoaovictor955/RoboVoice/releases)

## O que mudou na web

- Abra o **Estúdio** pelo link acima para escrever uma fala sem carregar a conversa. Se o navegador oferecer atalhos para o aplicativo web instalado, escolha **Abrir Estúdio**.
- Se o site demorar para abrir, comece o roteiro no campo inicial. Quando estiver pronto, toque em **Continuar no Estúdio** ou use **Ctrl + Enter**. O texto e a seleção passam para o editor. O histórico de desfazer recomeça ali.
- Ao alternar entre Conversa e Estúdio, o site reaproveita o rosto. O editor preserva o rascunho durante a troca e mantém o desfazer do teclado enquanto você escreve.
- O núcleo Rust prepara a fala, calcula os movimentos da boca e atualiza a contagem de caracteres em roteiros longos com emojis. Em modo econômico, o rosto em repouso deixa de ser desenhado quando sai da tela. [Como medir a abertura e a digitação](GUIA.md#medição-da-abertura-e-da-digitação-na-web).

No Chrome a 32×, o tempo mediano até o rosto caiu 18,7% em relação à Experimental 3. A abertura do Estúdio a partir de Conversa levou 41,9% menos tempo. A mediana das taxas de digitação passou de 10,8 para 48,5 FPS. Ainda há quedas abaixo de 30 FPS sob carga. [Resultados e método](GUIA.md#medição-da-abertura-e-da-digitação-na-web).

## Linguagens antes e depois

Entre as experimentais 3 e 4, o Rust cresceu **18.438 bytes**. A aplicação ganhou **19.930 bytes de TypeScript** com a integração, a divisão dos painéis e a recuperação de rascunhos. O percentual de TypeScript caiu porque o total de arquivos classificados cresceu mais. Os três módulos JavaScript de entrada, Conversa e Estúdio passaram de 255.696 para 214.424 bytes somados, sem compressão. Essa soma não inclui bibliotecas, módulos opcionais ou o WebAssembly.

| Linguagem | Estável 5.0.1 | Experimental 1 | Experimental 2 | Experimental 3 | Experimental 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 58,17% | 56,58% | 53,56% | 50,35% | **49,79%** |
| Rust | 17,93% | 19,37% | 20,82% | 22,70% | **22,78%** |
| C++ | 3,88% | 4,06% | 4,20% | 4,23% | **4,07%** |
| C | 0,05% | 0,05% | 0,05% | 0,05% | **0,05%** |
| **Rust + C/C++** | **21,86%** | **23,47%** | **25,07%** | **26,98%** | **26,90%** |

- O Estúdio usa C++ para converter amostras de áudio e ajustar o ganho. O Rust lê WAV em blocos e prepara as palavras e os tempos da exportação JSON.
- O Rust também calcula a geometria do rosto, prepara textos para a fala e valida o histórico de ferramentas do servidor. O navegador mantém uma rota de compatibilidade sem WebAssembly.
- O site carrega os estilos conforme a tela aberta. O Windows e a web compartilham o catálogo de modelos de conversa. O APK da Experimental 3 usa o código 512.

A tabela considera os bytes classificados no repositório, incluindo os testes. Os números comparam os mesmos tipos de arquivo e excluem a cópia do site em `docs/`. [Medições e limites dos testes](GUIA.md#migração-gradual-para-rust-e-c).

## Como testar a versão experimental

| Plataforma | Acesso | Como começar |
| --- | --- | --- |
| Navegador | [RoboVoice Studio](https://cjoaovictor955.github.io/RoboVoice/) | Use **Conversa** para falar ou digitar. Abra o **Estúdio** para ajustar a voz. |
| Windows x64 | [Baixar o ZIP da Experimental 3](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.3/RoboVoice-Windows-x64.zip) | Extraia a pasta inteira e abra `RoboVoice.exe`. O aplicativo nativo em Rust e C++ dispensa navegador e Node.js. |
| Android 6 ou superior | [Baixar o APK da Experimental 3](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.3/robovoice-android.apk) | Instale **RoboVoice Experimental** ao lado do app estável. Cada instalação tem seus próprios dados. |
| Demonstração portátil | [Baixar HTML](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.4/ABRIR_ROBOVOICE.html) · [Baixar fontes e HTML](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.4/RoboVoice-fontes.zip) | Abra `ABRIR_ROBOVOICE.html` no navegador. Se baixou o ZIP, extraia os arquivos primeiro. |

## No robô

1. Em locais barulhentos, use **Por toque**. Toque em **Ouvir**, fale e toque em **Enviar**. Use **Parar** para descartar a fala.
2. Em locais tranquilos, ative a conversa contínua. Para um tablet lento, experimente o modo **Econômico** na web.
3. Teste sem chave com “Quem é você?”. Para respostas abertas, configure sua própria chave de IA. A disponibilidade da voz e do reconhecimento depende do dispositivo.

## Privacidade

Cada dispositivo mantém suas próprias configurações. Serviços online podem receber áudio, texto e, quando autorizado, imagens. No tablet compartilhado, prefira a demonstração local. Ao terminar, remova suas chaves e limpe o histórico e os arquivos salvos.

O **Modo Teste** vem no ZIP público do Windows. Para definir ou trocar a senha deste PC, clique com o botão direito em `RoboVoice-Admin.exe` e escolha **Executar como administrador**. Depois abra `RoboVoice.exe` normalmente. O MCP é opcional e começa desligado.

O pacote do Windows da Experimental 3 não tem assinatura digital. Confira a origem e o SHA-256 na [página da versão](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.3).

## Documentação

- [Guia de uso, personalização e servidor local](GUIA.md)
- [Tablet, apresentação e instalação](PORTABILIDADE.md)
- [Windows, Modo Teste e MCP](desktop/README.md) · [Compilação do Android](android/BUILD.md)
- [Segurança e relatos privados](SECURITY.md) · [Como contribuir](CONTRIBUTING.md) · [Histórico de versões](CHANGELOG.md)

## Código

| Pasta | Conteúdo |
| --- | --- |
| [src](src) e [server](server) | Interface React, serviços locais e planejamento de voz em Rust |
| [desktop](desktop) e [android](android) | Aplicativos nativos |
| [audio-core](audio-core) | Áudio e animação em Rust e C++ compilados para WebAssembly |
| [tests](tests) e [scripts](scripts) | Testes, medições e preparação dos pacotes |
| [docs](https://github.com/cjoaovictor955/RoboVoice/tree/main/docs) | Site compilado para o GitHub Pages |

Licença [MIT](LICENSE). A atribuição anterior de `src/App.tsx` foi preservada em [Apache 2.0](LICENSES/Apache-2.0.txt).
