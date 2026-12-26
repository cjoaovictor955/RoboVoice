package br.org.cep.robovoice;

import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static br.org.cep.robovoice.NativeVoice.*;

/** All turn transitions run on the main thread. Async callbacks belong to a single source. */
final class VoiceSession {
    private static final String GREETING = "Oi! Eu sou a Aura, do CEP Bairro da Juventude. Como posso ajudar?";

    interface Display {
        void show(int state, String message, SpeechEnvelope audio);
    }

    private final Context context;
    private final Display display;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ArrayList<String> history = new ArrayList<>();
    private TextToSpeech speech;
    private boolean initialized, ready, auto, captions, closed;
    private int state = IDLE, sequence, silenceRetries;
    private String draft = "", answer = "", lastReply = "", key = "";
    private int rate = 100, playbackRate;
    private StudioChat request;
    private Future<?> pending;
    private SpeechRecognizer microphone;
    private volatile Playback playing;
    private final Runnable timeout = () -> reset(state == SPEAKING && !answer.isEmpty()
            ? "A voz não terminou. " + answer : "Tempo esgotado. Toque para tentar novamente.");
    private final Runnable resume = this::listen;

    private static final class Playback {
        final String id;
        final SpeechEnvelope audio = new SpeechEnvelope();
        Playback(int sequence) { id = Integer.toString(sequence); }
    }

    VoiceSession(Context context, Display display) {
        this.context = context.getApplicationContext();
        this.display = display;
        speech = new TextToSpeech(this.context, status -> ui.post(() -> {
            if (closed) return;
            initialized = true;
            ready = status == TextToSpeech.SUCCESS
                    && speech.setLanguage(new Locale("pt", "BR")) >= 0
                    && speech.setOnUtteranceProgressListener(new SpeechEvents()) == TextToSpeech.SUCCESS;
            if (state == SPEAKING && playing == null) speak();
        }));
    }

    void configure(int rate, boolean captions) {
        this.rate = rate;
        this.captions = captions;
    }

    boolean online() { return !key.isEmpty(); }

    void clearHistory() {
        history.clear();
        lastReply = "";
    }

    void connect(String sessionKey) {
        key = sessionKey;
        clearHistory();
    }

    boolean active() { return state != IDLE; }

    boolean hasReply() { return !lastReply.isEmpty(); }

    void replay() { replay(rate); }

    void replay(int speed) {
        if (closed || active()) return;
        // Reuse the typed turn transitions but bypass recognition, chat and history.
        auto = false;
        state = next(state, TEXT, false);
        play(hasReply() ? lastReply : GREETING, speed);
    }

    void tap(boolean continuous) {
        if (!active()) {
            auto = continuous;
            silenceRetries = 0;
        }
        state = next(state, TAP, auto);
        if (state == LISTENING) listen();
        else if (state == FINISHING && microphone != null) {
            display.show(state, "Concluindo a escuta…", null);
            armTimeout(6500);
            try {
                microphone.stopListening();
            } catch (RuntimeException error) {
                reset("Não foi possível concluir a escuta. Tente digitar.");
            }
        } else if (state == THINKING) ask(draft);
        else reset("");
    }

    void type(String text) {
        reset("");
        state = next(state, TEXT, false);
        ask(text);
    }

