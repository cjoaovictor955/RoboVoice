//! Roteamento local do robô. Os três clientes fornecem texto em minúsculas
//! e sem acentos. Todas as correspondências usam os limites ASCII de palavra.
//! O scanner é linear, não aloca e não armazena a conversa.

fn word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_'
}

fn begins(s: &[u8], phrase: &[u8]) -> bool {
    s.starts_with(phrase) && !s.get(phrase.len()).is_some_and(|&b| word(b))
}

fn choose(slot: &mut u8, id: u8) {
    if *slot == 0 || id < *slot {
        *slot = id;
    }
}

// IDs seguem as mensagens existentes em cada interface. Uma saudação nunca
// deve ocultar uma pergunta sobre vagas ou inscrições.
fn android(s: &[u8], token: &[u8], result: &mut u8) {
    match token {
        b"horario" | b"inscricao" | b"inscricoes" | b"matricula" | b"vagas" | b"onde"
        | b"telefone" | b"cursos" => choose(result, 2),
        b"cep" | b"projeto" | b"funciona" => choose(result, 3),
        b"robotica" => choose(result, 4),
        b"ajuda" | b"barulho" => choose(result, 5),
        b"tchau" | b"obrigado" | b"obrigada" => choose(result, 6),
        b"oi" | b"ola" => choose(result, 7),
        _ if begins(s, b"quem e voce")
            || begins(s, b"seu nome")
            || begins(s, b"como voce se chama") =>
        {
            choose(result, 1)
        }
        _ if begins(s, b"bairro da juventude") || begins(s, b"quem te criou") => choose(result, 3),
        _ if begins(s, b"o que e um robo") => choose(result, 4),
        _ if begins(s, b"como usar") || begins(s, b"voce faz") => choose(result, 5),
        _ if begins(s, b"ate logo") => choose(result, 6),
        _ if greeting(s) || begins(s, b"tudo bem") => choose(result, 7),
        _ => {}
    }
}

fn greeting(s: &[u8]) -> bool {
    begins(s, b"bom dia") || begins(s, b"boa tarde") || begins(s, b"boa noite")
}

fn local(s: &[u8], token: &[u8], result: &mut u8) {
    match token {
        b"matricula" | b"matriculas" | b"inscricoes" | b"inscricao" | b"curso" | b"cursos"
        | b"horario" | b"horarios" | b"vaga" | b"vagas" | b"endereco" | b"telefone"
        | b"contato" => choose(result, 1),
        b"cep" | b"projeto" | b"robo" => choose(result, 2),
        b"barulho" | b"microfone" => choose(result, 3),
        b"obrigado" | b"obrigada" | b"valeu" | b"tchau" => choose(result, 4),
        b"oi" | b"ola" => choose(result, 5),
        b"ajuda" => choose(result, 7),
        b"tablet" | b"apresentacao" => choose(result, 8),
        b"foto" | b"fotografia" | b"camera" => choose(result, 9),
        b"internet" | b"web" => choose(result, 10),
        _ if token.starts_with(b"pesquis") => choose(result, 10),
        _ if begins(s, b"bairro da juventude") => choose(result, 2),
        _ if begins(s, b"como falo")
            || begins(s, b"como falar")
            || begins(s, b"como conversar") =>
        {
            choose(result, 3)
        }
        _ if begins(s, b"ate mais") => choose(result, 4),
        _ if greeting(s) => choose(result, 5),
        _ if begins(s, b"seu nome")
            || begins(s, b"quem e voce")
            || begins(s, b"como voce se chama") =>
        {
            choose(result, 6)
        }
        _ if begins(s, b"o que voce faz")
            || begins(s, b"o que pode fazer")
            || begins(s, b"suas funcoes") =>
        {
            choose(result, 7)
        }
        _ if begins(s, b"tela cheia") => choose(result, 8),
        _ => {}
    }
}

#[derive(Default)]
struct Reactions {
    greeting: bool,
    confirmation: bool,
    suggestion: bool,
    sympathy: bool,
    positive: bool,
    attention: bool,
    question: bool,
    support: bool,
}

