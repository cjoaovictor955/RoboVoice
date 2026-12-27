package br.org.cep.robovoice;

import java.lang.management.ManagementFactory;
import java.util.Random;

// Somente no JDK de desenvolvimento. O motor já fornece o bloco PCM.
final class EnvelopeBenchmark {
    private static final byte[] PCM = new byte[3200];
    private static volatile SpeechEnvelope keep;
    private static int sum;

    private static void run(int blocks, int turns) {
        for (int t = 0; t < turns; t++) {
            SpeechEnvelope env = new SpeechEnvelope();
            if (blocks != 0) env.configure(16000, 1);
            for (int j = 0; j < blocks; j++) env.acceptPcm16(PCM);
            keep = env;
            sum += env.at(blocks * 100 - 1);
        }
    }

    public static void main(String[] args) {
        new Random(42).nextBytes(PCM);
        com.sun.management.ThreadMXBean bean =
            (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        bean.setThreadAllocatedMemoryEnabled(true);
        for (int n : new int[]{0, 50, 300, 1500}) {
            int turns = n == 0 ? 10000 : n == 50 ? 2000 : n == 300 ? 300 : 50;
            run(n, 100);
            for (int i = 0; i < 3; i++) {
                long start = bean.getCurrentThreadAllocatedBytes();
                long time = System.nanoTime();
                run(n, turns);
                long elapsed = System.nanoTime() - time;
                long bytes = bean.getCurrentThreadAllocatedBytes() - start;
                System.out.printf("Fala %d s, %d bytes Java, %d ns, controle %d%n",
                    n / 10, bytes / turns, elapsed / turns, sum);
            }
        }
    }
}
