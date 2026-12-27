# RoboVoice Studio · Experimental

> **5.1.0-experimental.2** em testes. Para uso diário, a [versão estável 5.0.1](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.0.1) continua disponível.

Assistente de voz em português brasileiro com rosto animado, desenvolvido para o robô do **CEP Bairro da Juventude, em Criciúma**.

[**Abrir o site**](https://cjoaovictor955.github.io/RoboVoice/) · [**Abrir só o rosto**](https://cjoaovictor955.github.io/RoboVoice/?robo=1) · [Versões e arquivos](https://github.com/cjoaovictor955/RoboVoice/releases)

## Linguagens antes e depois

**A aplicação tem 70.740 bytes a menos de TypeScript (−7,85%)** em relação à primeira prévia publicada. A contagem em `src/`, `server/` e `server.ts` caiu de 901.242 para 830.502 bytes. Com os novos testes e demais fontes do repositório, o total classificado caiu de 1.019.568 para 962.476 bytes (−5,60%).

| Linguagem | Estável 5.0.1 | Experimental 1 | Experimental 2 |
| --- | ---: | ---: | ---: |
| TypeScript | 58,17% | 56,58% | **53,56%** |
| Rust | 17,93% | 19,37% | **20,82%** |
| C++ | 3,88% | 4,06% | **4,20%** |
| C | 0,05% | 0,05% | **0,05%** |
| **Rust + C/C++** | **21,86%** | **23,47%** | **25,07%** |

O Rust agora calcula movimentos do rosto e prepara os pedidos de voz do servidor local. O C++ organiza os pulsos da voz robótica em blocos. O Estúdio, o histórico e a conversa compartilham a reprodução. A redução também inclui a consolidação de estilos em CSS e de vozes em um catálogo JSON usado pelo Rust e pela interface.

A tabela usa bytes de código, incluindo testes, e soma os valores antes de arredondar. [Medições, critérios e limites dos testes](GUIA.md#migração-gradual-para-rust-e-c).

## Como testar a versão experimental

| Plataforma | Acesso | Como começar |
| --- | --- | --- |
| Navegador | [RoboVoice Studio](https://cjoaovictor955.github.io/RoboVoice/) | Use **Conversa** para falar ou digitar. Abra o **Estúdio** para ajustar a voz. |
| Windows x64 | [Baixar o ZIP](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.2/RoboVoice-Windows-x64.zip) | Extraia a pasta inteira e abra `RoboVoice.exe`. O aplicativo nativo em Rust e C++ dispensa navegador e Node.js. |
| Android 6 ou superior | [Baixar APK experimental](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.2/robovoice-android.apk) | Instale **RoboVoice Experimental** ao lado do app estável. Cada instalação tem seus próprios dados. |
| Demonstração portátil | [Baixar fontes e HTML](https://github.com/cjoaovictor955/RoboVoice/releases/download/v5.1.0-experimental.2/RoboVoice-fontes.zip) | Extraia o ZIP e abra `ABRIR_ROBOVOICE.html`. |

## No robô

1. Em locais barulhentos, use **Por toque**. Toque em **Ouvir**, fale e toque em **Enviar**. Use **Parar** para descartar a fala.
2. Em locais tranquilos, ative a conversa contínua. Para um tablet lento, experimente o modo **Econômico** na web.
3. Teste sem chave com “Quem é você?”. Para respostas abertas, configure sua própria chave de IA. A disponibilidade da voz e do reconhecimento depende do dispositivo.

## Privacidade

Cada dispositivo mantém suas próprias configurações. Serviços online podem receber áudio, texto e, quando autorizado, imagens. No tablet compartilhado, prefira a demonstração local. Ao terminar, remova suas chaves e limpe o histórico e os arquivos salvos.

O **Modo Teste** vem no ZIP público do Windows. Para definir ou trocar a senha deste PC, clique com o botão direito em `RoboVoice-Admin.exe` e escolha **Executar como administrador**. Depois abra `RoboVoice.exe` normalmente. O MCP é opcional e começa desligado.

O pacote atual não tem assinatura digital do Windows. Confira a origem e o SHA-256 na [página da versão](https://github.com/cjoaovictor955/RoboVoice/releases/tag/v5.1.0-experimental.2).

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
