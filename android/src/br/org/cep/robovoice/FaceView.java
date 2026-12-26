package br.org.cep.robovoice;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.RadialGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;

import static br.org.cep.robovoice.NativeVoice.*;
import static br.org.cep.robovoice.FaceSetting.*;

final class FaceView extends View {
    private static final int INK = 0xff01070e;
    private static final float[] TICKS = irisTicks();

    private static float[] irisTicks() {
        float[] points = new float[24 * 2];
        for (int i = 0; i < points.length; i += 2) {
            double angle = i * 2 * Math.PI / points.length;
            points[i] = (float) (14 * Math.cos(angle));
            points[i + 1] = (float) (14 * Math.sin(angle));
        }
        return points;
    }

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path curve = new Path();
    private final Path glass = new Path(), upper = new Path(), lower = new Path();
    private int[] controls = FaceSetting.defaults();
    private FaceSetting preview;
    private int highlight;

    void tune(int[] settings, boolean economical, FaceSetting preview) {
        controls = settings;
        pose.economical = economical;
        this.preview = preview;
        invalidate();
    }

    private int value(FaceSetting setting) { return controls[setting.ordinal()]; }
    private float factor(FaceSetting setting) { return value(setting) * .01f; }
    private final FaceMotion pose = new FaceMotion();
    private final Runnable frame = this::invalidate;
    private RadialGradient glow;
    private int tint, rate;
    private boolean animated, resumed;
    private float touchX, touchY;
    private SpeechEnvelope envelope;
    private long speechStart;

