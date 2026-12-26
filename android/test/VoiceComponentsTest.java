package br.org.cep.robovoice;

/** Device independent tests for the same speech data and replies used in the Android app. */
public final class VoiceComponentsTest {
    private static void expect(boolean ok, String description) {
        if (!ok) throw new AssertionError(description);
    }

    private static void amplitude() {
        SpeechEnvelope envelope = new SpeechEnvelope();
        envelope.acceptPcm16(new byte[1024]);
        expect(envelope.at(0) == -1, "No samples before the engine declares a PCM format");
        envelope.configure(16000, 2);
        // 50 ms of stereo PCM16, with speech only on the right channel.
        byte[] stereo = new byte[3200];
        for (int i = 3; i < stereo.length; i += 4) stereo[i] = (byte) 0x80;
        envelope.acceptPcm16(java.util.Arrays.copyOfRange(stereo, 0, 3));
        expect(envelope.at(0) == -1, "Partial chunk should not be displayed");
        envelope.acceptPcm16(java.util.Arrays.copyOfRange(stereo, 3, stereo.length));
        expect(envelope.at(0) == 1000, "Negative peaks and stereo channel must survive an odd byte split");
        envelope.acceptPcm16(new byte[6400]);
        expect(envelope.at(50) == 333, "Decay after speech");
        expect(envelope.at(100) == 0, "Silence");
        expect(envelope.at(150) == -1, "No fabricated samples beyond the audio");
        expect(envelope.at(-1) == -1, "No samples before playback");
        for (int i = 0; i < 3100; i++) envelope.acceptPcm16(stereo);
        expect(envelope.at(149999) == 1000 && envelope.at(150000) == -1, "Bounded memory");
    }

    private static void localAnswers() {
        expect(LocalReply.answer("Olá!").contains("Aura"), "Greeting in Portuguese");
        expect(LocalReply.answer("Como esse robô funciona?").contains("tablet"), "Explain project");
        expect(LocalReply.answer("Qual o horário do CEP?").contains("equipe"), "No invented opening hours");
        expect(LocalReply.answer("O que é robótica?").contains("máquina"), "Robotics");
        expect(LocalReply.answer("Pergunta externa").contains("modo local"), "Local limitations");
    }

    public static void main(String[] args) {
        amplitude();
        localAnswers();
        System.out.println("Voice components OK: PCM16, stereo, silence, boundaries, local replies");
    }
}
