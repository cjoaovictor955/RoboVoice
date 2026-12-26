import { AvatarProfile, AudioFilterType, EyeStyle, MouthStyle } from '../types';

export const PRESET_AVATARS: AvatarProfile[] = [
  {
    id: 'aura-7',
    name: 'AURA-7',
    tagline: 'Assistente Cibernética & Interface Neural',
    isPreset: true,
    eyeStyle: 'cyber_glow',
    mouthStyle: 'cyber_viseme',
    eyeColor: '#06b6d4',      // Cyan / Teal
    mouthColor: '#22d3ee',
    chassisColor: '#0f172a',  // Deep Slate
    accentGlow: '#0891b2',
    bgAtmosphere: 'oled_dark',
    lang: 'pt-BR',
    pitch: 1.15,
    rate: 1.05,
    volume: 1.0,
    audioFilter: 'natural',
    defaultExpression: 'happy',
    pupilTracking: true,
    blinkInterval: 3.5,
  },
  {
    id: 'bolt-x',
    name: 'BOLT-X',
    tagline: 'Unidade Tática Mecha & Processador de Bordo',
    isPreset: true,
    eyeStyle: 'anime_slit',
    mouthStyle: 'segmented_bars',
    eyeColor: '#f59e0b',      // Amber / Gold
    mouthColor: '#fbbf24',
    chassisColor: '#18181b',  // Zinc Carbon
    accentGlow: '#d97706',
    bgAtmosphere: 'grid_cyber',
    lang: 'pt-BR',
    pitch: 0.85,
    rate: 0.95,
    volume: 1.0,
    audioFilter: 'cyber_robot',
    defaultExpression: 'focused',
    pupilTracking: true,
    blinkInterval: 4.2,
  },
  {
    id: 'neo-9',
    name: 'NEO-9',
    tagline: 'Inteligência Sintética Cyberpunk 2099',
    isPreset: true,
    eyeStyle: 'retina_rings',
    mouthStyle: 'neon_aperture',
    eyeColor: '#ec4899',      // Neon Pink / Magenta
    mouthColor: '#f43f5e',
    chassisColor: '#09090b',  // Ultra Black
    accentGlow: '#db2777',
    bgAtmosphere: 'hologram',
    lang: 'pt-BR',
    pitch: 1.0,
    rate: 1.2,
    volume: 1.0,
    audioFilter: 'metallic_echo',
    defaultExpression: 'glitch',
    pupilTracking: true,
    blinkInterval: 2.8,
  },
  {
    id: 'echo-1',
    name: 'ECHO-1',
    tagline: 'Sintetizador Bio-Harmônico & Voz Serena',
    isPreset: true,
    eyeStyle: 'neon_minimal',
    mouthStyle: 'spectrum_equalizer',
    eyeColor: '#10b981',      // Emerald Green
    mouthColor: '#34d399',
    chassisColor: '#022c22',  // Forest Dark
    accentGlow: '#059669',
    bgAtmosphere: 'blueprint',
    lang: 'pt-BR',
    pitch: 0.95,
    rate: 0.9,
    volume: 1.0,
    audioFilter: 'natural',
    defaultExpression: 'neutral',
    pupilTracking: true,
    blinkInterval: 4.0,
  },
  {
    id: 'titan-v',
    name: 'TITAN-V',
    tagline: 'Autômato Pesado & Voz Sub-Harmônica',
    isPreset: true,
    eyeStyle: 'segmented_led',
    mouthStyle: 'matrix_dots',
    eyeColor: '#ef4444',      // Crimson Red
    mouthColor: '#f87171',
    chassisColor: '#1c1917',  // Warm Obsidian
    accentGlow: '#dc2626',
    bgAtmosphere: 'oled_dark',
    lang: 'pt-BR',
    pitch: 0.65,
    rate: 0.85,
    volume: 1.0,
    audioFilter: 'deep_bass_ai',
    defaultExpression: 'focused',
    pupilTracking: false,
    blinkInterval: 5.0,
  },
  {
    id: 'pixel-bot',
    name: 'PIXEL-BOT',
    tagline: 'Núcleo Retrô Arcade 8-Bits Chiptune',
    isPreset: true,
    eyeStyle: 'pixel_matrix',
    mouthStyle: 'matrix_dots',
    eyeColor: '#a855f7',      // Purple
    mouthColor: '#c084fc',
    chassisColor: '#1e1b4b',  // Indigo Night
    accentGlow: '#9333ea',
    bgAtmosphere: 'grid_cyber',
    lang: 'pt-BR',
    pitch: 1.35,
    rate: 1.15,
    volume: 1.0,
    audioFilter: 'radio_comm',
    defaultExpression: 'happy',
    pupilTracking: true,
    blinkInterval: 3.0,
  },
];

