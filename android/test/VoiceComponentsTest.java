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

    private static void fragmentedAudio() {
        SpeechEnvelope envelope = new SpeechEnvelope();
        envelope.configure(16000, 1);
        envelope.acceptPcm16(new byte[1599]);
        envelope.configure(4000, 1);
        envelope.acceptPcm16(null);
        envelope.acceptPcm16(new byte[0]);
        int[] expected = {0, 1, 99, 500, 700, 999, 1000, 0};
        byte[] pcm = new byte[400 * expected.length];
        for (int i = 0; i < expected.length; i++) {
            int value = (i % 2 == 0 ? 14 : -14) * expected[i];
            int pos = 400 * i + (i % 2 == 0 ? 0 : 398);
            pcm[pos] = (byte) value;
            pcm[pos + 1] = (byte) (value >> 8);
        }
        int start = 0;
        for (int end : new int[]{1, 255, 511, 799, 800, 801, 1398, 1654, pcm.length}) {
            envelope.acceptPcm16(java.util.Arrays.copyOfRange(pcm, start, end));
            expect(envelope.at(end / 400 * 50) == -1, "Incomplete frame published");
            start = end;
        }
        for (int i = 0; i < expected.length; i++) {
            int value = i == 0 ? expected[i] : (expected[i] * 2 + expected[i - 1]) / 3;
            expect(envelope.at(i * 50) == value, "Incorrect peak after byte split at frame " + i);
        }
    }

    private static void localAnswers() {
        expect(NativeVoice.localIntent(null) == -1, "Null intent input");
        expect(NativeVoice.localIntent(new byte[]{-1}) == -1, "Reject non-ASCII input");
        expect(NativeVoice.localIntent(new byte[0]) == 0, "Empty local input");
        expect(LocalReply.answer("Olá!").contains("Aura"), "Greeting in Portuguese");
        expect(LocalReply.answer("Oi, QUAL É O SEU NOME?").contains("Eu sou a Aura"), "Priority and case");
        expect(LocalReply.answer("Inscric\u0327o\u0303es no CEP").contains("equipe"), "Decomposed accents");
        expect(LocalReply.answer("Como esse robô funciona?").contains("tablet"), "Explain project");
        expect(LocalReply.answer("Qual o horário do CEP?").contains("equipe"), "No invented opening hours");
        expect(LocalReply.answer("O que é robótica?").contains("máquina"), "Robotics");
        expect(LocalReply.answer("Como-usar?").contains("manual"), "Replace punctuation with spaces");
        expect(LocalReply.answer("Oi! Até logo!").contains("próxima"), "Goodbye before greeting");
        expect(LocalReply.answer("Como  usar? oi2").contains("modo local"), "Exact phrase and word boundaries");
        expect(LocalReply.answer("!!!").contains("modo local"), "Empty normalized question");
        expect(LocalReply.answer("Pergunta externa").contains("modo local"), "Local limitations");
    }

    public static void main(String[] args) {
        amplitude();
        fragmentedAudio();
        localAnswers();
        System.out.println("Voice components OK: PCM16, stereo, silence, boundaries, local replies");
    }
}
