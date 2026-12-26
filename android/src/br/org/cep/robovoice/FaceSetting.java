package br.org.cep.robovoice;

enum FaceSetting {
    SPACING("Distância entre olhos", 74, 121, 100),
    EYES("Largura dos olhos", 65, 120, 100),
    HEIGHT("Abertura dos olhos", 55, 130, 100),
    TILT("Inclinação dos olhos", -18, 18, 0, "°"),
    TINT("Fundo dos olhos", 0, 60, 13),
    IRIS("Diâmetro da íris", 55, 115, 100),
    PUPIL("Pupila", 45, 130, 100),
    RING("Espessura do anel", 15, 150, 100),
    GLOW("Brilho da íris", 0, 150, 100),
    REFLECTION("Reflexo", 0, 100, 100),
    BROW("Altura das sobrancelhas", -18, 18, 0, " px"),
    WEIGHT("Espessura das sobrancelhas", 0, 200, 100),
    ANGLE("Inclinação das sobrancelhas", -22, 22, 0, "°"),
    WIDTH("Largura da boca", 50, 150, 100),
    LIPS("Espessura da boca", 30, 180, 100),
    SMILE("Curvatura do sorriso", -16, 27, 11, " px"),
    MOUTH("Altura da boca", -25, 25, 0, " px"),
    JAW("Abertura ao falar", 20, 150, 100),
    TRAVEL("Movimento do olhar", 0, 130, 100),
    PULSE("Pulso ao ouvir", 0, 150, 100);

    final String label, unit, key;
    final int min, max, initial;
    FaceSetting(String label, int min, int max, int initial) {
        this(label, min, max, initial, "%");
    }

    FaceSetting(String label, int min, int max, int initial, String unit) {
        this.label = label;
        this.min = min;
        this.max = max;
        this.initial = initial;
        this.unit = unit;
        this.key = "face." + name();
    }

    @Override public String toString() { return label; }

    int clamp(int value) { return Math.max(min, Math.min(max, value)); }

    static int[] defaults() {
        FaceSetting[] options = values();
        int[] values = new int[options.length];
        for (FaceSetting option : options) values[option.ordinal()] = option.initial;
        return values;
    }
}