export const SAMPLE_TEXTS = [
  {
    title: 'Saudação do Sistema',
    text: 'Olá, humano! Todos os meus sistemas neurais e sintetizadores vocais estão operando em potência máxima. Como posso auxiliá-lo hoje?',
    category: 'Geral',
  },
  {
    title: 'Teste Rápido de Fonemas',
    text: 'Atenção: A, E, I, O, U! Papagaio, sapato, fósforo, relâmpago, inteligência artificial e sincronismo fonético perfeito.',
    category: 'Fonemas',
  },
  {
    title: 'Trava-Língua de Alta Velocidade',
    text: 'O rato roeu a rica roupa do rei de Roma, e a rainha com raiva resolveu remendar tudo em três segundos.',
    category: 'Velocidade',
  },
  {
    title: 'Relatório Tático de Bordo',
    text: 'Status do núcleo: Estável. Nível de energia: 98.4%. Protocolo de comunicação por voz ativado e calibrado.',
    category: 'Sci-Fi',
  },
  {
    title: 'Contagem Regressiva e Lançamento',
    text: 'Iniciando sequência de ignição em: três, dois, um... Motores de dobra ativados. Decolagem autorizada!',
    category: 'Sci-Fi',
  },
  {
    title: 'English Speech Verification',
    text: 'Welcome to the robotic speech synthesis laboratory. Every syllable and phoneme is smoothly interpolated in real time.',
    category: 'Inglês',
  },
];

export const EYE_STYLE_OPTIONS: { id: EyeStyle; label: string; desc: string }[] = [
  { id: 'cyber_glow', label: 'Cyber Glow', desc: 'Cápsulas iluminadas com pupila suave' },
  { id: 'segmented_led', label: 'LED Segmentado', desc: 'Matriz tática de pontos digitais' },
  { id: 'retina_rings', label: 'Anéis de Retina', desc: 'Scanner concêntrico holográfico' },
  { id: 'anime_slit', label: 'Visor Angular', desc: 'Olhar angular esportivo mecha' },
  { id: 'pixel_matrix', label: 'Pixel Matrix', desc: 'Grade retrô estilo arcade 8-bit' },
  { id: 'neon_minimal', label: 'Neon Minimal', desc: 'Arcos geométricos modernos' },
];

export const MOUTH_STYLE_OPTIONS: { id: MouthStyle; label: string; desc: string }[] = [
  { id: 'cyber_viseme', label: 'Visema Vetorial OLED', desc: 'Boca suave com abertura e curvatura precisa' },
  { id: 'spectrum_equalizer', label: 'Equalizador de Frequência', desc: 'Barras verticais dinâmicas de áudio' },
  { id: 'matrix_dots', label: 'Matriz de Pontos', desc: 'Display de LED matricial em tempo real' },
  { id: 'neon_aperture', label: 'Abertura Laser', desc: 'Fenda horizontal com núcleo pulsante' },
  { id: 'segmented_bars', label: 'Visor Segmentado', desc: 'Barras poligonais industriais' },
];

export const AUDIO_FILTER_OPTIONS: { id: AudioFilterType; label: string; desc: string; icon: string }[] = [
  { id: 'natural', label: 'Voz Cristalina (Padrão)', desc: 'Áudio limpo, sem processamento adicional', icon: 'Sparkles' },
  { id: 'cyber_robot', label: 'Modulação Robótica', desc: 'Filtro ressonante com modulação de anel', icon: 'Cpu' },
  { id: 'metallic_echo', label: 'Eco Metálico', desc: 'Ressonador de câmara com atraso curto', icon: 'Volume2' },
  { id: 'deep_bass_ai', label: 'Grave Profundo IA', desc: 'Realce de sub-harmônicos e compressão', icon: 'Activity' },
  { id: 'radio_comm', label: 'Rádio Comunicador', desc: 'Filtro passa-banda estilo walkie-talkie', icon: 'Radio' },
];
