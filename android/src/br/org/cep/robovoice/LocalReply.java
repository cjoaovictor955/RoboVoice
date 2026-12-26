package br.org.cep.robovoice;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

final class LocalReply {
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NON_WORD = Pattern.compile("[^a-z0-9 ]");

    private LocalReply() {}

    static String answer(String question) {
        String decomposed = Normalizer.normalize(question.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        String plain = MARKS.matcher(decomposed).replaceAll("");
        String q = NON_WORD.matcher(plain).replaceAll(" ").trim();
        switch (NativeVoice.localIntent(q.getBytes(StandardCharsets.US_ASCII))) {
            case 1:
                return "Eu sou a Aura, a voz deste robô do CEP Bairro da Juventude. Que bom te conhecer!";
            case 2:
                return "Não tenho esses detalhes aqui. Procure a equipe do CEP Bairro da Juventude para confirmar.";
            case 3:
                return "Este robô é um projeto do CEP Bairro da Juventude. O tablet faz o meu rosto, escuta a sua pergunta e me dá voz.";
            case 4:
                return "Um robô é uma máquina programada para realizar tarefas. Posso, por exemplo, escutar você com um microfone e responder usando o alto-falante.";
            case 5:
                return "No modo manual, toque para começar a falar e de novo para enviar. Você também pode digitar. Experimente perguntar como o robô funciona.";
            case 6:
                return "Foi muito bom conversar com você. Até a próxima!";
            case 7:
                return "Olá! Eu sou a Aura. Boas-vindas ao CEP Bairro da Juventude! Quer saber como o robô funciona?";
            case 0:
                return "No modo local, posso falar sobre este projeto e explicar como usar o robô. O que você gostaria de saber sobre ele?";
            default:
                throw new IllegalStateException("Invalid Android intent");
        }
    }
}
