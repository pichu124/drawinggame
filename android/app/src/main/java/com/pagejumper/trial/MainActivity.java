package com.pagejumper.trial;

import android.os.Bundle;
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
                    if (!"true".equals(went)) moveTaskToBack(true);
                });
            }
        });
    }
}
