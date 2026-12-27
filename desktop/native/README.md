# Áudio nativo do RoboVoice no Windows x64

O processo chamador obtém o áudio do microfone e escolhe o destino do áudio processado. Este módulo recebe PCM de 16 bits com sinal, mono, de 8.000 a 96.000 Hz. Ele trabalha em memória, sem abrir o microfone, tocar som, criar gravações ou fazer solicitações de rede.

## Compilar e testar

Na raiz do projeto, com PowerShell 7.4 ou posterior, execute

```powershell
pwsh -File desktop/native/build.ps1
```

O script usa Rust para Windows MSVC x64, Visual Studio com ferramentas C++20 x64 e Windows SDK. O ambiente de referência tem Rust 1.100.1, MSVC 14.44 e Windows SDK 10.0.26100.0. Para caminhos não convencionais, use `-Rustc` com o executável, `-VcTools` com a pasta da versão do compilador e `-WindowsKits` com a raiz do SDK 10.

Feche os processos que usam a DLL antes de recompilar. O build executa um consumidor C++ da ABI e três testes Rust do protocolo de entrada e saída do executável. Depois dos testes, distribua **juntos** `build/rvtool.exe` e `build/rvdsp.dll`. Os runtimes Rust e C++ são vinculados estaticamente. Para usar a DLL diretamente, consulte `rvdsp.h`.

## Adaptador binário

Use streams binários redirecionados. Todos os números são little-endian. Não há cabeçalho WAV, JSON ou separadores de linha. Um erro encerra o processo com código 1 e mensagem em stderr. Descarte um quadro incompleto e reinicie o processo caso necessário.

| Comando | Entrada em stdin | Saída em stdout |
| --- | --- | --- |
| `rvtool.exe analyze RATE GAIN GATE HP LP LIMIT REDUCTION MARGIN` | Um bloco PCM até EOF | 12 float32 e o PCM processado |
| `rvtool.exe metrics RATE GAIN GATE HP LP LIMIT REDUCTION MARGIN` | Mesmo bloco e configuração de `analyze` | Somente os 12 float32 (48 bytes), sem devolver PCM |
| `rvtool.exe serve RATE` | Vários quadros. Cada um contém um uint32 com N, 7 float32 de configuração e N int16 | Para cada quadro, 12 float32 e N int16. Total de 48 + 2N bytes |
| `rvtool.exe bench RATE SECONDS` | Nenhuma | 4 float32 |

N conta amostras e aceita valores de 1 a 96.000. Para conversas, use `serve` com blocos de 20 a 40 ms e mantenha o mesmo processo por dispositivo. A 48 kHz, 20 ms equivalem a 960 amostras, 1.952 bytes de entrada e 1.968 bytes de saída. Aguarde a resposta inteira antes de enviar o próximo bloco ou leia stdout simultaneamente. O adaptador descarrega a resposta ao fim de cada quadro. Feche stdin no limite entre quadros para sair e liberar o estado.

### Configuração

Os sete float32 da entrada de `serve` seguem a mesma ordem dos argumentos de `analyze`. Em argumentos de linha de comando, use ponto decimal.

| Campo | Faixa | Padrão da DLL |
| --- | --- | --- |
| GAIN | −24 a 24 dB | 0 |
| GATE | −90 a −10 dBFS | −50 |
| HP | 0 a 2.000 Hz | 80 |
| LP | 0 a 20.000 Hz, limitado a 45% da taxa de amostragem | 0 |
| LIMIT | −24 a 0 dBFS | −1 |
| REDUCTION | 0 a 80 dB de atenuação do gate fechado | 18 |
| MARGIN | 1 a 40 dB acima do ruído estimado para detecção de voz | 8 |

Frequência zero desliga o filtro correspondente. Frequências positivas menores que 1 Hz usam 1 Hz. Com os dois filtros ativos, HP deve ser menor que LP. REDUCTION zero desativa o gate. O filtro passa-altas, seguido do passa-baixas, alimenta o detector de nível do gate. O C++ aplica a atenuação, o ganho e o limitador com ataque imediato e recuperação progressiva. O limitador atua sobre picos das amostras digitais. Áudio já saturado na captura não pode ser recuperado.

### Medições

O Rust calcula medições da entrada original e da saída após a conversão para PCM16. Pico e RMS têm piso de −120 dBFS.

| Índice | Valor |
| --- | --- |
| 0, 1 | Pico e RMS da entrada em dBFS |
| 2 | Estimativa adaptativa do ruído de fundo em dBFS |
| 3 | Fração de amostras nos extremos −32768 ou 32767, de 0 a 1 |
| 4 | Indício de voz, 0 ou 1 |
| 5 | Frequência fundamental estimada em Hz, zero quando inconclusiva |
| 6 | Margem entre RMS e ruído estimado em dB, com mínimo de zero |
| 7, 8 | Pico e RMS da saída em dBFS |
| 9, 10 | Ganhos do gate e do limitador ao fim do bloco, em dB |
| 11 | Cruzamentos de zero por segundo divididos por dois, em Hz |

O detector de voz combina nível, periodicidade e cruzamentos de zero. Tons sustentados, música e ruídos periódicos podem dispará-lo. A frequência é uma estimativa de autocorrelação voltada à faixa da voz. Para estimar melhor o ruído, deixe o dispositivo captar o ambiente por alguns instantes antes de falar. `analyze` começa a cada chamada com ruído inicial de −65 dBFS. As medições são digitais e não fornecem pressão sonora calibrada.

O benchmark processa 1 a 60 segundos de um sinal sintético em blocos de cerca de 20 ms. Os quatro float32 representam tempo decorrido em ms, fator de velocidade em relação ao tempo real, porcentagem da duração do áudio ocupada pelo cálculo e soma dos valores de RMS da saída para conferência. A porcentagem não mede uso de CPU do Windows. O tempo exclui inicialização do processo, captura, reprodução, reconhecimento e serviços remotos.

## ABI C versão 1

Todas as funções usam a ABI C de Windows x64. A API mantém até 32 sessões independentes. Use um único produtor por sessão e espere a chamada corrente terminar antes de liberar a sessão.

| Função | Contrato |
| --- | --- |
| `rv_version()` | Retorna 1. |
| `rv_new(rate)` | Retorna um identificador positivo ou erro negativo. |
| `rv_process(handle, in, out, n, cfg, metrics)` | Processa N amostras, com configuração de sete floats ou null para os padrões. Escreve 12 floats. |
| `rv_reset(handle)` | Reinicia filtros, medidores e estado do detector, preservando a taxa. |
| `rv_free(handle)` | Libera a sessão e invalida o identificador. |
| `rv_bench(rate, seconds, metrics)` | Executa o benchmark isolado e escreve quatro floats. |

O chamador possui os buffers e garante tamanho, alinhamento, validade e acesso exclusivo durante toda a chamada. Os buffers de áudio podem coincidir por completo para processamento no próprio local. Qualquer outra sobreposição é recusada. A DLL não retém os ponteiros após o retorno. Em um erro, descarte o resultado.

Os retornos de estado são 0 para sucesso, −1 para sessão inválida, −2 para formato ou duração fora do intervalo, −3 para ponteiro nulo, desalinhamento ou sobreposição, −4 para configuração inválida, −5 para indisponibilidade de sessão e −6 para sessão ocupada.