impl Reactions {
    fn observe(&mut self, s: &[u8], token: &[u8], start: bool) {
        if start
            && (matches!(token, b"oi" | b"ola")
                || greeting(s)
                || begins(s, b"bem-vindo")
                || begins(s, b"bem-vindos")
                || begins(s, b"bem-vinda")
                || begins(s, b"bem-vindas"))
        {
            self.greeting = true;
        }
        match token {
            b"pronto" | b"consegui" | b"concluido" | b"finalizado" | b"resolvido" | b"feito"
            | b"sucesso" => self.confirmation = true,
            b"recomendo" => self.suggestion = true,
            b"obrigado" | b"obrigada" => self.sympathy = true,
            b"otimo" | b"excelente" | b"maravilhoso" | b"maravilhosa" => self.positive = true,
            b"atencao" | b"cuidado" | b"alerta" | b"importante" | b"risco" => self.attention = true,
            b"curiosidade" => self.question = true,
            _ if begins(s, b"deu certo") || begins(s, b"tudo certo") => self.confirmation = true,
            _ if begins(s, b"uma ideia")
                || begins(s, b"minha sugestao")
                || begins(s, b"eu sugiro")
                || begins(s, b"podemos tentar")
                || begins(s, b"uma alternativa") =>
            {
                self.suggestion = true
            }
            _ if begins(s, b"conte comigo")
                || begins(s, b"estou com voce")
                || begins(s, b"sinto muito")
                || begins(s, b"vai ficar tudo bem") =>
            {
                self.support = true;
                self.sympathy = true;
            }
            _ if token == b"parabens" || begins(s, b"fico feliz") => {
                self.positive = true;
                self.sympathy = true;
            }
            _ if begins(s, b"que bom") || begins(s, b"boa noticia") => self.positive = true,
            _ if begins(s, b"nao e seguro") || begins(s, b"nao posso") => self.attention = true,
            _ if begins(s, b"e se")
                || begins(s, b"por que")
                || begins(s, b"como podemos")
                || begins(s, b"vamos explorar")
                || begins(s, b"vale investigar") =>
            {
                self.question = true
            }
            _ if begins(s, b"posso te ajudar") => self.support = true,
            _ => {}
        }
    }

    fn pack(self) -> u32 {
        let gesture = if self.greeting {
            1
        } else if self.confirmation {
            2
        } else if self.suggestion {
            3
        } else if self.sympathy {
            4
        } else {
            0
        };
        let mood = if self.support {
            4
        } else if self.attention {
            5
        } else if self.suggestion || self.question {
            3
        } else if self.confirmation {
            2
        } else if self.positive || self.greeting {
            1
        } else {
            0
        };
        gesture << 8 | mood << 16
    }
}

/// Byte inferior = resposta, segundo = gesto, terceiro = expressão.
/// Plataforma 0 é web, 1 é Android e 2 é Windows.
pub fn classify(text: &[u8], platform: u8) -> u32 {
    let mut result = 0;
    let mut reactions = Reactions::default();
    let mut start = true;
    let mut at = 0;
    while let Some(&c) = text.get(at) {
        if !word(c) {
            if !c.is_ascii_whitespace() {
                start = matches!(c, b'.' | b'!' | b'?');
            }
            at += 1;
            continue;
        }
        let begin = at;
        while text.get(at).is_some_and(|&b| word(b)) {
            at += 1;
        }
        let (Some(s), Some(token)) = (text.get(begin..), text.get(begin..at)) else {
            break;
        };
        if platform == 1 {
            android(s, token, &mut result);
        } else {
            local(s, token, &mut result);
            if platform == 0 {
                reactions.observe(s, token, start);
            }
        }
        start = false;
    }
    u32::from(result) | reactions.pack()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_routes_obey_each_clients_priorities() {
        for &(text, web, android) in &[
            ("oi, matricula no cep?", 1, 2),
            ("oi, quem e voce?", 5, 1),
            ("como conversar", 3, 0),
            ("como voce se chama", 6, 1),
            ("o que e um robo", 2, 4),
            ("bom dia", 5, 7),
            ("obrigada", 4, 6),
            ("cep", 2, 3),
            ("barulho", 3, 5),
            ("pesquisamos", 10, 0),
            ("microfones", 0, 0),
            ("", 0, 0),
        ] {
            assert_eq!(classify(text.as_bytes(), 0) & 255, web, "{text}");
            assert_eq!(classify(text.as_bytes(), 1) & 255, android, "{text}");
        }
    }

    #[test]
    fn boundaries_and_ambiguity() {
        assert_eq!(classify(b"oito boiada oi_ola", 0), 0);
        assert_eq!(
            classify(b"entao! ola. pronto, cuidado", 0),
            5 | 1 << 8 | 5 << 16
        );
        assert_eq!(classify(b"posso te ajudar", 0), 4 << 16);
        assert_eq!(
            classify(b"oi! sinto muito, pronto.", 0),
            5 | 1 << 8 | 4 << 16
        );
        assert_eq!(classify(b"ele disse oi", 0), 5);
        assert_eq!(classify(b"tecnologia. bem-vindas!", 0), 1 << 8 | 1 << 16);
    }
}
