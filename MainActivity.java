
package com.mds.call.app;

import android.Manifest;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.pm.PackageManager;
import android.os.Build;

public class MainActivity extends Activity {

    private WebView webView;
    private PermissionRequest pendingRequest;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.setWebViewClient(new WebViewClient());

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(
                    PermissionRequest request) {

                runOnUiThread(() -> {
                    if (!request.getOrigin().toString()
                            .startsWith(
                              "https://mds9677.github.io/")) {
                        request.deny();
                        return;
                    }

                    boolean audioRequested = false;

                    for (String resource :
                            request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE
                                .equals(resource)) {
                            audioRequested = true;
                        } else {
                            request.deny();
                            return;
                        }
                    }

                    if (!audioRequested) {
                        request.deny();
                        return;
                    }

                    if (Build.VERSION.SDK_INT >= 23 &&
                            checkSelfPermission(
                              Manifest.permission.RECORD_AUDIO)
                            != PackageManager.PERMISSION_GRANTED) {
                        pendingRequest = request;
                        requestPermissions(
                            new String[]{
                              Manifest.permission.RECORD_AUDIO
                            }, 100);
                    } else {
                        request.grant(new String[]{
                          PermissionRequest.RESOURCE_AUDIO_CAPTURE
                        });
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(
                    PermissionRequest request) {
                if (pendingRequest == request) {
                    pendingRequest = null;
                }
            }
        });

        webView.loadUrl(
            "https://mds9677.github.io/Mds-Call/"
        );
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults) {
        super.onRequestPermissionsResult(
            requestCode, permissions, grantResults);

        if (requestCode == 100 && pendingRequest != null) {
            PermissionRequest request = pendingRequest;
            pendingRequest = null;

            if (grantResults.length > 0 &&
                    grantResults[0] ==
                    PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{
                  PermissionRequest.RESOURCE_AUDIO_CAPTURE
                });
            } else {
                request.deny();
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
