package br.org.cep.robovoice;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputFilter;
import android.text.InputType;
import android.text.method.ScrollingMovementMethod;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import static br.org.cep.robovoice.NativeVoice.*;

public final class MainActivity extends Activity {
    private static final int AUDIO = 17;
    private static final String REPLAY_TIP = "Quando a Aura estiver parada, mantenha o rosto pressionado "
            + "para repetir a última resposta ou ouvir uma saudação.";
    private static final int[] COLORS = {0xff72f4ee, 0xff8ecaff, 0xffccb1ff, 0xffffcf78};
    private static final String[] COLOR_NAMES = {"Turquesa", "Azul", "Lilás", "Âmbar"};
    private SharedPreferences settings;
    private FaceView face;
    private Button action, alternate, previewButton;
    private TextView status, previewHint;
    private AlertDialog dialog;
    private VoiceSession session;
    private boolean foreground, askingPermission, startWhenReady, continuous;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        settings = getSharedPreferences("RoboVoice", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout stage = new LinearLayout(this);
        stage.setOrientation(LinearLayout.VERTICAL);
        stage.setBackgroundColor(Color.BLACK);
        face = new FaceView(this);
        stage.addView(face, new LinearLayout.LayoutParams(-1, 0, 1));
        status = label("");
        status.setGravity(Gravity.CENTER);
        status.setMaxHeight(dp(94));
        status.setPadding(dp(16), 0, dp(16), dp(6));
        status.setMovementMethod(ScrollingMovementMethod.getInstance());
        status.setSaveEnabled(false);
        stage.addView(status);
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER);
        alternate = button("Digitar", v -> {
            if (session.active()) session.reset("");
            else typeMessage();
        });
        action = button("Ouvir", v -> voiceAction());
        Button options = button("Ajustes", v -> settingsDialog());
        bar.addView(alternate, new LinearLayout.LayoutParams(0, -2, 1));
        LinearLayout.LayoutParams primary = new LinearLayout.LayoutParams(0, -2, 1.7f);
        primary.setMargins(dp(4), 0, dp(4), 0);
        bar.addView(action, primary);
        bar.addView(options, new LinearLayout.LayoutParams(0, -2, 1));
        stage.addView(bar);
        stage.setPadding(dp(8), dp(10), dp(8), dp(12));
        setContentView(stage);
        session = new VoiceSession(this, this::show);
        face.setOnLongClickListener(v -> {
            if (foreground && !askingPermission && !startWhenReady && hasWindowFocus()) session.replay();
            return true;
        });
        configure();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView label(String title) {
        TextView text = new TextView(this);
        text.setText(title);
        text.setTextColor(0xffe1eff9);
        text.setTextSize(16);
        text.setPadding(0, dp(10), 0, dp(6));
        return text;
    }

