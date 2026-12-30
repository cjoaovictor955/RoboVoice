# RoboVoice Studio · Experimental

> **[5.1.0-experimental.6](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.6)** para Windows, web e HTML portátil. [Downloads e instalação](#como-testar-a-versão-experimental) · [Versão estável 5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1)

Assistente de voz em português brasileiro com rosto animado, desenvolvido para o robô do **CEP Bairro da Juventude, em Criciúma**.

[**Abrir o site**](https://cjoaovictor955.github.io/RoboVoice/) · [**Abrir o Estúdio**](https://cjoaovictor955.github.io/RoboVoice/?estudio=1) · [**Abrir só o rosto**](https://cjoaovictor955.github.io/RoboVoice/?robo=1) · [Versões e arquivos](https://github.com/cjoaovictor955/RoboVoice/releases)

## Novidades da Experimental 6

- O Modo Teste do Windows informa ao cliente MCP quais das 31 ferramentas apenas consultam o painel, quais podem substituir dados da sessão e quando é seguro repetir uma chamada. [Entenda as anotações](desktop/README.md#como-interpretar-as-anotações).
- O botão **Baixar para PC** oferece o novo pacote. O Android permanece na Experimental 5.

## Novidades da Experimental 5

- O APK abre o rosto em Canvas nativo, sem WebView. O Rust calcula o movimento da boca a partir do áudio e o app reserva espaço conforme a fala avança.
- Na web, o núcleo de áudio começa com 192 KiB de memória linear por instância. Antes eram 1.088 KiB. [Medições de memória e FPS](GUIA.md#memória-e-digitação-na-experimental-5).
- Em tablets na horizontal, **Conversar** leva ao campo de mensagem. **Apresentar** abre o rosto em tela cheia. O microfone depende de uma ação separada.
- Para usar o Estúdio offline, abra o site online uma vez e aguarde a instalação do aplicativo web concluir. Os provedores externos exigem conexão. Algumas ferramentas opcionais precisam de uma primeira abertura com internet.
- No Windows, a busca de **Histórico** vale para todas as páginas. A tela de apresentação oculta o último aviso do operador. O Modo Teste usa a senha definida no computador. Consulte as [instruções para o administrador](desktop/README.md#modo-teste).
- Para reproduzir uma prévia que ainda não tem ZIP no GitHub, defina `ROBOVOICE_DOWNLOAD_VERSION` com a versão publicada dos fontes antes de executar `npm run build`. Sem essa variável o link segue a versão de `package.json`.
- Para comparar o Estúdio com a primeira versão, passe as duas pastas web de produção a `node scripts/measureInput.cjs <pasta-antiga> dist/client 32 3 --estudio`. São medidos o primeiro campo, o editor completo, a digitação e a ida e volta à Conversa. A medição usa o Chrome e a dependência de testes indicada no [guia](GUIA.md#medição-da-abertura-e-da-digitação-na-web).

## O que mudou na web

- Abra o **Estúdio** pelo link acima para escrever uma fala sem carregar a conversa. Se o navegador oferecer atalhos para o aplicativo web instalado, escolha **Abrir Estúdio**.
- Se o site demorar para abrir, comece o roteiro no campo inicial. Quando estiver pronto, toque em **Continuar no Estúdio** ou use **Ctrl + Enter**. O texto e a seleção passam para o editor. O histórico de desfazer recomeça ali.
- Ao alternar entre Conversa e Estúdio, o site reaproveita o rosto. O editor preserva o rascunho durante a troca e mantém o desfazer do teclado enquanto você escreve.
- O núcleo Rust prepara a fala, calcula os movimentos da boca e atualiza a contagem de caracteres em roteiros longos com emojis. Em modo econômico, o rosto em repouso deixa de ser desenhado quando sai da tela. [Como medir a abertura e a digitação](GUIA.md#medição-da-abertura-e-da-digitação-na-web).

Na medição histórica da Experimental 4 no Chrome a 32×, o tempo mediano até o rosto caiu 18,7% em relação à Experimental 3. A abertura do Estúdio a partir de Conversa levou 41,9% menos tempo. A mediana das taxas de digitação passou de 10,8 para 48,5 FPS. Ainda há quedas abaixo de 30 FPS sob carga. [Resultados e método](GUIA.md#medição-da-abertura-e-da-digitação-na-web).

## Linguagens antes e depois

Da Experimental 4 para a 5, o Rust ganhou 34.850 bytes. A remoção do painel antigo do Windows ajudou a reduzir o JavaScript de 204.631 para 83.931 bytes. O TypeScript da aplicação cresceu 3.699 bytes. O total de código classificado diminuiu, o que também elevou a participação do TypeScript.

| Linguagem | Estável 5.0.1 | Experimental 1 | Experimental 2 | Experimental 3 | Experimental 4 | Experimental 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TypeScript | 58,17% | 56,58% | 53,56% | 50,35% | 49,79% | **53,12%** |
| Rust | 17,93% | 19,37% | 20,82% | 22,70% | 22,78% | **25,77%** |
| C++ | 3,88% | 4,06% | 4,20% | 4,23% | 4,07% | **4,42%** |
| C | 0,05% | 0,05% | 0,05% | 0,05% | 0,05% | **0,06%** |
| **Rust + C/C++** | 21,86% | 23,47% | 25,07% | 26,98% | 26,90% | **30,25%** |

- O Estúdio usa C++ para converter amostras de áudio e ajustar o ganho. O Rust lê WAV em blocos e prepara as palavras e os tempos da exportação JSON.
- O Rust também calcula a geometria do rosto, prepara textos para a fala e valida o histórico de ferramentas do servidor. O navegador mantém uma rota de compatibilidade sem WebAssembly.
- O site carrega os estilos conforme a tela aberta. O Windows e a web compartilham o catálogo de modelos de conversa. O APK da Experimental 5 usa o código 514.

A tabela considera os bytes classificados no repositório, incluindo os testes. Os números comparam os mesmos tipos de arquivo e excluem a cópia do site em `docs/`. [Medições e limites dos testes](GUIA.md#migração-gradual-para-rust-e-c).

## Como testar a versão experimental

| Plataforma | Acesso | Como começar |
| --- | --- | --- |
| Navegador | [RoboVoice Studio](https://cjoaovictor955.github.io/RoboVoice/) | Use **Conversa** para falar ou digitar. Abra o **Estúdio** para ajustar a voz. |
| Windows x64 | [Baixar o ZIP da Experimental 6](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.6/RoboVoice-Windows-x64.zip) | Extraia a pasta inteira e abra `RoboVoice.exe`. O aplicativo nativo em Rust e C++ dispensa navegador e Node.js. |
| Android 6 ou superior | [Baixar o APK da Experimental 5](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.5/robovoice-android.apk) | Instale **RoboVoice Experimental** ao lado do app estável. Cada instalação tem seus próprios dados. |
| Demonstração portátil | [Baixar HTML](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.6/ABRIR_ROBOVOICE.html) · [Baixar fontes e HTML](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.6/RoboVoice-fontes.zip) | Abra `ABRIR_ROBOVOICE.html` no navegador. Se baixou o ZIP, extraia os arquivos primeiro. |

## No robô

1. Em locais barulhentos, use **Por toque**. Toque em **Ouvir**, fale e toque em **Enviar**. Use **Parar** para descartar a fala.
2. Em locais tranquilos, ative a conversa contínua. Para um tablet lento, experimente o modo **Econômico** na web.
3. Teste sem chave com “Quem é você?”. Para respostas abertas, configure sua própria chave de IA. A disponibilidade da voz e do reconhecimento depende do dispositivo.

## Privacidade

Cada dispositivo mantém suas próprias configurações. Serviços online podem receber áudio, texto e, quando autorizado, imagens. No tablet compartilhado, prefira a demonstração local. Ao terminar, remova suas chaves e limpe o histórico e os arquivos salvos.

O **Modo Teste** vem no ZIP público do Windows. Para definir ou trocar a senha deste PC, clique com o botão direito em `RoboVoice-Admin.exe` e escolha **Executar como administrador**. Depois abra `RoboVoice.exe` normalmente. O MCP é opcional e começa desligado.

O pacote do Windows da Experimental 6 não tem assinatura digital. Confira a origem e compare o hash do download com o [arquivo de somas SHA-256](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.6/SHA256.txt).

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
