# RoboVoice Studio 5.1.0-experimental.6 para Windows x64

Projeto do CEP Bairro da Juventude de Criciúma.

## Abrir e conversar

Extraia **todo** o ZIP `RoboVoice-Windows-x64.zip`. Mantenha a pasta `runtime` ao lado de `RoboVoice.exe`, `RoboVoice-Admin.exe` e `RoboVoice-MCP.exe`. Abra **RoboVoice.exe**. A janela é nativa em Rust com egui. O processamento de áudio usa Rust e C++. O aplicativo dispensa navegador, Node.js e servidor web. Os recursos e dados do site, do Windows e do Android são independentes.

1. Abra **Conversa** e digite “Quem é você?” para experimentar a demonstração local. A escuta e a leitura das respostas usam o Windows nessa modalidade. As vozes e o ditado dependem dos pacotes instalados. Sem ditado livre, o reconhecimento local pode ficar restrito a frases do CEP.
2. Em ambiente barulhento, deixe **Parar no silêncio** e **Retomar escuta após resposta** desmarcados. Use **Ouvir** e depois **Parar e enviar**. Para descartar o áudio, escolha **Cancelar** antes do envio.
3. Para conversas com IA, configure o provedor em **Conexões** e desative **Conversa em demonstração local sem IA**. A transcrição por Groq Whisper é opcional. Ela usa o idioma selecionado e mostra a transcrição final. O reconhecimento local usa português do Brasil.

Em **Histórico**, **Anterior** e **Próxima** percorrem oito falas por página. A pesquisa vale para todas as páginas e pode ser combinada com **Só favoritos**. Use **Editar** para levar o texto ao Estúdio.

## Privacidade

- As chaves ficam na sessão. Use **Esquecer chaves** ao terminar. Transcrição externa, conversa, busca e síntese online podem transmitir respectivamente áudio, contexto da conversa, consulta e texto aos serviços selecionados e gerar cobrança. Verifique a voz escolhida no Estúdio separadamente.
- Em **Conversa**, **Limpar conversa** limpa a sessão em memória. Se ativou o salvamento automático, **Apagar conversa salva** limpa a cópia local. Desative o salvamento para evitar novas gravações. O histórico de falas do Estúdio e os áudios exportados são independentes do chat.
- A foto sob pedido requer habilitação na sessão e confirmação local. Salvar fotos, inclusive automaticamente, e enviar uma foto ao modelo na próxima pergunta são opções distintas. Evite registrar pessoas sem consentimento.
- Perfis, histórico, arquivos exportados, fotos salvas e relatórios ficam em `%LOCALAPPDATA%\RoboVoice\Native`. Proteja a conta do Windows. Revise arquivos antes de compartilhá-los.

## Modo teste

O Modo Teste está no ZIP público. Não há senha padrão. A conversa e o Estúdio funcionam sem configurar o laboratório.

1. Extraia o ZIP novo em uma pasta separada e confira sua origem. Use o botão direito em **RoboVoice-Admin.exe** e escolha **Executar como administrador**.
2. Confirme a autorização do Windows, escolha uma senha exclusiva de 12 a 128 caracteres e repita a senha. Clique em **Definir senha**. O administrador pode repetir o processo para trocar uma senha esquecida.
3. Feche o configurador. Abra **RoboVoice.exe** normalmente e entre em **Modo teste** ou use `RoboVoice.exe --tester`. Digite a senha escolhida. Marque a opção do MCP apenas se precisar dela.

O verificador scrypt fica no Registro da máquina em `HKLM\SOFTWARE\RoboVoice\Laboratorio`. Cada PC tem a própria senha. Ela permanece após atualizar o ZIP. A troca invalida as sessões abertas na próxima verificação do aplicativo. O antigo `runtime/lock.json` não é usado.

A sessão termina após 15 minutos sem clique, toque ou tecla no painel ou ao completar oito horas. Consultas MCP e o uso de outras abas não renovam o prazo. O bloqueio encerra o MCP e descarta a referência de teste. Ao terminar, use **Bloquear**.

