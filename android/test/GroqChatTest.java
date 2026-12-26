package br.org.cep.robovoice;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Standalone JVM contract test. Intercepts HTTPS in this process without making any network calls. */
public final class GroqChatTest {
    private static final String KEY = "TEST_ONLY_NOT_A_CREDENTIAL";
    private static final String QUESTION = "Como é a \"Aura\"?\nExplique.";
    private static final String[] HISTORY = {"Oi", "Olá", "Tudo bem?", "Tudo!", "E você?", "Também."};
    private static FakeHttps last;
    private static int requests;
    private static int status;
    private static String response;

    private static final class FakeHttps extends HttpsURLConnection {
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        String auth;
        boolean closed;
        FakeHttps(URL url) { super(url); }
        @Override public void setRequestProperty(String name, String value) {
            if ("Authorization".equals(name)) auth = value;
            super.setRequestProperty(name, value);
        }
        @Override public OutputStream getOutputStream() { return body; }
        @Override public int getResponseCode() throws SocketTimeoutException {
            if (status == 0) throw new SocketTimeoutException(KEY);
            return status;
        }
        @Override public InputStream getInputStream() {
            expect(status == 200, "Must not use upstream error body");
            return new ByteArrayInputStream(response.getBytes(StandardCharsets.UTF_8));
        }
        @Override public void connect() { throw new AssertionError("No real connection expected"); }
        @Override public void disconnect() { closed = true; }
        @Override public boolean usingProxy() { return false; }
        @Override public String getCipherSuite() { return null; }
        @Override public Certificate[] getLocalCertificates() { return null; }
        @Override public Certificate[] getServerCertificates() { return null; }
    }

    private static void expect(boolean ok, String description) {
        if (!ok) throw new AssertionError(description);
    }

    private static void rejected(StudioChat chat, String key, String[] history, String expected, int sent) {
        int before = requests;
        try {
            chat.request(key, history, QUESTION);
            throw new AssertionError("Expected safe failure");
        } catch (StudioChat.Failure failure) {
            String text = failure.getMessage();
            expect(text.contains(expected) && !text.contains(KEY), "Unexpected message or leaked key");
            expect(requests == before + sent && last.closed, "Unexpected request, retry or open connection");
        }
    }

    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(protocol -> !"https".equals(protocol) ? null : new URLStreamHandler() {
            @Override protected FakeHttps openConnection(URL url) {
                requests++;
                return last = new FakeHttps(url);
            }
        });
        status = 200;
        response = """
                {"choices":[{"message":{"reasoning":"ignored","content":" Olá, eu sou a Aura! "},
                 "finish_reason":"stop"}]}
                """;
        String reply = new StudioChat().request(KEY, HISTORY, QUESTION);
        expect(reply.equals("Olá, eu sou a Aura!"), "Speak only the answer");
        expect(requests == 1 && last.closed, "Exactly one request, then disconnect");
        expect(last.getURL().toExternalForm().equals("https://api.groq.com/openai/v1/chat/completions"),
                "Direct Groq HTTPS endpoint without query parameters");
        expect(last.getRequestMethod().equals("POST") && ("Bearer " + KEY).equals(last.auth),
                "HTTP method and session authorization");
        expect(!last.getInstanceFollowRedirects() && !last.getUseCaches(), "No redirects or caching");
        expect(last.getConnectTimeout() == 6000 && last.getReadTimeout() == 20000, "Bounded network waits");
        String raw = last.body.toString(StandardCharsets.UTF_8);
        JSONObject json = new JSONObject(raw);
        expect(!raw.contains(KEY) && !json.has("apiKey") && !json.has("provider"), "No key in body");
        expect(json.getString("model").equals("openai/gpt-oss-20b")
                && json.getInt("max_completion_tokens") == 480 && !json.getBoolean("include_reasoning")
                && json.getString("reasoning_effort").equals("low"), "Groq chat settings");
        JSONArray messages = json.getJSONArray("messages");
        expect(messages.length() == HISTORY.length + 2
                && messages.getJSONObject(0).getString("role").equals("system"), "System message");
        for (int i = 0; i <= HISTORY.length; i++) {
            JSONObject turn = messages.getJSONObject(i + 1);
            expect(turn.getString("role").equals(i % 2 == 0 ? "user" : "assistant"), "Role order");
            expect(turn.getString("content").equals(i < HISTORY.length ? HISTORY[i] : QUESTION),
                    "Turn order and UTF-8 escaping");
        }

        for (String invalid : new String[]{"", KEY + "\r\nInjected: yes", " ", "x".repeat(513), "é"})
            rejected(new StudioChat(), invalid, HISTORY, "chave", 0);
        rejected(new StudioChat(), KEY, new String[]{"Oi"}, "Conversa", 0);
        rejected(new StudioChat(), KEY, new String[8], "Conversa", 0);
        StudioChat cancelled = new StudioChat();
        cancelled.cancel();
        rejected(cancelled, KEY, HISTORY, "cancelada", 0);

        for (int code : new int[]{302, 401, 403, 429, 503, 0}) {
            status = code;
            rejected(new StudioChat(), KEY, HISTORY, code == 0 ? "demorou" : "(" + code + ")", 1);
        }
        status = 200;
        response = "invalid-" + KEY;
        rejected(new StudioChat(), KEY, HISTORY, "inválida", 1);
        response = "{\"choices\":[]}";
        rejected(new StudioChat(), KEY, HISTORY, "inválida", 1);
        response = "{\"choices\":[{\"message\":{\"content\":null}}]}";
        rejected(new StudioChat(), KEY, HISTORY, "texto", 1);
        response = "{\"choices\":[{\"finish_reason\":\"length\",\"message\":{\"content\":\"Oi\"}}]}";
        rejected(new StudioChat(), KEY, HISTORY, "incompleta", 1);
        response = "{\"choices\":[{\"message\":{\"content\":\"" + "a".repeat(1801) + "\"}}]}";
        rejected(new StudioChat(), KEY, HISTORY, "longa", 1);
        response = "x".repeat(65537);
        rejected(new StudioChat(), KEY, HISTORY, "longa", 1);
        System.out.println("GroqChatTest passed (offline, " + requests + " simulated requests).");
    }
}
