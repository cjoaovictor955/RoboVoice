# RoboVoice para Windows x64

Projeto desenvolvido para o CEP Bairro da Juventude de Criciúma.

Extraia todo o ZIP. Abra RoboVoice.exe com Chrome ou Edge instalado. O Estúdio funciona em 127.0.0.1 na porta 48763. O servidor encerra após três minutos sem atividade. A versão portátil inclui Node.js e os processadores de áudio. As vozes e os dispositivos dependem do sistema.

Em **Modo teste**, digite a senha local. Use a caixa **Permitir MCP local nesta sessão** para habilitar a integração. Bloquear encerra a sessão. O acesso expira após oito horas. A senha é uma trava local para o laboratório. Não dá acesso ao GitHub, às chaves ou à administração de outros dispositivos.

## Diagnóstico e simulação

Em **Bancada**, execute a bateria completa ou selecione um grupo. O relatório inclui as falhas individuais. Use a referência para comparar rodadas no mesmo PC, com o mesmo perfil e a janela visível. O FPS do monitor mede o painel. Para medir a edição do rosto, use **Simular tablet** e clique em **Medir íris** na janela que abrir. **Simular Estúdio** abre o aplicativo nesse mesmo perfil temporário. Volte ao teste para receber novos comandos de medição.

O simulador inicia uma instância separada de Chrome ou Edge. Mantenha a janela visível e encerre a simulação pelo painel ao terminar.

* A RAM declarada de 512, 1024 ou 1536 MB corresponde a metas de 24, 40 ou 64 MiB de heap JavaScript. O painel mostra o limite informado pelo navegador. A simulação envia um aviso de pressão de memória. A RAM total do Windows e a GPU continuam disponíveis.
* O armazenamento informado pode ser de 8 ou 16 GB, com 8 a 1024 MB livres. A simulação altera a estimativa de espaço e verifica gravações em localStorage. Os limites próprios do navegador continuam valendo. O teste de espaço calcula se o tamanho solicitado caberia, sem preencher o disco.
* O DevTools desacelera a CPU de 4 a 32 vezes. A contagem de núcleos é o valor informado ao app. O perfil de bloqueio pausa a thread da página por até 400 ms a cada 1 a 5 segundos, no máximo 50 vezes por abertura. Isso aproxima travamentos da interface sem bloquear o sistema operacional.
* A resolução vai de 480 × 320 a 1280 × 900. Há filtros quente, desbotado e RGB565. Os filtros também podem alterar o custo da renderização. Uma medição no tablet real continua necessária.

## MCP por stdio

Configure o cliente com o caminho absoluto de RoboVoice-MCP.exe como comando, sem argumentos e sem senha na configuração. Exemplo para um cliente que usa TOML, ajustando o diretório da extração.

~~~toml
[mcp_servers.robovoice]
command = 'C:\RoboVoice\RoboVoice-MCP.exe'
~~~

O cliente e o app precisam estar na mesma conta do Windows. Use studio_status, studio_metrics, studio_probe e studio_benchmark para ler o estado e analisar sinais sintéticos. studio_run agenda testes e studio_configure ajusta os filtros do painel aberto. Comandos na fila expiram após 16 segundos. O microfone exige ação local. Fechar o painel sem bloquear encerra a sessão depois de cerca de 150 segundos sem atividade do painel.

O monitor de quadros e memória representa a aba do painel. A seção Conexão local mostra a última abertura e digitação do Estúdio até o segundo quadro do navegador, além da ida e volta ao servidor local em cinco amostras. A ferramenta studio_metrics devolve os dados do Estúdio em studio e os do painel em metrics.

Use `tools/list` para consultar os 31 comandos e seus intervalos. `studio_snapshot` guarda os ajustes do painel e `studio_restore` recupera a cópia da sessão. `studio_suite` executa uma bateria. Para comandos agendados, consulte `studio_command` com o id recebido até a conclusão. `studio_cancel` cancela itens ainda na fila.

Exemplo de argumentos para `studio_tablet` em um perfil restrito

~~~json
{"ramMB":512,"storageGB":8,"freeMB":32,"cores":1,"cpu":20,"width":800,"height":480,"colors":"rgb565","stallMs":160,"periodMs":1500}
~~~

Espere `studio_tablet_status` informar a resolução em `observed`. Use `studio_render` com `{"field":"iris","frames":80}` e `studio_storage` com `{"sizeMB":64}`. Feche com `studio_tablet_close`. O perfil é descartado ao encerrar.

## Compilação

Na raiz dos fontes, use Windows x64 com Node 24, PowerShell 7.4+, Visual Studio com C++ e SDK do Windows, Rust MSVC e Cargo no PATH. Rode npm ci. No PowerShell, leia a senha sem mostrá-la e gere o ZIP.

~~~powershell
$env:RV_TEST_PASSWORD = Read-Host -MaskInput 'Senha do laboratório'
try { node desktop/build.mjs } finally { Remove-Item Env:RV_TEST_PASSWORD }
~~~

O build guarda um verificador scrypt no pacote. Ele pode ser analisado por quem tem o arquivo. Use uma senha exclusiva e evite reutilizá-la em outros serviços. Para abrir direto no painel, execute RoboVoice.exe --tester.
