// O Vite inclui o módulo como URL de dados no chunk de voz e no HTML portátil.
// Este é o mesmo binário consumido diretamente pelo servidor local.
import binary from '../../audio-core/audio-core.wasm?url&inline';

export const AUDIO_CORE_BASE64 = binary.slice(binary.indexOf(',') + 1);