    private GradientDrawable pill(int fill) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(fill);
        background.setCornerRadius(dp(32));
        return background;
    }

    private void style(Button button, int fill, int text) {
        StateListDrawable backdrop = new StateListDrawable();
        GradientDrawable focused = pill(fill);
        focused.setStroke(dp(3), text);
        backdrop.addState(new int[]{android.R.attr.state_pressed}, pill(0xff64748b));
        backdrop.addState(new int[]{android.R.attr.state_focused}, focused);
        backdrop.addState(new int[]{}, pill(fill));
        button.setBackground(backdrop);
        button.setTextColor(text);
        button.setPadding(dp(3), dp(8), dp(3), dp(8));
        button.setMinimumHeight(dp(58));
    }

    private Button button(String name, View.OnClickListener handler) {
        Button button = new Button(this);
        button.setText(name);
        button.setAllCaps(false);
        button.setTextSize(16);
        button.setOnClickListener(handler);
        style(button, 0xff101c2c, 0xffe1eff9);
        return button;
    }

    private int color() {
        return COLORS[settings.getInt("color", 0)];
    }

    private void configure() {
        continuous = settings.getBoolean("continuous", false);
        int speed = settings.getInt("speed", 100);
        boolean motion = settings.getBoolean("motion", true)
                && Settings.Global.getFloat(getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1) != 0;
        face.setAppearance(color(), speed, motion);
        face.tune(FaceControls.read(settings), settings.getBoolean("economy", true), null);
        session.configure(speed, settings.getBoolean("captions", false));
        session.reset("");
    }

    private String previewLabel() {
        return session.hasReply() ? "Repetir última resposta" : "Testar voz";
    }

    private void show(int state, String message, SpeechEnvelope audio) {
        face.setState(state, audio);
        if (previewButton != null) {
            String name = state == SPEAKING ? "Interromper" : previewLabel();
            if (!name.contentEquals(previewButton.getText())) previewButton.setText(name);
            // Report failures inside the dialog without reannouncing the spoken caption.
            String tip = state == IDLE && !message.isEmpty() && !message.contentEquals(status.getText())
                    ? message : REPLAY_TIP;
            if (!tip.contentEquals(previewHint.getText())) previewHint.setText(tip);
        }
        String caption;
        switch (state) {
            case LISTENING: case WAITING: caption = "Enviar"; break;
            case SPEAKING: caption = "Interromper"; break;
            case FINISHING: case THINKING: caption = "Cancelar"; break;
            default: caption = continuous ? "Conversar" : "Ouvir";
        }
        if (!caption.contentEquals(action.getText()) || state == IDLE) {
            action.setText(caption);
            style(action, state == LISTENING || state == WAITING ? 0xffffce7a : color(), 0xff07111b);
        }
        alternate.setVisibility(state == IDLE || state == LISTENING || state == WAITING ?
                View.VISIBLE : View.INVISIBLE);
        alternate.setText(state == IDLE ? "Digitar" : "Parar");
        if (state == IDLE && session.online() && message.isEmpty()) message = "IA ativa · Groq";
        // Do not echo partial results or speech back through a screen reader.
        status.setAccessibilityLiveRegion(state == LISTENING || state == SPEAKING ?
                View.ACCESSIBILITY_LIVE_REGION_NONE : View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setVisibility(message.isEmpty() ? View.GONE : View.VISIBLE);
        if (!message.contentEquals(status.getText())) {
            status.setText(message);
            status.scrollTo(0, 0);
        }
    }

    private void voiceAction() {
        if (session.active() || checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            session.tap(continuous);
            return;
        }
        AlertDialog.Builder help = new AlertDialog.Builder(this).setTitle("Escutar pelo microfone")
                .setMessage("O reconhecimento e a voz do Android podem usar a internet. "
                        + "Evite dados pessoais. No modo manual, toque em Ouvir e depois em Enviar. "
                        + "Use Parar para descartar a fala.")
                .setPositiveButton("Continuar", (d, which) -> {
                    askingPermission = true;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO);
                })
                .setNegativeButton("Cancelar", null);
        open(help);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] result) {
        super.onRequestPermissionsResult(code, names, result);
        if (code != AUDIO || !askingPermission) return;
        askingPermission = false;
        if (result.length == 0 || result[0] != PackageManager.PERMISSION_GRANTED) {
            session.reset("Microfone bloqueado. Libere a permissão no Android ou use Digitar.");
        } else if (foreground) session.tap(continuous);
        else startWhenReady = true;
    }

    private LinearLayout form() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22), dp(10), dp(22), dp(8));
        return box;
    }

    private EditText input(LinearLayout box, String name, int limit, boolean secret) {
        TextView title = label(name);
        EditText field = new EditText(this);
        field.setId(View.generateViewId());
        title.setLabelFor(field.getId());
        field.setInputType(InputType.TYPE_CLASS_TEXT | (secret ?
                InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_TEXT_FLAG_MULTI_LINE));
        field.setMaxLines(secret ? 1 : 5);
        field.setSaveEnabled(false);
        if (Build.VERSION.SDK_INT >= 26) {
            field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            field.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        }
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        box.addView(title);
        box.addView(field);
        return field;
    }

    private AlertDialog open(AlertDialog.Builder builder) {
        dialog = builder.create();
        Window window = dialog.getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        return dialog;
    }

    private void typeMessage() {
        LinearLayout box = form();
        EditText field = input(box, session.online() ? "Pergunta para a Groq" : "Pergunta no modo local", 2000, false);
        AlertDialog prompt = open(new AlertDialog.Builder(this).setTitle("Digitar")
                .setView(box).setPositiveButton("Enviar", null).setNegativeButton("Cancelar", null));
        prompt.setOnDismissListener(d -> field.setText(""));
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String question = field.getText().toString().trim();
            if (question.isEmpty()) { field.setError("Digite uma pergunta."); return; }
            prompt.dismiss();
            session.type(question);
        });
        field.requestFocus();
    }

    private CheckBox check(LinearLayout box, String text, boolean selected) {
        CheckBox item = new CheckBox(this);
        item.setText(text);
        item.setChecked(selected);
        item.setMinimumHeight(dp(48));
        box.addView(item);
        return item;
    }

    private void settingsDialog() {
        session.reset("");
        LinearLayout box = form();
        CheckBox auto = check(box, "Conversa contínua", continuous);
        box.addView(label("Em local barulhento, deixe desativado e use Ouvir e Enviar. "
                + "No contínuo, a escuta volta após cada resposta. Parar encerra a conversa."));
        CheckBox captions = check(box, "Exibir legendas", settings.getBoolean("captions", false));
        CheckBox motion = check(box, "Animar o rosto", settings.getBoolean("motion", true));
        CheckBox economy = check(box, "Economizar energia em repouso", settings.getBoolean("economy", true));
        TextView speed = label("");
        box.addView(speed);
        SeekBar slider = new SeekBar(this);
        slider.setMax(60);
        slider.setProgress(settings.getInt("speed", 100) - 70);
        slider.setMinimumHeight(dp(48));
        slider.setContentDescription("Velocidade da fala");
        speed.setText("Velocidade da fala · " + (slider.getProgress() + 70) + "%");
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar view, int value, boolean user) {
                speed.setText("Velocidade da fala · " + (value + 70) + "%");
            }
            @Override public void onStartTrackingTouch(SeekBar view) {}
            @Override public void onStopTrackingTouch(SeekBar view) {}
        });
        box.addView(slider);
        Button preview = button(previewLabel(), v -> {
            if (!foreground || askingPermission || startWhenReady) return;
            if (session.active()) session.reset("");
            else session.replay(slider.getProgress() + 70);
        });
        box.addView(preview);
        previewHint = label(REPLAY_TIP);
        previewHint.setMaxLines(3);
        previewHint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        box.addView(previewHint);
        previewButton = preview;
        box.addView(label("Cor dos olhos e do sorriso"));
        RadioGroup choices = new RadioGroup(this);
        for (int i = 0; i < COLORS.length; i++) {
            RadioButton item = new RadioButton(this);
            item.setId(View.generateViewId());
            item.setText(COLOR_NAMES[i]);
            item.setTextColor(COLORS[i]);
            item.setMinimumHeight(dp(48));
            choices.addView(item);
            if (i == settings.getInt("color", 0)) choices.check(item.getId());
        }
        box.addView(choices);
        LinearLayout details = new LinearLayout(this);
        details.setOrientation(LinearLayout.VERTICAL);
        details.setVisibility(View.GONE);
        Button customize = button("Ajuste avançado do rosto", v -> {
            if (details.getChildCount() == 0) {
                int selected = choices.indexOfChild(choices.findViewById(choices.getCheckedRadioButtonId()));
                FaceControls controls = new FaceControls(this, settings, COLORS[Math.max(0, selected)]);
                details.addView(controls);
                choices.setOnCheckedChangeListener((group, id) -> {
                    int index = group.indexOfChild(group.findViewById(id));
                    if (index >= 0) controls.tint(COLORS[index]);
                });
            }
            boolean show = details.getVisibility() != View.VISIBLE;
            details.setVisibility(show ? View.VISIBLE : View.GONE);
            ((Button)v).setText(show ? "Recolher ajustes do rosto" : "Ajuste avançado do rosto");
            if (show) details.post(() -> details.requestRectangleOnScreen(
                    new android.graphics.Rect(0, 0, details.getWidth(), details.getHeight())));
        });
        box.addView(customize);
        box.addView(details);
        box.addView(label("Sem IA, a Aura responde sobre o projeto e como usar o robô. "
                + "O reconhecimento e a fala do Android podem precisar de rede. "
                + "Com IA, o app envia diretamente à Groq sua chave, a pergunta em texto e até "
                + "três pares de perguntas e respostas anteriores. Pode haver cobrança na sua conta. "
                + "Evite dados pessoais. Ao sair, o app descarta a chave e a conversa deste aparelho."));
        CheckBox cloud = check(box, "Usar IA da Groq nesta sessão", session.online());
        EditText key = input(box, session.online() ? "Nova chave (vazio mantém a atual)" : "Chave da Groq",
                StudioChat.MAX_KEY_LENGTH + 1, true);
        CheckBox clear = check(box, "Apagar conversa ao salvar", false);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        AlertDialog panel = open(new AlertDialog.Builder(this).setTitle("Ajustes do robô · Experimental")
                .setView(scroll).setNegativeButton("Cancelar", null).setPositiveButton("Salvar", null));
        panel.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String token = key.getText().toString().trim();
            if (cloud.isChecked() && token.isEmpty() && !session.online()) {
                key.setError("Informe sua chave para ativar a IA.");
                key.requestFocus();
                return;
            }
            if (cloud.isChecked() && !token.isEmpty() && !StudioChat.validKey(token)) {
                key.setError("Confira a chave da Groq. Cole só a chave, sem espaços.");
                key.requestFocus();
                return;
            }
            if (!cloud.isChecked() && session.online()) session.connect("");
            else if (cloud.isChecked() && !token.isEmpty()) session.connect(token);
            else if (clear.isChecked()) session.clearHistory();
            SharedPreferences.Editor editor = settings.edit();
            if (details.getChildCount() > 0) ((FaceControls)details.getChildAt(0)).write(editor);
            editor.putBoolean("continuous", auto.isChecked())
                    .putBoolean("economy", economy.isChecked())
                    .putBoolean("captions", captions.isChecked()).putBoolean("motion", motion.isChecked())
                    .putInt("speed", slider.getProgress() + 70)
                    .putInt("color", choices.indexOfChild(choices.findViewById(choices.getCheckedRadioButtonId())))
                    .apply();
            panel.dismiss();
            configure();
        });
        panel.setOnDismissListener(d -> {
            key.setText("");
            if (previewButton != preview) return;
            previewButton = null;
            previewHint = null;
            if (session.active()) session.reset("");
        });
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        face.resume(true);
        if (startWhenReady) {
            startWhenReady = false;
            session.tap(continuous);
        }
    }

    @Override protected void onPause() {
        foreground = false;
        startWhenReady = false;
        face.cancelLongPress();
        if (session.active()) session.reset("");
        face.resume(false);
        super.onPause();
    }

    @Override protected void onStop() {
        // A later permission callback must never open a new session after leaving the app.
        askingPermission = startWhenReady = false;
        if (dialog != null) dialog.dismiss();
        dialog = null;
        session.connect("");
        session.reset("");
        super.onStop();
    }

    @Override protected void onDestroy() {
        session.close();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController chrome = getWindow().getInsetsController();
            if (chrome != null) {
                chrome.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                chrome.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }
}