    private void listen() {
        draft = "";
        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            reset("Este tablet não possui reconhecimento de voz. Use Digitar.");
            return;
        }
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR")
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        display.show(state, "Abrindo o microfone…", null);
        armTimeout(10000);
        try {
            microphone = SpeechRecognizer.createSpeechRecognizer(context);
            microphone.setRecognitionListener(new RecognitionEvents(microphone));
            microphone.startListening(intent);
        } catch (RuntimeException error) {
            reset("Não consegui abrir o microfone. Confira as permissões ou digite.");
        }
    }

    private void releaseMicrophone() {
        SpeechRecognizer previous = microphone;
        microphone = null;
        if (previous != null) {
            if (state == IDLE) previous.cancel();
            previous.destroy();
        }
    }

    private static String transcript(Bundle result) {
        ArrayList<String> options = result == null ? null :
                result.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (options == null || options.isEmpty() || options.get(0) == null) return "";
        return options.get(0).trim();
    }

    private final class RecognitionEvents implements RecognitionListener {
        private final SpeechRecognizer source;
        RecognitionEvents(SpeechRecognizer source) { this.source = source; }

        @Override public void onReadyForSpeech(Bundle parameters) {
            if (source != microphone || state != LISTENING) return;
            display.show(state, auto ? "Ouvindo em modo contínuo" : "Ouvindo…", null);
            armTimeout(45000);
        }

        @Override public void onPartialResults(Bundle result) {
            if (source != microphone) return;
            String words = transcript(result);
            if (!words.isEmpty()) {
                draft = words;
                if (captions && state == LISTENING) display.show(state, draft, null);
            }
        }

        @Override public void onResults(Bundle result) {
            if (source != microphone) return;
            String finalText = transcript(result);
            if (!finalText.isEmpty()) draft = finalText;
            if (draft.isEmpty()) {
                onError(SpeechRecognizer.ERROR_NO_MATCH);
                return;
            }
            releaseMicrophone();
            silenceRetries = 0;
            state = next(state, RESULT, auto);
            if (state == WAITING) {
                display.show(state, draft, null);
                armTimeout(45000);
            } else if (state == THINKING) ask(draft);
        }

        @Override public void onError(int error) {
            if (source != microphone) return;
            if (error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || error == SpeechRecognizer.ERROR_NO_MATCH) {
                if (!draft.isEmpty() && !auto) {
                    // A manual turn can still use the visible partial after the second tap.
                    onResults(null);
                } else if (auto && state == LISTENING && silenceRetries++ < 2) {
                    releaseMicrophone();
                    display.show(state, "Aguardando sua voz…", null);
                    ui.removeCallbacks(timeout);
                    ui.postDelayed(resume, 800);
                } else reset("Não ouvi uma pergunta. Toque para tentar novamente.");
            } else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                reset("Permita o microfone nos ajustes do Android ou use Digitar.");
            } else if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
                reset("O reconhecimento precisa de conexão neste tablet. Use Digitar.");
            } else if (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                    error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) {
                reset("Instale o reconhecimento de português do Brasil no tablet ou digite.");
            } else reset("O reconhecimento falhou (" + error + "). Toque de novo ou digite.");
        }

        @Override public void onBeginningOfSpeech() {}
        @Override public void onEndOfSpeech() {}
        @Override public void onRmsChanged(float rms) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEvent(int type, Bundle value) {}
    }

    private void ask(String question) {
        draft = "";
        if (question.isEmpty() || question.length() > 2000) {
            reset("Faça uma pergunta de até 2.000 caracteres.");
            return;
        }
        if (!online()) {
            reply(LocalReply.answer(question));
            return;
        }
        display.show(state, "Pensando…", null);
        armTimeout(28000);
        StudioChat current = new StudioChat();
        request = current;
        String[] turns = history.toArray(new String[0]);
        String credential = key;
        pending = worker.submit(() -> {
            try {
                String text = current.request(credential, turns, question);
                ui.post(() -> {
                    if (request != current) return;
                    request = null;
                    pending = null;
                    if (history.size() >= StudioChat.MAX_HISTORY_MESSAGES) history.subList(0, 2).clear();
                    history.add(question);
                    history.add(text);
                    reply(text);
                });
            } catch (StudioChat.Failure failure) {
                ui.post(() -> {
                    if (request == current) reset(failure.getMessage());
                });
            }
        });
    }

    private void reply(String text) {
        lastReply = text;
        play(text, rate);
    }

    private void play(String text, int speed) {
        state = next(state, REPLY, auto);
        answer = text;
        playbackRate = speed;
        display.show(state, captions ? answer : "", null);
        if (initialized) speak();
        else armTimeout(7000);
    }

    private void speak() {
        if (!ready) {
            reset("Voz em português indisponível. " + answer);
            return;
        }
        Playback turn = new Playback(++sequence);
        playing = turn;
        armTimeout(12000);
        if (speech.setSpeechRate(playbackRate / 100f) != TextToSpeech.SUCCESS ||
                speech.speak(answer, TextToSpeech.QUEUE_FLUSH, null, turn.id) != TextToSpeech.SUCCESS) {
            reset("Falha na voz. " + answer);
        }
    }

    private final class SpeechEvents extends UtteranceProgressListener {
        private Playback find(String id) {
            Playback turn = playing;
            return turn != null && turn.id.equals(id) ? turn : null;
        }

        @Override public void onBeginSynthesis(String id, int sampleRate, int encoding, int channels) {
            Playback turn = find(id);
            if (turn != null && encoding == AudioFormat.ENCODING_PCM_16BIT)
                turn.audio.configure(sampleRate, channels);
        }

        @Override public void onAudioAvailable(String id, byte[] data) {
            Playback turn = find(id);
            if (turn != null) turn.audio.acceptPcm16(data);
        }

        @Override public void onStart(String id) {
            ui.post(() -> {
                Playback turn = find(id);
                if (turn == null) return;
                armTimeout(12000 + answer.length() * 155L);
                display.show(state, captions ? answer : "", turn.audio);
            });
        }

        @Override public void onDone(String id) {
            ui.post(() -> {
                if (find(id) == null) return;
                playing = null;
                ui.removeCallbacks(timeout);
                state = next(state, DONE, auto);
                display.show(state, captions ? answer : "", null);
                answer = "";
                if (state == LISTENING) ui.postDelayed(resume, 500);
            });
        }

        // The one-argument callback remains abstract on the platform.
        @SuppressWarnings("deprecation")
        @Override public void onError(String id) {
            ui.post(() -> {
                if (find(id) != null) reset("A voz do tablet falhou. " + answer);
            });
        }

        @Override public void onStop(String id, boolean interrupted) { onError(id); }
    }

    private void armTimeout(long millis) {
        ui.removeCallbacks(timeout);
        ui.postDelayed(timeout, millis);
    }

    void reset(String status) {
        state = next(state, RESET, false);
        auto = false;
        ui.removeCallbacks(timeout);
        ui.removeCallbacks(resume);
        releaseMicrophone();
        if (request != null) {
            request.cancel();
            pending.cancel(true);
            pending = null;
            request = null;
        }
        if (playing != null) {
            playing = null;
            speech.stop();
        }
        draft = answer = "";
        display.show(state, status, null);
    }

    void close() {
        closed = true;
        reset("");
        connect("");
        worker.shutdownNow();
        speech.shutdown();
    }
}
