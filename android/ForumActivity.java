package org.emberbytelabs.emberbyte;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.*;

public final class ForumActivity extends Activity {
    private static final String ORIGIN = "https://app.emberbyte.invalid/Emberbyte/";
    private static final int SELECT = 1, SAVE = 2, ACCESS = 3, PHOTO = 4;
    private static final String[] PERMISSIONS = {
        Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT,
        Manifest.permission.BLUETOOTH_ADVERTISE
    };
    private WebView page;
    private Radio radio;
    private String waiting;
    private boolean waitingScan, requesting, foreground;
    private ValueCallback<Uri[]> fileInput;
    private byte[] output;
    private Uri photo;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        page = new WebView(this);
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        frame.addView(page);
        setContentView(frame);
        getWindow().setDecorFitsSystemWindows(false);
        WindowInsetsController controller = getWindow().getInsetsController();
        int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (controller != null) controller.setSystemBarsAppearance(lightBars,lightBars);
        frame.setOnApplyWindowInsetsListener((view,insets)->{
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() |
                WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return WindowInsets.CONSUMED;
        });
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return true;
                if (url.toString().startsWith(ORIGIN+"#")) return false;
                if (request.hasGesture() && "https".equals(url.getScheme()) && "github.com".equals(url.getHost())
                    && ("/EmberbyteLabs/Emberbyte".equals(url.getPath()) ||
                        (url.getPath()!=null && url.getPath().startsWith("/EmberbyteLabs/Emberbyte/")))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW,url)); }
                    catch (ActivityNotFoundException missing) { unavailable(); }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                // All application resources are inline. WebSocket origins are constrained by CSP.
                String scheme = request.getUrl().getScheme();
                if ("http".equals(scheme) || "https".equals(scheme) || "file".equals(scheme)) {
                    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }
            @Override public boolean onRenderProcessGone(WebView web, RenderProcessGoneDetail details) {
                stopRadio();
                ((ViewGroup)web.getParent()).removeView(web);
                web.destroy();
                page = null;
                recreate();
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView web,String url,String message,JsResult result) {
                if (!foreground || isFinishing()) { result.cancel(); return true; }
                new android.app.AlertDialog.Builder(ForumActivity.this)
                    .setTitle("Emberbyte").setMessage(message)
                    .setPositiveButton(android.R.string.ok,(dialog,which)->result.confirm())
                    .setNegativeButton(android.R.string.cancel,(dialog,which)->result.cancel())
                    .setOnCancelListener(dialog->result.cancel()).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (fileInput!=null) return false;
                fileInput = callback;
                boolean image = String.join(",",params.getAcceptTypes()).contains("image/");
                if (image && params.isCaptureEnabled()) {
                    try {
                        photo = PhotoProvider.fresh(ForumActivity.this);
                        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                            .putExtra(MediaStore.EXTRA_OUTPUT,photo)
                            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        camera.setClipData(ClipData.newRawUri("QR",photo));
                        startActivityForResult(camera, PHOTO);
                        return true;
                    } catch (ActivityNotFoundException | SecurityException | IOException ignored) { revokePhoto(); }
                }
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(image?"image/*":"application/json"), SELECT);
                } catch (ActivityNotFoundException missing) {
                    fileInput = null;
                    callback.onReceiveValue(null);
                    unavailable();
                }
                return true;
            }
        });
        page.addJavascriptInterface(new Bridge(),"EmberbyteAndroid");
        try (InputStream source = getAssets().open("index.html");
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[16384];
            int n;
            while ((n=source.read(chunk))!=-1) buffer.write(chunk,0,n);
            page.loadDataWithBaseURL(ORIGIN,buffer.toString(StandardCharsets.UTF_8.name()),"text/html","UTF-8",null);
        } catch (IOException missing) { unavailable(); finish(); }
    }

    private void unavailable() {
        Toast.makeText(this,"无法完成操作 · Action unavailable",Toast.LENGTH_SHORT).show();
    }

    private void revokePhoto() {
        if (photo!=null) revokeUriPermission(photo,Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_READ_URI_PERMISSION);
        photo=null;
    }

    private void save(String name, String encoded) {
        if (output!=null || !name.matches("[a-zA-Z0-9-]{1,60}\\.(png|json)")) return;
        byte[] copy = Base64.decode(encoded,Base64.NO_WRAP);
        if (copy.length>8*1024*1024) return;
        output=copy;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,name)
                .setType(name.endsWith(".png")?"image/png":"application/json"),SAVE);
        } catch (ActivityNotFoundException missing) { output=null; unavailable(); }
    }

    @Override public void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code,result,data);
        Uri uri = result==RESULT_OK && data!=null ? data.getData() : null;
        if (code==PHOTO) {
            uri = result==RESULT_OK ? photo : null;
            revokePhoto();
        }
        if (uri!=null && !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) uri=null;
        if ((code==SELECT || code==PHOTO) && fileInput!=null) {
            ValueCallback<Uri[]> input=fileInput;
            fileInput=null;
            input.onReceiveValue(uri==null ? null : new Uri[]{uri});
        }
        if (code==SAVE) {
            byte[] bytes=output;
            output=null;
            Uri target=uri;
            if (target!=null && bytes!=null) new Thread(()->{
                try (OutputStream stream=getContentResolver().openOutputStream(target,"wt")) {
                    if (stream==null) throw new IOException();
                    stream.write(bytes);
                } catch (IOException | SecurityException failed) { runOnUiThread(this::unavailable); }
            }).start();
        }
    }

    private final class Bridge {
        @JavascriptInterface public void postMessage(String body) {
            if (body==null || body.length()>11200000) return;
            try {
                JSONObject request = new JSONObject(body);
                String cmd=request.getString("cmd"), run=request.getString("run"), data=request.getString("data");
                runOnUiThread(()->{
                    if (page==null || isFinishing() || isDestroyed()) return;
                    try {
                        if ("save".equals(cmd)) { if (foreground) save(run,data); return; }
                        if (!UUID.fromString(run).toString().equals(run)) return;
                        if ("stop".equals(cmd)) {
                            if (run.equals(waiting)) waiting=null;
                            if (radio!=null && run.equals(radio.token)) stopRadio();
                        } else if (foreground && ("scan".equals(cmd) || "advertise".equals(cmd))) {
                            begin(run,"scan".equals(cmd));
                        } else if (foreground && "write".equals(cmd) && data.length()<=240 &&
                                radio!=null && run.equals(radio.token)) {
                            radio.write(Base64.decode(data,Base64.NO_WRAP));
                        }
                    } catch (IllegalArgumentException invalid) { /* Ignore malformed commands. */ }
                });
            } catch (JSONException invalid) { /* Only structured messages from the local bundle. */ }
        }
    }

    private void event(String run,String type,String data) {
        if (page==null) return;
        try {
            JSONObject detail=new JSONObject().put("run",run).put("type",type).put("data",data);
            page.evaluateJavascript("window.dispatchEvent(new CustomEvent('emberbyte-radio',{detail:"+detail+"}))",null);
        } catch (JSONException invalid) { stopRadio(); }
    }
    private boolean canDiscover() {
        for (String permission:PERMISSIONS)
            if (checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    private void begin(String run,boolean scan) {
        stopRadio();
        if (!canDiscover()) {
            waiting=run;
            waitingScan=scan;
            if (!requesting) { requesting=true; requestPermissions(PERMISSIONS,ACCESS); }
            return;
        }
        radio=new Radio(this,run,(type,data)->{
            if (radio!=null && run.equals(radio.token)) event(run,type,data);
        });
        radio.start(scan);
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request,permissions,results);
        if (request!=ACCESS) return;
        requesting=false;
        String run=waiting;
        waiting=null;
        if (run==null || !foreground) return;
        if (canDiscover()) begin(run,waitingScan);
        else event(run,"denied","");
    }
    private void stopRadio() {
        waiting=null;
        if (radio!=null) radio.stop();
        radio=null;
    }
    @Override public void onStart() {
        super.onStart();
        foreground=true;
        if (page!=null) page.onResume();
    }
    @Override public void onStop() {
        foreground=false;
        stopRadio();
        if (page!=null) page.onPause();
        super.onStop();
    }
    @Override public void onDestroy() {
        stopRadio();
        revokePhoto();
        if (fileInput!=null) fileInput.onReceiveValue(null);
        if (page!=null) {
            page.removeJavascriptInterface("EmberbyteAndroid");
            ((ViewGroup)page.getParent()).removeView(page);
            page.destroy();
            page=null;
        }
        super.onDestroy();
    }
}
