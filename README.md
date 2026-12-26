# RoboVoice Studio

Assistente de voz em português brasileiro com rosto animado, desenvolvido para o robô do **CEP Bairro da Juventude, em Criciúma**.

[**Abrir o site**](https://cjoaovictor955.github.io/RoboVoice/) · [**Abrir só o rosto**](https://cjoaovictor955.github.io/RoboVoice/?robo=1) · [Versões e arquivos](https://github.com/cjoaovictor955/RoboVoice/releases)

## Escolha como usar

| Plataforma | Acesso | Como começar |
| --- | --- | --- |
| Navegador | [RoboVoice Studio](https://cjoaovictor955.github.io/RoboVoice/) | Use **Conversa** para falar ou digitar. Abra o **Estúdio** para ajustar a voz. |
| Windows x64 | [Baixar o ZIP](https://github.com/cjoaovictor955/RoboVoice/releases/latest/download/RoboVoice-Windows-x64.zip) | Extraia a pasta inteira e abra `RoboVoice.exe`. O aplicativo nativo em Rust e C++ dispensa navegador e Node.js. |
| Android 6 ou superior | [Baixar o APK 4.0.0](https://github.com/cjoaovictor955/RoboVoice/releases/latest/download/robovoice-android.apk) | Instale no tablet e abra o aplicativo para iniciar no rosto. |
| Demonstração portátil | [Baixar fontes e HTML](https://github.com/cjoaovictor955/RoboVoice/releases/latest/download/RoboVoice-fontes.zip) | Extraia o ZIP e abra `ABRIR_ROBOVOICE.html`. |

## No robô

1. Em locais barulhentos, use **Por toque**. Toque em **Ouvir**, fale e toque em **Enviar**. Use **Parar** para descartar a fala.
2. Em locais tranquilos, ative a conversa contínua. Para um tablet lento, experimente o modo **Econômico** na web.
3. Teste sem chave com “Quem é você?”. Para respostas abertas, configure sua própria chave de IA. A disponibilidade da voz e do reconhecimento depende do dispositivo.

## Privacidade

Cada dispositivo mantém suas próprias configurações. Serviços online podem receber áudio, texto e, quando autorizado, imagens. No tablet compartilhado, prefira a demonstração local. Ao terminar, remova suas chaves e limpe o histórico e os arquivos salvos.

O **Modo Teste** vem no ZIP público do Windows. Para definir ou trocar a senha deste PC, clique com o botão direito em `RoboVoice-Admin.exe` e escolha **Executar como administrador**. Depois abra `RoboVoice.exe` normalmente. O MCP é opcional e começa desligado.

O pacote atual não tem assinatura digital do Windows. Confira a origem e o SHA-256 na [página da versão](https://github.com/cjoaovictor955/RoboVoice/releases/latest).

## Documentação

- [Guia de uso, personalização e servidor local](GUIA.md)
- [Tablet, apresentação e instalação](PORTABILIDADE.md)
- [Windows, Modo Teste e MCP](desktop/README.md) · [Compilação do Android](android/BUILD.md)
- [Segurança e relatos privados](SECURITY.md) · [Como contribuir](CONTRIBUTING.md) · [Histórico de versões](CHANGELOG.md)

## Código

| Pasta | Conteúdo |
| --- | --- |
| [src](src) e [server](server) | Interface web e serviços locais em TypeScript |
| [desktop](desktop) e [android](android) | Aplicativos nativos |
| [audio-core](audio-core) | Processamento de áudio em Rust e WebAssembly |
| [tests](tests) e [scripts](scripts) | Testes, medições e preparação dos pacotes |
| [docs](https://github.com/cjoaovictor955/RoboVoice/tree/main/docs) | Site compilado para o GitHub Pages |

Licença [MIT](LICENSE). A atribuição anterior de `src/App.tsx` foi preservada em [Apache 2.0](LICENSES/Apache-2.0.txt).
