package com.pagejumper.trial;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(Phone.class);
        super.onCreate(savedInstanceState);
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
