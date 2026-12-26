// Compatibility for older build commands. Packaging lives entirely in PowerShell and Cargo.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
if (process.argv.length > 2) throw Error('Use desktop/build-native.ps1. A montagem web parcial foi encerrada.');
execFileSync('pwsh', ['-NoProfile','-File',fileURLToPath(new URL('./build-native.ps1',import.meta.url))],{stdio:'inherit'});
