# RoboVoice em computadores, tablets e apresentações

No Windows x64, selecione **Baixar para PC**, extraia o ZIP e abra RoboVoice.exe. Consulte [Modo teste e MCP](desktop/README.md). O aplicativo Windows e o site no GitHub Pages oferecem o pacote de fontes da última versão publicada em GitHub Releases.

O botão **Baixar ZIP** do site público entrega o arquivo `RoboVoice-fontes.zip` da última versão no GitHub. No servidor local, o pacote é gerado no momento do pedido, com versão, data e revisão no nome.

## No robô

O atalho [Apresentar](https://cjoaovictor955.github.io/RoboVoice/?robo=1) abre direto no rosto. O botão **Baixar APK Android** do site baixa só o aplicativo do robô. Em Android 6 ou superior, também é possível instalar o arquivo `public/robovoice-android.apk` do ZIP. Confira a origem antes de instalar e guarde a chave de assinatura para as próximas versões conforme [android/BUILD.md](android/BUILD.md).

No modo por toque, escolha **Ouvir**, faça a pergunta e toque em **Enviar**. Ative o modo contínuo para conversas em locais tranquilos. O reconhecimento e a fala dependem dos serviços de português instalados no aparelho. Use **Digitar** se o microfone estiver indisponível.

Antes de atender o público, segure o rosto em repouso para ouvir a saudação e conferir o volume. Durante a sessão, o mesmo gesto repete a última resposta. Funciona no APK e na apresentação com o rosto leve. Um toque rápido no rosto faz a Aura olhar para o dedo e piscar quando o movimento está ativo. Nenhum desses gestos exige câmera.

## 1. Tablet ou apresentação sem instalar programas

1. Extraia o ZIP.
2. Abra `ABRIR_ROBOVOICE.html` no navegador.
3. Não é necessário VS Code, Node.js ou terminal.

Esse arquivo único contém a interface completa, estilos e JavaScript. Funciona como modo de demonstração: rosto, personalização, perfis, laboratório de fonemas, histórico e a voz disponível no navegador podem ser usados localmente.

Limitação inevitável: IA em nuvem, Brave Search, transcrição, provedores externos de voz e algumas permissões de câmera precisam de um servidor em HTTPS. Chaves de API não são embutidas no HTML portátil.

## 2. Tablet usando um computador no mesmo Wi-Fi

Use uma rede isolada, sem chaves de API no servidor ou no navegador. O compartilhamento expõe o serviço aos dispositivos da rede. Prefira o site público para demonstrações.

No computador, execute `COMPARTILHAR_NA_REDE.cmd` e abra um dos endereços de rede exibidos, como `http://192.168.1.20:3000`. Use **QR Code** no topo e escaneie com o tablet conectado ao mesmo Wi-Fi.

- Não é preciso instalar nada no tablet.
- Use somente uma rede confiável.
- Encerre o compartilhamento com `Ctrl+C` ao terminar.
- Microfone, câmera e instalação como aplicativo podem ser bloqueados em HTTP por exigirem HTTPS.

## 3. Instalar como aplicativo (PWA)

Quando a versão for publicada em um endereço HTTPS, o RoboVoice oferece instalação no dispositivo e mantém a interface em cache após a primeira visita.

- No Android com Chrome, use **Instalar site** ou procure **Instalar** no menu ⋮.
- iPad/iPhone/Safari: toque em **Compartilhar** e em **Adicionar à Tela de Início**.

O service worker busca o HTML mais recente quando existe conexão. Os arquivos compilados têm nomes baseados em conteúdo, então uma nova publicação substitui a interface anterior automaticamente.

## 4. Versão completa no computador

Execute `INICIAR_ROBOVOICE.cmd`. O iniciador instala dependências quando necessário, recompila e aguarda o servidor responder antes de abrir o navegador, impedindo tanto o uso de um `dist` antigo quanto a abertura prematura de uma página ainda indisponível.

Ao usar **Baixar ZIP** no servidor iniciado pelos fontes em `localhost`, o ZIP é salvo diretamente na pasta **Downloads** do computador. A mensagem de conclusão informa o caminho exato e oferece **Download direto** como alternativa. No tablet conectado pela rede ou no site público, o ZIP vai para os downloads do navegador.

Em macOS ou Linux, execute:

```sh
sh INICIAR_ROBOVOICE.sh
```

## Como conferir se o ZIP é realmente o atual

Dentro do pacote existem:

- `EXPORTACAO_ATUAL.json`, com versão, revisão e horário;
- `COMECE_AQUI.txt`, com as entradas principais;
- `ABRIR_ROBOVOICE.html`, gerado junto com o pacote.
