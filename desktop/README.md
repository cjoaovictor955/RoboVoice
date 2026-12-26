# RoboVoice para Windows x64

Projeto desenvolvido para o CEP Bairro da Juventude de Criciúma.

Extraia todo o ZIP. Abra RoboVoice.exe com Chrome ou Edge instalado. O Estúdio funciona em 127.0.0.1 na porta 48763. O servidor encerra após três minutos sem atividade. A versão portátil inclui Node.js e os processadores de áudio. As vozes e os dispositivos dependem do sistema.

Em **Modo teste**, digite a senha local. Use a caixa **Permitir MCP local nesta sessão** para habilitar a integração. Bloquear encerra a sessão. O acesso expira após oito horas. A senha é uma trava local para o laboratório. Não dá acesso ao GitHub, às chaves ou à administração de outros dispositivos.

## MCP por stdio

Configure o cliente com o caminho absoluto de RoboVoice-MCP.exe como comando, sem argumentos e sem senha na configuração. Exemplo para um cliente que usa TOML, ajustando o diretório da extração.

~~~toml
[mcp_servers.robovoice]
command = 'C:\RoboVoice\RoboVoice-MCP.exe'
~~~

O cliente e o app precisam estar na mesma conta do Windows. Use studio_status, studio_metrics, studio_probe e studio_benchmark para ler o estado e analisar sinais sintéticos. studio_run agenda testes e studio_configure ajusta os filtros do painel aberto. Comandos na fila expiram após 16 segundos. O microfone exige ação local. Fechar o painel sem bloquear encerra a sessão depois de cerca de 150 segundos sem atividade do painel.

O monitor de quadros e memória representa a aba do painel. A seção Conexão local mostra a última abertura e digitação do Estúdio até o segundo quadro do navegador, além da ida e volta ao servidor local em cinco amostras. A ferramenta studio_metrics devolve os dados do Estúdio em studio e os do painel em metrics.

## Compilação

Na raiz dos fontes, use Windows x64 com Node 24, PowerShell 7.4+, Visual Studio com C++ e SDK do Windows, Rust MSVC e Cargo no PATH. Rode npm ci. No PowerShell, leia a senha sem mostrá-la e gere o ZIP.

~~~powershell
$env:RV_TEST_PASSWORD = Read-Host -MaskInput 'Senha do laboratório'
try { node desktop/build.mjs } finally { Remove-Item Env:RV_TEST_PASSWORD }
~~~

O build guarda um verificador scrypt no pacote. Ele pode ser analisado por quem tem o arquivo. Use uma senha exclusiva e evite reutilizá-la em outros serviços. Para abrir direto no painel, execute RoboVoice.exe --tester.
