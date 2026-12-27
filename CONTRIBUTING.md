# Como contribuir

Descreva o problema em português, com a versão, o dispositivo, o resultado esperado e o que aconteceu. Para falhas de segurança, use o [canal privado](SECURITY.md).

## Verificar uma mudança

Na raiz do projeto, com Node.js 20 ou superior e npm, execute no PowerShell os comandos abaixo. Nos outros sistemas, use `npm` no lugar de `npm.cmd`.

```powershell
npm.cmd ci
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

Use `npm.cmd run dev` para testar o servidor local. Confira a abertura, a apresentação por toque, o cancelamento e a volta ao Estúdio em uma tela pequena. Use dados fictícios. Não inclua chaves, históricos, gravações ou arquivos de assinatura no envio.

- Para mudar o Rust ou o C++ da web ou do servidor, [recompile os módulos WebAssembly](GUIA.md#migração-gradual-para-rust-e-c) antes de testar. Confira também o binário correspondente ao alterar o catálogo de vozes.
- Para Windows, siga a [compilação e a verificação do pacote](desktop/README.md).
- Para Android, consulte o [guia do APK](android/BUILD.md).
- Para o site, edite os fontes. A pasta `docs` contém a saída publicada do GitHub Pages. Preserve `.nojekyll` ao atualizar os arquivos gerados.

Inclua no pedido de alteração o motivo, os testes executados e os limites da verificação.
