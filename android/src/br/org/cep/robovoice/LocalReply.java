package br.org.cep.robovoice;

import java.text.Normalizer;
import java.util.Locale;

final class LocalReply {
    private LocalReply() {}

    static String answer(String question) {
        String q = Normalizer.normalize(question.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").replaceAll("[^a-z0-9 ]", " ").trim();
        if (q.matches(".*\\b(quem e voce|seu nome|como voce se chama)\\b.*"))
            return "Eu sou a Aura, a voz deste robô do CEP Bairro da Juventude. Que bom te conhecer!";
        if (q.matches(".*\\b(horario|inscricao|inscricoes|matricula|vagas|onde|telefone|cursos)\\b.*"))
            return "Não tenho esses detalhes aqui. Procure a equipe do CEP Bairro da Juventude para confirmar.";
        if (q.matches(".*\\b(cep|bairro da juventude|projeto|funciona|quem te criou)\\b.*"))
            return "Este robô é um projeto do CEP Bairro da Juventude. O tablet faz o meu rosto, escuta a sua pergunta e me dá voz.";
        if (q.matches(".*\\b(robotica|o que e um robo)\\b.*"))
            return "Um robô é uma máquina programada para realizar tarefas. Posso, por exemplo, escutar você com um microfone e responder usando o alto-falante.";
        if (q.matches(".*\\b(ajuda|como usar|voce faz|barulho)\\b.*"))
            return "No modo manual, toque para começar a falar e de novo para enviar. Você também pode digitar. Experimente perguntar como o robô funciona.";
        if (q.matches(".*\\b(tchau|ate logo|obrigado|obrigada)\\b.*"))
            return "Foi muito bom conversar com você. Até a próxima!";
        if (q.matches(".*\\b(oi|ola|bom dia|boa tarde|boa noite|tudo bem)\\b.*"))
            return "Olá! Eu sou a Aura. Boas-vindas ao CEP Bairro da Juventude! Quer saber como o robô funciona?";
        return "No modo local, posso falar sobre este projeto e explicar como usar o robô. O que você gostaria de saber sobre ele?";
    }
}
