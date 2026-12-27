# Build do RoboVoice para Android

A prévia **5.1.0-experimental.5** instala o pacote separado `br.org.cep.robovoice.experimental`. O ícone aparece como **RoboVoice Experimental**. A versão estável `br.org.cep.robovoice` continua instalada e mantém seus dados. A prévia tem suas próprias configurações e permissões.

O aplicativo funciona no Android 6 ou superior (API 23). O mesmo arquivo inclui ARM de 32 bits, ARM de 64 bits e x86 de 64 bits. A compilação é independente do Vite. Execute os comandos na raiz do repositório.

## IA opcional e privacidade

O app começa no modo local. As respostas de `LocalReply` funcionam sem chave. O reconhecimento e a síntese de voz são serviços do Android e podem usar a internet de acordo com o aparelho e o motor instalado.

Para conversar com IA, abra **Ajustes**, marque **Usar IA da Groq nesta sessão**, informe uma chave própria e salve. A chave é usada em memória no cabeçalho de autorização HTTPS. Cada pergunta envia à Groq as instruções da Aura, até três pares anteriores de pergunta e resposta e a pergunta atual em texto. O app não envia áudio à Groq. O uso pode gerar cobrança na conta associada à chave. Evite dados pessoais.

O cliente acessa diretamente `https://api.groq.com/openai/v1/chat/completions` com o modelo `openai/gpt-oss-20b`. A resposta falada vem de `choices[0].message.content`. O limite é de 480 tokens de saída, com esforço de raciocínio baixo. Consulte a [referência da Groq](https://console.groq.com/docs/api-reference). Redirecionamentos e cache estão desativados. Em caso de falha, o app mostra uma mensagem local e não tenta de novo automaticamente.

Trocar a chave, desativar a IA ou sair do aplicativo limpa a conversa da sessão. A opção **Apagar conversa ao salvar** também limpa a resposta que poderia ser repetida, preservando a chave da sessão ativa. Ao parar a atividade, o app descarta também a chave. A limpeza é local e não desfaz solicitações já enviadas.

## Ambiente de compilação

Use Windows x64, PowerShell 7.4 ou superior e estas ferramentas locais.

| Ferramenta | Versão usada | Configuração |
| --- | --- | --- |
| Android SDK | Platform 35 e Build Tools 35.0.0 | `ANDROID_HOME` ou `-Sdk` |
| JDK | OpenJDK 17 x64 | `JAVA_HOME` ou `-Jdk` |
| LLVM | 19.1.5, Visual Studio 2022 | `-Llvm` aponta para a pasta com clang++, ld.lld, llvm-nm e lld-link |
| Rust | 1.100.1, x86_64-pc-windows-msvc | `-Rustc` aponta para o rustc.exe da toolchain com os alvos abaixo |

As opções aceitam caminhos absolutos. O script já inclui os caminhos usuais desta instalação. Para preparar os alvos em outra instalação do Rust com a mesma versão, use o comando a seguir.

```powershell
rustup target add --toolchain 1.100.1-x86_64-pc-windows-msvc armv7-linux-androideabi aarch64-linux-android x86_64-linux-android
```

## Testes locais e APK

O APK usa Canvas e a síntese do Android, sem WebView. O Rust lê PCM16 em blocos de até 2.048 bytes e calcula uma abertura de boca a cada 50 ms. O Java reserva uma página para cada 15 segundos de fala recebida, até 150 segundos. Três amplitudes ocupam uma palavra de 32 bits. A interface só lê quadros completos.

Para medir o custo do cálculo, use `pwsh -File android/build.ps1 -TestNative -MeasureMemory`. O teste usa um bloco de 100 ms a 16 kHz, três repetições após aquecimento e uma JVM de 32 MiB no computador. Os números cobrem alocações Java da animação e tempo por fala. A RAM total do processo, o motor de voz do aparelho e a temperatura ficam fora da medição.

O teste de movimento compara um ciclo de 16 segundos com e sem economia de energia. Ele verifica os instantes de piscar, a retomada pelo toque e os limites das opções de personalização. O resultado mede agendamentos em tempo simulado. Para avaliar autonomia e temperatura, use um tablet físico.

No aparelho, confira também Ajustes → Ajuste avançado do rosto. Alterne entre dois parâmetros, ajuste os valores, salve e reabra. Depois teste Cancelar e Restaurar detalhe.

```powershell
pwsh -File android/build.ps1 -TestNative
pwsh -File android/build.ps1 -CheckAndroid
pwsh -File android/build.ps1
```

O primeiro comando compila uma DLL de teste com os mesmos fontes e executa `test/NativeVoiceTest.java` com verificação JNI na JVM do Windows. Ele cobre confirmação manual, 1.000 turnos automáticos, cancelamento, limites dos inteiros, boca e piscar. Também executa `test/VoiceComponentsTest.java` para verificar respostas locais e o cálculo da amplitude do áudio. Dispensa assinatura e SDK Android. Para validar o microfone, a voz em português, a latência e a instalação, teste também no tablet.

O segundo comando compila recursos, Java, DEX e as três bibliotecas nativas, confere os símbolos JNI e verifica o alinhamento do APK temporário. O script descarta o pacote sem usar chaves de assinatura nem alterar o APK público.

O terceiro comando gera `public/robovoice-android.apk`. O script compila os recursos com AAPT2, o Java com javac e D8 e as três bibliotecas com rustc, Clang e LLD. Ele compara os símbolos JNI com os cabeçalhos gerados por javac, alinha o pacote, assina, verifica a assinatura e o alinhamento e informa o SHA-256 do arquivo. Gere o APK antes de montar a versão do site que o distribui.

## Teste de contrato da Groq sem rede

Execute `GroqChatTest` em uma JVM separada. O teste intercepta a conexão HTTPS com dados fictícios e verifica destino, autorização, sequência de mensagens, cancelamento, limites, tempo de espera e erros. Ele não consome créditos nem valida o serviço ao vivo. No APK, `org.json` vem do Android. Apenas o teste de mesa usa [org.json 20250517 do Maven Central](https://repo.maven.apache.org/maven2/org/json/json/20250517/json-20250517.jar).

Com o JDK 17 no PATH e o caminho do JAR local em `$env:RV_TEST_JSON`, execute em PowerShell 7.4 ou superior.

```powershell
$jar = $env:RV_TEST_JSON
if ((Get-FileHash -LiteralPath $jar -Algorithm SHA256).Hash -ne
    '3EA61B2A06E31EDF1C91134FE9106B0EBB16628BE169F3DB75BC7A2B06B45796') { throw 'JAR incorreto' }
$classes = [IO.Directory]::CreateTempSubdirectory('RoboVoice-Groq-').FullName
try {
    javac -encoding UTF-8 -Xlint:all -Werror -cp $jar -d $classes android/src/br/org/cep/robovoice/StudioChat.java android/test/GroqChatTest.java
    if ($LASTEXITCODE) { throw 'Falha na compilação do teste' }
    java -cp "$classes;$jar" br.org.cep.robovoice.GroqChatTest
    if ($LASTEXITCODE) { throw 'Falha no contrato da Groq' }
} finally {
    if ([IO.Path]::GetDirectoryName($classes) -eq [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetTempPath()) -and
        [IO.Path]::GetFileName($classes) -like 'RoboVoice-Groq-*') {
        Remove-Item -LiteralPath $classes -Recurse
    }
}
```

## Teste da repetição no tablet

1. Logo ao abrir, mantenha o dedo sobre o rosto. Confira se a Aura diz uma saudação sem pedir acesso ao microfone.
2. Digite “Como funciona o projeto?” e aguarde o fim da fala. Pressione o rosto novamente. A resposta deve ser repetida sem nova consulta à IA. Em modo contínuo, pare a escuta antes do gesto.
3. Nos Ajustes, mova o controle de velocidade e use **Repetir última resposta**. Teste **Interromper** e **Cancelar**. Confira se a velocidade anterior foi mantida. A voz do Android pode depender da internet, conforme o sintetizador instalado.
4. Salve uma mudança de cor e verifique se a resposta ainda pode ser repetida. Depois, use **Apagar conversa ao salvar**. O próximo gesto deve tocar a saudação. Repita o teste após sair e voltar ao app.
5. Tente repetir durante uma pergunta ou resposta em andamento. O turno atual deve continuar sozinho. Saia do app durante a repetição e confirme que a voz para.

## Identidade de assinatura

Para **uma nova identidade de distribuição**, execute uma vez `pwsh -File android/build.ps1 -InitializeSigning`. Isso cria uma chave RSA exclusiva em `%LOCALAPPDATA%\RoboVoice\AndroidSigning\robovoice.p12`. A senha aleatória fica em `password.dpapi`, protegida pelo Windows e vinculada ao perfil que a criou. O script recusará reinicializar a pasta. A senha só é passada ao processo de assinatura por uma variável de ambiente temporária.

Para **atualizar uma instalação existente**, preserve a chave original, aumente `android:versionCode` e atualize `android:versionName` no manifesto. Use o build normal. Confira se o SHA-256 do certificado informado por apksigner coincide com o da versão anterior. A impressão digital do certificado é diferente do hash do APK.

Proteja a chave e mantenha uma cópia de recuperação em um cofre privado. Copiar apenas os dois arquivos para outro computador não garante o acesso à senha vinculada ao perfil. Antes de trocar ou remover o perfil, prepare e teste uma cópia PKCS#12 com uma senha independente em ambiente seguro. Mantenha os arquivos de chave e as senhas fora do Git, do site, do APK e dos pacotes de código-fonte. Perder a chave impede instalar uma atualização sobre a versão já distribuída.

O comando com `-TestNative` também executa `test/FaceMotionTest.java`. O teste usa um relógio simulado para conferir a entrada, as transições entre turnos, o retorno do olhar, as piscadas, os toques e a redução de movimento. Compara o resultado integrado de boca e pálpebras com as funções individuais em 16.000 instantes. A contagem de poses agendadas serve para detectar regressões na frequência de desenho. Para medir a taxa de quadros real, execute no tablet.

## Limites do módulo nativo

| Chamada | Contrato e saída |
| --- | --- |
| `NativeVoice.next(int, int, boolean)` | JNI encaminha estado, evento e modo para `rv_next` por ABI C. O Rust devolve o próximo estado por valor. Um estado inválido retorna repouso. |
| `NativeVoice.localIntent(byte[])` | Recebe texto ASCII normalizado e devolve 1 a 7 para uma das respostas locais, zero para pergunta sem correspondência ou −1 para entrada inválida. |
| `NativeVoice.pose(…, float[])` | Recebe a fase do ciclo de 0 a 15.999 ms, tempos relativos, estado, opções, expressão anterior, alvo e dados da fala. Escreve 11 valores e devolve o intervalo até o próximo desenho em ms. Zero suspende os desenhos e −1 indica fase ou vetor inválido. |
| `NativeVoice.mouth(int, int)` | O C++ recebe milissegundos e velocidade em porcentagem. A velocidade é limitada ao intervalo de 50 a 200. A abertura vai de 0 a 1.000. |
| `NativeVoice.blink(int)` | O C++ recebe milissegundos e retorna o fechamento dos olhos de 0 a 1.000. Tempos negativos retornam zero nas duas animações. |
| `NativeVoice.peakPcm16(byte[], int, int)` | O C++ recebe o PCM16 little-endian, o deslocamento e o comprimento em bytes. Devolve o pico absoluto de 0 a 32.768, zero para intervalo vazio e −1 para vetor nulo, comprimento ímpar ou intervalo inválido. |

Os inteiros JNI têm 32 bits e o booleano ocupa um byte. Os métodos são estáticos, síncronos e sem estado compartilhado. Nenhum ponteiro ou objeto Java é guardado ou liberado pelo módulo. O código usa Rust `no_std` e C++ sem exceções. O linker recusa símbolos indefinidos. O build usa a tabela JNI de `jni.h` do JDK 17 com tipos definidos para as três ABIs Android e o teste Win64. O cabeçalho inclui `stdio.h` sem utilizar suas declarações, por isso o build fornece um arquivo vazio no diretório temporário. Se o cabeçalho passar a exigir a biblioteca C, reavalie o uso do NDK.

Mantenha `audio-core/src/intent.rs` ao lado do projeto Android. O Rust o inclui diretamente no build, sem Cargo. No modo local, `LocalReply` normaliza a pergunta e cria um vetor ASCII exclusivo. O C++ empresta os bytes a `rv_intent` durante a chamada e os libera com `JNI_ABORT`. O Rust usa o byte inferior de `classify(texto, 1)`. O Java mantém as frases e a seleção da voz. A comparação de prefixos usa uma implementação interna de `memcmp`, sem exportação adicional.

`FaceMotion` mantém o relógio e um vetor de 11 valores `float` por rosto. Em uma chamada por desenho, o C++ calcula posição horizontal e vertical, elevação, foco, pensamento, curiosidade, piscadela, sorriso, fase da piscada, fechamento das pálpebras e abertura da boca sem PCM, nessa ordem. O vetor ocupa 44 bytes de dados e é reutilizado na thread da interface. O Clang desativa a fusão de multiplicações e somas para preservar o arredondamento do Java. `FaceView` continua responsável pelo Canvas e pela postagem do próximo desenho. O custo da chamada JNI pode superar o do cálculo Java isolado.

`SpeechEnvelope` divide o áudio em quadros de 50 ms. O Java reúne bytes de amostras incompletas, processa fragmentos menores que 256 bytes e publica os quadros completos para a animação. Em trechos maiores, a chamada JNI calcula o pico por lote na mesma thread do callback de síntese. O C++ lê regiões de até 2.048 bytes na pilha, respeita deslocamentos ímpares e propaga exceções da JVM. Atingida a amplitude máxima, o Java avança até o fim do quadro sem recalcular o pico.

O teste `-TestNative` compara picos com uma referência Java em intervalos de tamanhos variados e cobre cortes de amostra, canais estéreo, troca de tamanho de quadro, saturação e limites do vetor. Antes de ajustar o limiar de 256 bytes, compare a mesma sequência de PCM no aparelho com e sem a chamada nativa. Separe o tempo de processamento da amplitude do tempo de síntese de voz.
