# Segurança e privacidade

## Relatar um problema

Use o [formulário privado de segurança](https://github.com/cjoaovictor955/RoboVoice/security/advisories/new). Informe a plataforma, a versão, o comportamento observado e o impacto. Use exemplos fictícios. Não publique dados de visitantes, imagens, gravações, senhas, arquivos de acesso ou chaves de API.

Se uma chave foi exposta, revogue-a no provedor, confira o consumo e crie outra. Limpar o navegador não invalida a chave.

## Antes de uma apresentação

- Utilize a demonstração local ou uma chave própria com limite de consumo. O site estático envia as solicitações ao provedor escolhido. O reconhecimento do sistema também pode usar serviços online.
- Mantenha a câmera desativada quando não precisar dela. Na web 5.0.1, autorizar a captura e enviar a imagem são decisões separadas. Peça autorização às pessoas presentes.
- Use o servidor em `127.0.0.1`. Evite compartilhar o servidor na rede, especialmente com chaves configuradas. O site público no GitHub Pages funciona independentemente desse servidor.
- No Windows, use uma conta separada para a apresentação. Habilite o MCP apenas para clientes locais de confiança. Apenas o administrador define ou troca a senha local com `RoboVoice-Admin.exe`. Verifique a procedência do pacote antes de executar esse utilitário como administrador. Use o aplicativo principal sem elevação. A senha do laboratório não substitui as permissões da conta do Windows.
- Ao terminar, bloqueie o Modo Teste, remova as chaves, encerre a escuta e limpe conversas e arquivos salvos. Histórico e downloads podem permanecer no dispositivo.

## Conferir uma versão

Baixe os arquivos de [Releases](https://github.com/cjoaovictor955/RoboVoice/releases). Compare o resultado do comando abaixo com o SHA-256 do arquivo na mesma versão.

```powershell
Get-FileHash -Algorithm SHA256 .\RoboVoice-Windows-x64.zip
```

Se houver divergência, não execute o arquivo. O resumo confere a integridade em relação ao arquivo publicado. Os executáveis Windows ainda não possuem assinatura Authenticode. O APK usa assinatura Android própria.