- Em **Desempenho**, acompanhe o ritmo da janela e salve uma referência. Em **Bancada**, execute o plano, verifique falhas individuais e exporte o relatório. **Integridade** compara arquivos com os hashes SHA-256 incluídos no pacote. O próprio manifesto fica fora da lista. Essa comparação detecta divergências e não comprova a origem do ZIP.
- **Sinal e filtros** oferece testes com sinais sintéticos. Em **Fala e escuta**, **Gravar microfone** exige ação local. A amostra fica em memória até o bloqueio. **Aplicar ao Estúdio** grava ajustes no perfil.
- Em **Simular tablet**, escolha o perfil, inicie a simulação e use **Medir editor** para medir a animação da íris. Mantenha a janela visível. Compare FPS e o intervalo de quadros no percentil 95 entre rodadas do mesmo PC. Ao terminar, escolha **Encerrar simulação**.

O simulador tenta limitar a afinidade de CPU e a memória residente do processo. O fator de CPU acrescenta uma espera proporcional ao tempo de preparação da interface. O espaço livre é virtual. A simulação pode pausar a janela até 50 vezes, por até 400 ms cada. Salve o trabalho antes de começar. Mesmo no perfil extremo, a GPU e o sistema operacional continuam sendo os do PC. Confirme a experiência no tablet real.

## MCP local por stdio

Marque **Permitir MCP local nesta sessão** ao entrar ou habilite **MCP local** no laboratório. Configure um cliente de confiança na mesma conta do Windows com o caminho absoluto do adaptador, sem senha nem argumentos.

~~~toml
[mcp_servers.robovoice]
command = 'C:\RoboVoice\RoboVoice-MCP.exe'
~~~

O adaptador usa uma conexão local autenticada em porta dinâmica. Proteja `%LOCALAPPDATA%\RoboVoice\bridge.json`, que contém o acesso temporário da sessão. Desative o MCP ou bloqueie o laboratório ao concluir.

Consulte `tools/list` para ver as 31 ferramentas e os limites dos parâmetros. Use `studio_status` e `studio_metrics` para consultar o estado, `studio_snapshot` antes de alterar filtros com `studio_configure` e `studio_restore` para recuperar a cópia. `studio_suite` executa uma bateria. Consulte `studio_command` com o identificador recebido para acompanhar trabalhos enfileirados. `studio_cancel` cancela itens pendentes.

### Como interpretar as anotações

