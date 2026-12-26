package br.org.cep.robovoice;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.TextView;

/** One slider and one static preview, regardless of the number of settings. */
final class FaceControls extends LinearLayout {
    private final FaceSetting[] options = FaceSetting.values();
    private final int[] draft;
    private final FaceView preview;
    private final SeekBar slider;
    private final TextView amount;
    private FaceSetting current = FaceSetting.SPACING;

    static int[] read(SharedPreferences settings) {
        int[] result = FaceSetting.defaults();
        for (FaceSetting part : FaceSetting.values()) {
            result[part.ordinal()] = part.clamp(settings.getInt(part.key, part.initial));
        }
        return result;
    }

    void write(SharedPreferences.Editor editor) {
        for (FaceSetting part : options) editor.putInt(part.key, draft[part.ordinal()]);
    }

    void tint(int color) { preview.setAppearance(color, 100, false); }

    FaceControls(Context context, SharedPreferences settings, int color) {
        super(context);
        setOrientation(VERTICAL);
        float density = getResources().getDisplayMetrics().density;
        draft = read(settings);
        preview = new FaceView(context);
        preview.setBackgroundColor(Color.BLACK);
        preview.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        tint(color);
        addView(preview, new LayoutParams(-1, Math.round(150 * density)));

        Spinner selection = new Spinner(context);
        selection.setContentDescription("Detalhe do rosto");
        selection.setMinimumHeight(Math.round(48 * density));
        ArrayAdapter<FaceSetting> adapter = new ArrayAdapter<>(context, android.R.layout.simple_spinner_item, options);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        selection.setAdapter(adapter);
        addView(selection);
        LinearLayout row = new LinearLayout(context);
        amount = new TextView(context);
        amount.setGravity(android.view.Gravity.CENTER);
        slider = new SeekBar(context);
        slider.setMinimumHeight(Math.round(48 * density));
        Button less = new Button(context), more = new Button(context), reset = new Button(context);
        less.setText("−");
        more.setText("+");
        less.setContentDescription("Diminuir um passo");
        more.setContentDescription("Aumentar um passo");
        less.setOnClickListener(v -> slider.incrementProgressBy(-1));
        more.setOnClickListener(v -> slider.incrementProgressBy(1));
        reset.setText("Restaurar detalhe");
        reset.setAllCaps(false);
        reset.setOnClickListener(v -> slider.setProgress(current.initial - current.min));
        int target = Math.round(48 * density);
        row.addView(less, new LayoutParams(target, target));
        row.addView(slider, new LayoutParams(0, target, 1));
        row.addView(more, new LayoutParams(target, target));
        addView(amount);
        addView(row);
        addView(reset);
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar s, int progress, boolean user) { update(progress); }
            public void onStartTrackingTouch(SeekBar s) {}
            public void onStopTrackingTouch(SeekBar s) {}
        });
        selection.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            public void onItemSelected(AdapterView<?> parent, View view, int pos, long id) { select(options[pos]); }
            public void onNothingSelected(AdapterView<?> parent) {}
        });
        select(current);
    }

    private void select(FaceSetting next) {
        current = next;
        int progress = draft[next.ordinal()] - next.min;
        slider.setMax(next.max - next.min);
        slider.setProgress(progress);
        update(progress);
    }

    private void update(int progress) {
        int value = current.clamp(progress + current.min);
        draft[current.ordinal()] = value;
        String label = current.label + " · " + value + current.unit;
        amount.setText(label);
        slider.setContentDescription(label);
        preview.tune(draft, true, current);
    }
}
