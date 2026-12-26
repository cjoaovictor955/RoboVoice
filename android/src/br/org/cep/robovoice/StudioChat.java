package br.org.cep.robovoice;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** One text-only request to Groq with a key supplied for the current session. */
final class StudioChat {
    private static final String ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
    private static final String MODEL = "openai/gpt-oss-20b";
    static final int MAX_HISTORY_MESSAGES = 6;
    static final int MAX_KEY_LENGTH = 512;
    private static final String INSTRUCTIONS =
            "Você é a Aura, voz do robô do CEP Bairro da Juventude. Responda em português do Brasil, "
            + "em até três frases naturais e curtas, sem formatação. Acolha o público escolar. "
            + "Não solicite dados pessoais nem invente informações sobre a instituição. "
            + "Em caso de dúvida institucional, oriente a consultar a equipe do CEP.";
    private volatile HttpsURLConnection connection;
    private volatile boolean cancelled;

    static boolean validKey(String key) {
        if (key.isEmpty() || key.length() > MAX_KEY_LENGTH) return false;
        for (int i = 0; i < key.length(); i++) {
            char c = key.charAt(i);
            if (c < '!' || c > '~') return false;
        }
        return true;
    }

    void cancel() {
        cancelled = true;
        HttpsURLConnection active = connection;
        // Some devices block disconnect() until an in-flight read exits.
        if (active != null) new Thread(active::disconnect, "Cancelar resposta").start();
    }

    static final class Failure extends Exception {
        private static final long serialVersionUID = 1L;
        Failure(String message) { super(message); }
    }

    private static Failure httpFailure(int status) {
        String text;
        if (status == 401 || status == 403) text = "Confira a chave e o acesso à Groq em Ajustes.";
        else if (status == 429) text = "Limite da Groq atingido. Aguarde ou use o modo local.";
        else if (status >= 500) text = "Serviço de IA indisponível. Tente mais tarde.";
        else text = "A Groq recusou a solicitação. Confira os ajustes de IA.";
        return new Failure(text + " (" + status + ")");
    }

    String request(String key, String[] history, String question) throws Failure {
        if (cancelled) throw new Failure("Consulta cancelada.");
        if (!validKey(key)) throw new Failure("Confira a chave da Groq em Ajustes.");
        if (history.length > MAX_HISTORY_MESSAGES || history.length % 2 != 0)
            throw new Failure("Conversa inválida. Apague a conversa em Ajustes.");
        try {
            JSONArray turns = new JSONArray();
            turns.put(new JSONObject().put("role", "system").put("content", INSTRUCTIONS));
            for (int i = 0; i <= history.length; i++) {
                turns.put(new JSONObject().put("role", i % 2 == 0 ? "user" : "assistant")
                        .put("content", i == history.length ? question : history[i]));
            }
            byte[] body = new JSONObject().put("model", MODEL).put("messages", turns)
                    .put("temperature", 0.7).put("max_completion_tokens", 480)
                    .put("reasoning_effort", "low").put("include_reasoning", false)
                    .toString().getBytes(StandardCharsets.UTF_8);
            HttpsURLConnection http = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
            connection = http;
            if (cancelled) throw new IOException();
            http.setConnectTimeout(6000);
            http.setReadTimeout(20000);
            http.setInstanceFollowRedirects(false);
            http.setUseCaches(false);
            http.setDoOutput(true);
            http.setRequestMethod("POST");
            http.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            http.setRequestProperty("Authorization", "Bearer " + key);
            http.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = http.getOutputStream()) {
                if (cancelled) throw new IOException();
                out.write(body);
            }
            int status = http.getResponseCode();
            if (status != 200) throw httpFailure(status);
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            try (InputStream in = http.getInputStream()) {
                byte[] block = new byte[2048];
                int n;
                while ((n = in.read(block)) != -1) {
                    if (cancelled) throw new IOException();
                    if (result.size() + n > 65536) throw new Failure("Resposta muito longa. Peça um resumo.");
                    result.write(block, 0, n);
                }
            }
            JSONObject choice = new JSONObject(result.toString("UTF-8"))
                    .getJSONArray("choices").getJSONObject(0);
            if ("length".equals(choice.optString("finish_reason")))
                throw new Failure("Resposta incompleta. Peça um resumo.");
            Object value = choice.getJSONObject("message").opt("content");
            String reply = value instanceof String ? ((String) value).trim() : "";
            if (reply.isEmpty()) throw new Failure("A IA não respondeu em texto. Tente outra pergunta.");
            if (reply.length() > 1800) throw new Failure("Resposta muito longa. Peça um resumo.");
            return reply;
        } catch (SocketTimeoutException error) {
            throw new Failure("A IA demorou a responder. Tente novamente.");
        } catch (JSONException error) {
            throw new Failure("A Groq devolveu uma resposta inválida.");
        } catch (IOException | SecurityException error) {
            throw new Failure("Sem acesso à Groq. Confira a internet ou use o modo local.");
        } finally {
            if (connection != null) connection.disconnect();
            connection = null;
        }
    }
}