O adaptador Rust incorpora [o catálogo das 31 ferramentas](https://github.com/cjoaovictor955/RoboVoice/blob/v5.1.0-experimental.6/desktop/tools.json). A consulta `tools/list` funciona sem abrir uma sessão do laboratório. As chamadas de execução continuam exigindo o Modo Teste desbloqueado e o MCP local habilitado.

| Campo MCP | Efeito no RoboVoice |
| --- | --- |
| `readOnlyHint` | Somente as consultas de estado, métricas, ajustes, resultados, linha do tempo, comando e estado do tablet são de leitura. Os diagnósticos também passam pela fila e atualizam o último resultado do painel. |
| `destructiveHint` | Sinaliza operações que podem substituir ajustes, cópias ou medições da bancada, limpar métricas, cancelar trabalhos ou descartar a simulação. O histórico local dos trabalhos tem limite de 100 registros. |
| `idempotentHint` | Consultas podem ser repetidas. Repetir o cancelamento do mesmo id ou tentar abrir outro tablet enquanto o primeiro está ativo pode devolver erro sem repetir a alteração. Reenviar um trabalho pode criar outra execução. |
| `openWorldHint` | Todas as ferramentas trabalham com o laboratório local. O MCP dispensa chaves dos provedores de voz e IA. |

As [anotações do MCP](https://modelcontextprotocol.io/specification/2025-06-18/schema#toolannotations) orientam o cliente. O aplicativo valida a sessão e os parâmetros de forma independente. Se uma chamada enfileirada já devolveu um id, consulte `studio_command` antes de reenviar.

Para um teste restrito, envie estes argumentos a `studio_tablet`.

~~~json
{"ramMB":512,"storageGB":8,"freeMB":32,"cores":1,"cpu":32,"width":480,"height":320,"colors":"washed","stallMs":400,"periodMs":1500}
~~~

Confira os limites efetivos em `studio_tablet_status`, campo `observed`. Execute `studio_render` com `{"field":"iris","frames":100}` e `studio_storage` com `{"sizeMB":64}`. O segundo teste deve indicar espaço insuficiente. Finalize com `studio_tablet_close`.

## Compilação a partir dos fontes

Na raiz do repositório, use **PowerShell 7.4 ou superior x64** (`pwsh`), Visual Studio ou Build Tools com MSVC C++ x64, Windows SDK, Rustup e Cargo no PATH. O build fixa a versão MSVC abaixo e vincula o runtime C/C++ estaticamente. Use uma sessão de terminal dedicada.

~~~powershell
rustup toolchain install 1.100.1-x86_64-pc-windows-msvc
~~~

A compilação não requer senha. O administrador configura o acesso depois de extrair o pacote.

~~~powershell
pwsh -NoProfile -File ./desktop/build-native.ps1
~~~

O ícone da janela usa `public/robovoice-icon-192.png`. O compilador de recursos do Windows SDK incorpora `desktop/native/robovoice.ico` aos três executáveis, com dez tamanhos de 16 a 256 pixels derivados de `public/robovoice-icon-512.png`.

O script compila os binários, executa os testes do processador de áudio e produz `desktop/out/RoboVoice-Windows-x64.zip`. O laboratório e o simulador estão no próprio executável. O servidor do site não abre um painel em localhost. Mantenha o executável e os arquivos de `runtime` da mesma versão.

## Medição do desenho em CPU

Em uma sessão de PowerShell na raiz dos fontes, execute o teste abaixo com a mesma configuração do build. Ele roda sem janela, senha ou privilégios administrativos e não altera o ZIP.

~~~powershell
$env:RUSTUP_TOOLCHAIN = '1.100.1-x86_64-pc-windows-msvc'
$env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$HOME=/build" + [char]31 + "-Ctarget-feature=+crt-static"
cargo test --manifest-path desktop/Cargo.toml --release --locked --target x86_64-pc-windows-msvc --bin RoboVoice benchmark_face -- --ignored --nocapture
~~~

Cada cenário aquece por 300 quadros e mede 3.000, variando a íris de 50 a 115%. `tablet` usa o rosto em repouso com 640 × 360 e RGB565. `editor` usa AURA-7 falando em 800 × 480. `complete` acrescenta a carcaça e o fundo ao editor. `hidden` oculta a boca e as sobrancelhas do editor para isolar o custo das curvas.

Compare a mediana (p50) e o percentil 95 (p95) em nanossegundos por quadro em pelo menos três execuções no mesmo PC. `paint` mede a preparação das formas e `tessellate` mede sua conversão em triângulos. Confira também `shapes`, o total de formas na amostra. A medição exclui a GPU, a espera pela tela, os limites de recursos e as pausas do simulador. Para medir o FPS na aplicação, use `studio_render` no laboratório.

Para medir a rolagem de Perfis, mantenha o mesmo ambiente do teste acima e execute também o comando abaixo.

~~~powershell
cargo test --manifest-path desktop/Cargo.toml --release --locked --target x86_64-pc-windows-msvc --bin RoboVoice benchmark_profile_grid -- --ignored --nocapture
~~~

A grade mede 800 × 480, com seis perfis padrão e zero ou 50 personalizados. O teste faz 60 quadros de aquecimento e mede 600 por cenário. `grid` indica a preparação da grade, `tessellate` indica a conversão das formas em triângulos e `total` soma as duas etapas por quadro.

## Verificação do pacote

Use uma sessão nova de PowerShell 7.4+ x64, com uma voz do Windows, recursos de mídia e driver gráfico disponíveis. Na raiz dos fontes, extraia o ZIP em um diretório temporário novo. Configure o laboratório no PC antes de testar. Informe a senha local apenas no prompt protegido.

~~~powershell
$run = Join-Path $env:TEMP ("RoboVoice-" + [guid]::NewGuid())
Expand-Archive -LiteralPath ./desktop/out/RoboVoice-Windows-x64.zip -DestinationPath $run
$env:RV_TEST_PASSWORD = Read-Host -MaskInput 'Senha do laboratório'
try {
    ./desktop/verify-native.ps1 -Package "$run/RoboVoice" -Review "$run/revisao"
} finally {
    Remove-Item Env:RV_TEST_PASSWORD -ErrorAction SilentlyContinue
}
~~~

`-Package` aponta para a pasta que contém o executável. `-Review` deve apontar para um diretório que ainda não existe. O script inicia a janela com `--verify`, isola o perfil em `LOCALAPPDATA`, confere autenticação, exportação WAV e MP3 e resposta local, e chama `test-native.ps1` para testar as 31 ferramentas MCP. O teste inclui três rodadas de 100 quadros da íris. Confira os tempos impressos e as capturas em `$run/revisao/RoboVoice/Native`. O roteiro não testa câmera, microfone físico nem provedores online. Revise e descarte os arquivos de teste quando não forem mais necessários.
