package com.pagejumper.trial;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** What a web page inside an app cannot do by itself. The other half is src/ui/phone.ts. */
@CapacitorPlugin(name = "Phone")
public class Phone extends Plugin {

    private TextToSpeech tts;
    private Updater updater;
    private boolean seen = true;
    private boolean asked;
    private boolean ready;
    private boolean started;
    private final List<PluginCall> waiting = new ArrayList<>();
    private final Handler later = new Handler(Looper.getMainLooper());
    /** The speech engine can say it is ready before it has found its voices, so ask again after these seconds. */
    private static final int[] AGAIN = { 1, 2, 4, 8, 15, 30 };

    @Override
    public void load() {
        wipePhotos();
        film().delete();
        updater = new Updater(getContext(), () -> later.post(() -> getBridge().triggerWindowJSEvent("phoneupdate")));
        updater.check();
        tts = new TextToSpeech(getContext(), (status) -> later.post(() -> {
            started = status == TextToSpeech.SUCCESS;
            choose(0);
        }));
    }

    private void choose(int tried) {
        if (ready) return;
        boolean found = false;
        try {
            Voice voice = started ? offlineEnglish() : null;
            if (voice != null && tts.setVoice(voice) == TextToSpeech.SUCCESS) {
                tts.setSpeechRate(0.9f);
                tts.setPitch(1.1f);
                found = true;
            }
        } catch (RuntimeException e) {
            // Some speech engines fail on being asked for their voices. Then the words are only shown.
        }
        boolean late;
        synchronized (waiting) {
            late = asked;
            asked = true;
            ready = found;
            for (PluginCall call : waiting) answer(call);
            waiting.clear();
        }
        if (found && late) getBridge().triggerWindowJSEvent("phonevoice");
        if (!found && started && tried < AGAIN.length) later.postDelayed(() -> choose(tried + 1), AGAIN[tried] * 1000L);
    }

    /** Only voices that live on the phone: others would send the words away. */
    private Voice offlineEnglish() {
        Voice best = null;
        Set<Voice> voices = tts.getVoices();
        int english = 0, online = 0, missing = 0;
        if (voices == null) {
            Log.i("Phone", "no list of voices yet");
            return null;
        }
        for (Voice v : voices) {
            if (!"en".equals(v.getLocale().getLanguage())) continue;
            english++;
            if (v.isNetworkConnectionRequired()) online++;
            else if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) missing++;
            else if (best == null || score(v) > score(best)) best = v;
        }
        Log.i("Phone", voices.size() + " voices, " + english + " English: " + online + " online, " + missing + " not installed");
        return best;
    }

    private static int score(Voice v) {
        return v.getQuality() + (Locale.US.getCountry().equals(v.getLocale().getCountry()) ? 1000 : 0);
    }

    private void answer(PluginCall call) {
        call.resolve(new JSObject().put("ready", ready));
    }

    @PluginMethod
    public void voice(PluginCall call) {
        synchronized (waiting) {
            if (asked) answer(call);
            else waiting.add(call);
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        if (ready) tts.speak(call.getString("text", ""), TextToSpeech.QUEUE_FLUSH, null, "line");
        call.resolve();
    }

    @PluginMethod
    public void hush(PluginCall call) {
        if (ready) tts.stop();
        call.resolve();
    }

    private File film() {
        return new File(getContext().getCacheDir(), "film");
    }

    @PluginMethod
    public void film(PluginCall call) {
        boolean first = Boolean.TRUE.equals(call.getBoolean("first", false));
        try (OutputStream out = new FileOutputStream(film(), !first)) {
            out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            film().delete();
            call.reject("The film could not be written");
        }
    }

    /** Puts the film with the phone's own videos, in Movies/Page Jumper. */
    @PluginMethod
    public void keepFilm(PluginCall call) {
        // Older phones would need permission to touch every file on them.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            film().delete();
            call.reject("This phone is too old to save films");
            return;
        }
        ContentResolver store = getContext().getContentResolver();
        ContentValues about = new ContentValues();
        about.put(MediaStore.Video.Media.DISPLAY_NAME, call.getString("name", "page-jumper.mp4"));
        about.put(MediaStore.Video.Media.MIME_TYPE, call.getString("type", "video/mp4"));
        about.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Page Jumper");
        about.put(MediaStore.Video.Media.IS_PENDING, 1);
        Uri to = null;
        try {
            to = store.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, about);
            if (to == null) throw new IOException("nowhere to put it");
            try (InputStream in = new FileInputStream(film()); OutputStream out = store.openOutputStream(to)) {
                if (out == null) throw new IOException("nowhere to put it");
                byte[] some = new byte[65536];
                for (int n; (n = in.read(some)) > 0; ) out.write(some, 0, n);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Video.Media.IS_PENDING, 0);
            store.update(to, done, null, null);
            call.resolve();
        } catch (IOException | RuntimeException e) {
            if (to != null) store.delete(to, null, null);
            call.reject("The film could not be saved");
        } finally {
            film().delete();
        }
    }

    @PluginMethod
    public void forgetPhoto(PluginCall call) {
        wipePhotos();
        call.resolve();
    }

    /** The camera app writes its picture here for us. It is private to this app, but it should not stay. */
    private void wipePhotos() {
        File folder = getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File[] photos = folder == null ? null : folder.listFiles();
        if (photos != null) for (File photo : photos) photo.delete();
    }

    /** The page stays where it is: nothing in it may open another address, here or in a browser. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        boolean own = "data".equals(url.getScheme()) || "blob".equals(url.getScheme()) || "localhost".equals(url.getHost());
        return own ? null : Boolean.TRUE;
    }

    @PluginMethod
    public void update(PluginCall call) {
        call.resolve(new JSObject().put("version", BuildConfig.VERSION_NAME).put("ready", updater.needsTap()).put("failed", updater.hasFailed()));
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        updater.install(false);
        call.resolve();
    }

    /** Out of sight and with nothing to lose is the time to renew the app: Android closes it to do so. */
    private final Runnable renew = () -> {
        if (!updater.canBeQuiet()) return;
        getBridge().getWebView().evaluateJavascript("!!(window.nothingToLose && window.nothingToLose())", (yes) -> {
            if ("true".equals(yes) && !seen) updater.install(true);
        });
    };

    @Override
    protected void handleOnStart() {
        seen = true;
        later.removeCallbacks(renew);
        updater.check();
    }

    @Override
    protected void handleOnStop() {
        seen = false;
        // Not at once: people often come straight back.
        later.postDelayed(renew, 5000);
    }

    @Override
    protected void handleOnPause() {
        if (ready) tts.stop();
    }

    @Override
    protected void handleOnResume() {
        // Someone may have just installed a voice in the phone's settings.
        if (asked && !ready) choose(AGAIN.length);
    }

    @Override
    protected void handleOnDestroy() {
        later.removeCallbacksAndMessages(null);
        if (tts != null) tts.shutdown();
    }
}
