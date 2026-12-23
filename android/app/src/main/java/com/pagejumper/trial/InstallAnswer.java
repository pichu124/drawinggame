package com.pagejumper.trial;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.util.Log;

/** What Android says about a new version it was given. After a success this app is already gone. */
public class InstallAnswer extends BroadcastReceiver {

    interface Waiting {
        void answered(boolean ok);
    }

    static volatile Waiting waiting;

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        Log.i("Updater", "answer " + status + " " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        boolean fine = status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED;
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            fine = true;
            if (intent.getBooleanExtra("quiet", false)) {
                // Nobody is looking, so do not pop up a question. The page will ask next time.
                try {
                    context.getPackageManager().getPackageInstaller().abandonSession(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1));
                } catch (RuntimeException e) {
                    // Already closed.
                }
            } else {
                Intent ask = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask != null) context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                else fine = false;
            }
        }
        Waiting w = waiting;
        if (w != null) w.answered(fine);
    }
}
