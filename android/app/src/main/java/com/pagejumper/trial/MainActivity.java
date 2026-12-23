package com.pagejumper.trial;

import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(Phone.class);
        super.onCreate(savedInstanceState);
        // Yellow all the way up, instead of a black strip beside the camera hole. The page itself stays clear of it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams window = getWindow().getAttributes();
            window.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(window);
        }
        // The app may use the internet to fetch new versions. The page, which holds the drawings, may not.
        if (getBridge() != null) getBridge().getWebView().getSettings().setBlockNetworkLoads(true);
        if (getBridge() != null) getBridge().addWebViewListener(new WebViewListener() {
            // A phone short of memory may stop the page, most likely while the camera is open.
            // Start it afresh: without this the whole app would close.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    finish();
                    return;
                }
                // The page knows where "back" is. If it has nowhere to go, step aside but
                // keep running: the pages a child has added live only in memory.
                getBridge().getWebView().evaluateJavascript("!!(window.goBack && window.goBack())", (went) -> {
                    boolean left = !"true".equals(went) && moveTaskToBack(true);
                    Log.i("Back", "page went back: " + went + ", left the app: " + left);
                });
            }
        });
    }
}
