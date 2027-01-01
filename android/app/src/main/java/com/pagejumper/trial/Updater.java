package com.pagejumper.trial;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONObject;

/**
 * Fetches newer trial versions, so nobody has to download files by hand. It only ever
 * downloads. Android itself refuses anything not signed with the same key as this app.
 * A store version must not have this: stores do their own updating.
 */
class Updater {

    private static final String TAG = "Updater";
    private static final long AN_HOUR = 60 * 60 * 1000;
    private static final int TOO_BIG = 60 * 1024 * 1024;
    /** If no quiet moment comes along in this time, ask. */
    private static final long TWO_DAYS = 48 * AN_HOUR;

    private final Context context;
    private final Runnable changed;
    private volatile File ready;
    /** A newer version that was not fetched yet, because this network may cost money. */
    private volatile JSONObject found;
    private volatile boolean busy;
    private volatile boolean quietFailed;
    private volatile boolean failed;
    private volatile long last = -AN_HOUR;

    Updater(Context context, Runnable changed) {
        this.context = context.getApplicationContext();
        this.changed = changed;
    }

    /** Is there something a person has to be asked about? */
    boolean needsTap() {
        File apk = ready;
        if (apk == null) return found != null;
        return !canBeQuiet() || System.currentTimeMillis() - apk.lastModified() > TWO_DAYS;
    }

    boolean canBeQuiet() {
        if (ready == null || quietFailed || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false;
        try {
            // Android lets an app renew itself without asking once it has done so with a yes before.
            String by = context.getPackageManager().getInstallSourceInfo(context.getPackageName()).getInstallingPackageName();
            return context.getPackageName().equals(by);
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    boolean hasFailed() {
        return failed;
    }

    synchronized void check() {
        if (BuildConfig.UPDATE_URL.isEmpty() || busy || SystemClock.elapsedRealtime() - last < AN_HOUR) return;
        last = SystemClock.elapsedRealtime();
        busy = true;
        new Thread(() -> {
            try {
                look();
            } catch (Exception e) {
                // No network, most likely. Coming back to the app after a minute tries again.
                last = SystemClock.elapsedRealtime() - AN_HOUR + 60_000;
                Log.i(TAG, "no update: " + e);
            } finally {
                busy = false;
            }
        }, TAG).start();
    }

    private void look() throws Exception {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        fetch(BuildConfig.UPDATE_URL, text, 10_000);
        JSONObject about = new JSONObject(text.toString("UTF-8"));
        int code = about.getInt("code");
        File folder = new File(context.getCacheDir(), "update");
        File apk = new File(folder, code + ".apk");
        boolean newer = code > BuildConfig.VERSION_CODE;
        folder.mkdirs();
        File[] old = folder.listFiles();
        if (old != null) for (File f : old) if (!newer || !f.equals(apk)) f.delete();
        if (!newer) return;
        if (!apk.exists() && context.getSystemService(ConnectivityManager.class).isActiveNetworkMetered()) {
            Log.i(TAG, "version " + code + " waits for a tap or for wifi");
            found = about;
            changed.run();
            return;
        }
        get(about, folder, apk);
        changed.run();
    }

    private void get(JSONObject about, File folder, File apk) throws Exception {
        String sum = about.getString("sha256");
        if (!apk.exists() || !sum.equalsIgnoreCase(sha256(apk))) {
            File part = new File(folder, "part");
            try (OutputStream out = new FileOutputStream(part)) {
                fetch(new URL(new URL(BuildConfig.UPDATE_URL), about.getString("apk")).toString(), out, TOO_BIG);
            }
            if (!sum.equalsIgnoreCase(sha256(part)) || !part.renameTo(apk)) {
                part.delete();
                throw new IOException("the download was damaged");
            }
        }
        Log.i(TAG, "version " + about.getInt("code") + " is ready");
        ready = apk;
        found = null;
    }

    private static void fetch(String from, OutputStream to, int most) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(from).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "PageJumper"); // not the phone's make and model
        try {
            if (c.getResponseCode() != 200) throw new IOException("answer " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                byte[] some = new byte[65536];
                int all = 0;
                for (int n; (n = in.read(some)) > 0; ) {
                    if ((all += n) > most) throw new IOException("too big");
                    to.write(some, 0, n);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest sum = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new DigestInputStream(new FileInputStream(f), sum)) {
            byte[] some = new byte[65536];
            while (in.read(some) > 0);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : sum.digest()) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    /** Hands the new version to Android. If that works, Android closes this app to replace it. */
    synchronized void install(boolean quiet) {
        JSONObject more = found;
        if ((ready == null && (quiet || more == null)) || busy) return;
        busy = true;
        failed = false;
        new Thread(() -> {
            PackageInstaller installer = context.getPackageManager().getPackageInstaller();
            int id = -1;
            try {
                if (ready == null) {
                    File folder = new File(context.getCacheDir(), "update");
                    get(more, folder, new File(folder, more.getInt("code") + ".apk"));
                }
                File apk = ready;
                PackageInstaller.SessionParams about = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                about.setAppPackageName(context.getPackageName());
                about.setSize(apk.length());
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) about.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                id = installer.createSession(about);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app", 0, apk.length())) {
                        byte[] some = new byte[65536];
                        for (int n; (n = in.read(some)) > 0; ) out.write(some, 0, n);
                        session.fsync(out);
                    }
                    InstallAnswer.waiting = (ok) -> answered(ok, quiet);
                    Intent answer = new Intent(context, InstallAnswer.class).putExtra("quiet", quiet);
                    int kind = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
                    session.commit(PendingIntent.getBroadcast(context, id, answer, kind).getIntentSender());
                }
            } catch (Exception e) {
                Log.w(TAG, "could not install", e);
                if (id != -1) try {
                    installer.abandonSession(id);
                } catch (RuntimeException gone) {
                    // Already closed.
                }
                answered(false, quiet);
            }
        }, TAG).start();
    }

    private void answered(boolean ok, boolean quiet) {
        busy = false;
        if (quiet) quietFailed = true;
        else failed = !ok;
        changed.run();
    }
}