    FaceView(Context context) {
        super(context);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        glass.moveTo(2, 28);
        glass.cubicTo(20, -3, 105, 2, 126, 33);
        glass.cubicTo(108, 69, 24, 78, 2, 28);
        upper.moveTo(1, 30);
        upper.cubicTo(13, -5, 107, -5, 127, 35);
        upper.cubicTo(97, 6, 28, 5, 1, 30);
        lower.moveTo(9, 41);
        lower.cubicTo(36, 68, 91, 65, 119, 42);
        lower.cubicTo(94, 68, 36, 72, 9, 41);
        setFocusable(true);
        setSoundEffectsEnabled(false);
        setOnClickListener(view -> {
            if (!animated) return;
            pose.lookAt(touchX, touchY, SystemClock.uptimeMillis());
            invalidate();
        });
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            touchX = event.getX() * 2 / Math.max(1, getWidth()) - 1;
            touchY = event.getY() * 2 / Math.max(1, getHeight()) - 1;
        }
        // View arbitrates taps, cancelled gestures and the activity's long press.
        return super.onTouchEvent(event);
    }

    private static int mix(int from, int to, float amount) {
        float rest = 1 - amount;
        return Color.rgb((int) (Color.red(from) * rest + Color.red(to) * amount),
                (int) (Color.green(from) * rest + Color.green(to) * amount),
                (int) (Color.blue(from) * rest + Color.blue(to) * amount));
    }

    void setAppearance(int tint, int rate, boolean animated) {
        if (this.tint != tint || glow == null) {
            this.tint = tint;
            highlight = mix(tint, Color.WHITE, .62f);
            glow = new RadialGradient(0, 0, 40,
                    new int[]{tint, tint, tint & 0x00ffffff},
                    new float[]{0, .32f, 1}, Shader.TileMode.CLAMP);
        }
        this.rate = rate;
        this.animated = animated;
        setClickable(animated);
        description();
        invalidate();
    }

    private void description() {
        if (pose.state == IDLE) {
            setContentDescription(animated ?
                    "Rosto da Aura. Toque para direcionar o olhar ou mantenha pressionado para ouvir a última resposta."
                    : "Rosto da Aura. Mantenha pressionado para ouvir a última resposta.");
        } else setContentDescription(animated ? "Rosto da Aura. Toque para direcionar o olhar." : "Rosto da Aura.");
    }

    void setState(int state, SpeechEnvelope audio) {
        long now = SystemClock.uptimeMillis();
        if (audio != envelope) speechStart = now;
        if (pose.state != state) {
            pose.change(state, now);
            description();
        }
        envelope = audio;
        invalidate();
    }

    void resume(boolean visible) {
        resumed = visible;
        removeCallbacks(frame);
        if (visible) {
            pose.enter(SystemClock.uptimeMillis());
            invalidate();
        }
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && resumed) invalidate();
        else removeCallbacks(frame);
    }

    @Override protected void onDetachedFromWindow() {
        removeCallbacks(frame);
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        removeCallbacks(frame);
        long now = SystemClock.uptimeMillis();
        boolean talking = pose.state == SPEAKING && envelope != null;
        pose.sample(now, animated, talking);
        if (pose.delay > 0 && resumed && hasWindowFocus() && isShown()) postDelayed(frame, pose.delay);
        int elapsed = (int) (now - speechStart);
        int level = !talking ? 0 : animated ? envelope.at(elapsed) : 530;
        float opening = (level < 0 ? mouth(elapsed, rate) : level) / 1000f;
        float lid = pose.blinkPhase < 0 ? 0 : blink(pose.blinkPhase) / 1000f;
        float scale = Math.min(getWidth() * .00098f, getHeight() * .00152f);
        canvas.save();
        canvas.translate(getWidth() * .5f, getHeight() * .5f);
        canvas.scale(scale, scale);
        canvas.translate(pose.x * .38f, -pose.lift - 7);
        lid = Math.max(lid, Math.abs(pose.wink));
        eye(canvas, -1, lid);
        eye(canvas, 1, lid);
        smile(canvas, preview == JAW ? .8f : opening);
        canvas.restore();
    }

    private void stroke(float width, int color) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(width);
        paint.setColor(color);
    }

    // Local units match the browser's 128 x 68 eye. Mirror the lids, never the gaze.
    private void eye(Canvas canvas, int side, float lid) {
        canvas.save();
        canvas.translate(side * 244 * factor(SPACING), -63);
        canvas.scale(2.55f, 2.55f);
        canvas.save();
        canvas.scale(-side, 1);
        canvas.translate(0, -58 - value(BROW));
        canvas.rotate(value(ANGLE));
        canvas.scale(1, factor(WEIGHT));
        canvas.translate(-64, 24);

        float raised = side < 0 ? pose.curiosity : pose.thought;
        float brow = -33 - 5 * pose.focus - 6 * raised - 4 * Math.max(0, side * pose.wink);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(tint);
        curve.rewind();
        curve.moveTo(10, brow + 14);
        curve.quadTo(37, brow - 2, 72, brow + 3);
        curve.lineTo(115, brow + 9);
        curve.quadTo(121, brow + 13, 113, brow + 14);
        curve.lineTo(71, brow + 8);
        curve.quadTo(41, brow + 4, 10, brow + 14);
        canvas.drawPath(curve, paint);
        canvas.restore();

        float height = (1 + .06f * pose.focus - .06f * pose.thought) * (1 - .93f * lid);
        canvas.rotate(-side * value(TILT));
        canvas.scale(factor(EYES), height * factor(HEIGHT));
        canvas.save();
        canvas.scale(-side, 1);
        canvas.translate(-64, -34);
        paint.setAlpha(Math.round(255 * factor(TINT)));
        canvas.drawPath(glass, paint);
        paint.setAlpha(255);
        canvas.drawPath(upper, paint);
        paint.setAlpha(189);
        canvas.drawPath(lower, paint);
        canvas.restore();

        float travel = factor(TRAVEL);
        canvas.translate((preview == TRAVEL ? 11 : pose.x * .53f) * travel, 2 + pose.y * .18f * travel);
        float pulse = factor(IRIS) * (1 + (preview == PULSE ? .06f : pose.focus * pose.lift * .008f) * factor(PULSE));
        canvas.scale(pulse, pulse);
        paint.setShader(glow);
        paint.setAlpha(Math.round(115 * factor(GLOW)));
        canvas.drawCircle(0, 0, 40, paint);
        paint.setShader(null);
        stroke(.8f, tint);
        paint.setAlpha(154);
        for (int start = 0; start < 360; start += 180) {
            canvas.drawArc(-24, -24, 24, 24, start, 68, false, paint);
            canvas.drawArc(-24, -24, 24, 24, start + 80, 50, false, paint);
            canvas.drawArc(-24, -24, 24, 24, start + 145, 25, false, paint);
        }
        stroke(4.6f * factor(RING), tint);
        canvas.drawCircle(0, 0, 19.25f, paint);
        stroke(1.6f * factor(RING), highlight);
        canvas.drawCircle(0, 0, 19.25f, paint);
        stroke(2.2f, tint);
        canvas.drawPoints(TICKS, paint);
        paint.setStyle(Paint.Style.FILL);
        canvas.scale(factor(PUPIL), factor(PUPIL));
        paint.setColor(INK);
        canvas.drawCircle(0, 0, 11.5f, paint);
        stroke(1.6f, 0xffd8ffff);
        paint.setAlpha(Math.round(255 * factor(REFLECTION)));
        canvas.drawArc(-8, -8, 8, 8, 220, 50, false, paint);
        canvas.restore();
    }

    private void smile(Canvas canvas, float opening) {
        float width = (145 + 6 * pose.smile - 48 * pose.thought - 30 * pose.focus - 28 * opening) * factor(WIDTH);
        opening *= factor(JAW);
        float edge = 139 - value(MOUTH) * 2.55f - pose.smile * 4 + pose.thought * 10;
        float depth = value(SMILE) * 2.64f - 16 * pose.thought - 11 * pose.focus + 6 * pose.smile;
        curve.rewind();
        curve.moveTo(-width, edge);
        curve.quadTo(0, edge + 2 * depth - 72 * opening, width, edge);
        if (opening > .02f) {
            curve.quadTo(0, edge + 2 * depth + 96 * opening, -width, edge);
            curve.close();
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(tint);
            paint.setAlpha(41);
            canvas.drawPath(curve, paint);
        }
        stroke(12 * factor(LIPS), tint);
        canvas.drawPath(curve, paint);
    }
}
