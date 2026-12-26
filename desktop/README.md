# RoboVoice Studio 5.0.0 para Windows x64

Projeto do CEP Bairro da Juventude de Criciúma.

## Abrir e conversar

Extraia **todo** o ZIP `RoboVoice-Windows-x64.zip`. Mantenha a pasta `runtime` ao lado de `RoboVoice.exe` e `RoboVoice-MCP.exe`. Abra **RoboVoice.exe**. A janela é nativa em Rust com egui. O processamento de áudio usa Rust e C++. O aplicativo dispensa navegador, Node.js e servidor web. Os recursos e dados do site, do Windows e do Android são independentes.

1. Abra **Conversa** e digite “Quem é você?” para experimentar a demonstração local. A escuta e a leitura das respostas usam o Windows nessa modalidade. As vozes e o ditado dependem dos pacotes instalados. Sem ditado livre, o reconhecimento local pode ficar restrito a frases do CEP.
2. Em ambiente barulhento, deixe **Parar no silêncio** e **Retomar escuta após resposta** desmarcados. Use **Ouvir** e depois **Parar e enviar**. Para descartar o áudio, escolha **Cancelar** antes do envio.
3. Para conversas com IA, configure o provedor em **Conexões** e desative **Conversa em demonstração local sem IA**. A transcrição por Groq Whisper é opcional. Ela usa o idioma selecionado e mostra a transcrição final. O reconhecimento local usa português do Brasil.

## Privacidade

- As chaves ficam na sessão. Use **Esquecer chaves** ao terminar. Transcrição externa, conversa, busca e síntese online podem transmitir respectivamente áudio, contexto da conversa, consulta e texto aos serviços selecionados e gerar cobrança. Verifique a voz escolhida no Estúdio separadamente.
- Em **Conversa**, **Limpar conversa** limpa a sessão em memória. Se ativou o salvamento automático, **Apagar conversa salva** limpa a cópia local. Desative o salvamento para evitar novas gravações. O histórico de falas do Estúdio e os áudios exportados são independentes do chat.
- A foto sob pedido requer habilitação na sessão e confirmação local. Salvar fotos, inclusive automaticamente, e enviar uma foto ao modelo na próxima pergunta são opções distintas. Evite registrar pessoas sem consentimento.
- Perfis, histórico, arquivos exportados, fotos salvas e relatórios ficam em `%LOCALAPPDATA%\RoboVoice\Native`. Proteja a conta do Windows. Revise arquivos antes de compartilhá-los.

## Modo teste

Abra **Modo teste** ou execute `RoboVoice.exe --tester` e digite a senha definida por quem montou o pacote. Ela protege o laboratório local. A sessão dura até oito horas. Ao terminar, use **Bloquear**. Mudar de aba mantém a sessão aberta.

- Em **Desempenho**, acompanhe o ritmo da janela e salve uma referência. Em **Bancada**, execute o plano, verifique falhas individuais e exporte o relatório. **Integridade** compara arquivos com os hashes SHA-256 incluídos no pacote. O manifesto e `runtime/lock.json` ficam fora da lista. Essa comparação detecta divergências e não comprova a origem do ZIP.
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

Se ainda não existe `desktop/lock.json`, crie o verificador uma vez. Escolha uma senha exclusiva de até 128 caracteres. O exemplo `create_lock` lê a entrada padrão e recusa sobrescrever um arquivo existente.

~~~powershell
Read-Host -MaskInput 'Senha do laboratório' |
    cargo +1.100.1-x86_64-pc-windows-msvc run --locked --manifest-path desktop/Cargo.toml --example create_lock
~~~

O ZIP contém o verificador scrypt, que pode ser examinado por quem tiver o pacote. Não reutilize senhas pessoais. Mantenha o arquivo local fora do Git. Para usar um verificador já existente em outra pasta, passe `-Verifier` ao script.

~~~powershell
pwsh -NoProfile -File ./desktop/build-native.ps1
~~~

O script compila os binários, executa os testes do processador de áudio e produz `desktop/out/RoboVoice-Windows-x64.zip`. Os scripts JavaScript do painel web anterior não são necessários.

## Verificação do pacote

Use uma sessão nova de PowerShell 7.4+ x64, com uma voz do Windows, recursos de mídia e driver gráfico disponíveis. Na raiz dos fontes, extraia o ZIP em um diretório temporário novo. Informe a senha do pacote apenas no prompt protegido.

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
