package com.editorlo.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.effect.BitmapOverlay;
import androidx.media3.effect.OverlayEffect;
import androidx.media3.effect.Contrast;
import androidx.media3.effect.HslAdjustment;
import androidx.media3.effect.Presentation;
import androidx.media3.effect.RgbAdjustment;
import androidx.media3.effect.ScaleAndRotateTransformation;
import androidx.media3.effect.TextureOverlay;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.collect.ImmutableList;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "EditorLoNative")
public class EditorLoNativePlugin extends Plugin {

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Transformer activeTransformer = null;
    private Runnable activeProgressPoller = null;

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("engine", "AndroidX Media3 Hardware Transformer v3.3");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("supports1080p", true);
        ret.put("supportsHdrToneMap", true);
        ret.put("supportsMotionScan", true);
        ret.put("supportsColorZoomAudioMix", true);
        ret.put("supportsMultiTrackAudio", true);
        ret.put("supportsDynamicSubtitles", true);
        ret.put("supportsNativeAudioExtract", true);
        ret.put("supportsVideoProxyUpload", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*", "image/*"});
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "handlePickMediaResult");
    }

    @ActivityCallback
    private void handlePickMediaResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject canceled = new JSObject();
            canceled.put("canceled", true);
            canceled.put("files", new JSArray());
            call.resolve(canceled);
            return;
        }

        Intent data = result.getData();
        final List<Uri> uris = new ArrayList<>();
        ClipData clipData = data.getClipData();
        if (clipData != null) {
            for (int i = 0; i < clipData.getItemCount(); i++) {
                Uri u = clipData.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        ioExecutor.execute(() -> {
            JSArray outArr = new JSArray();
            File mediaDir = new File(getContext().getCacheDir(), "editorlo_media");
            if (!mediaDir.exists()) mediaDir.mkdirs();

            for (Uri uri : uris) {
                try {
                    String displayName = queryDisplayName(uri);
                    String mime = getContext().getContentResolver().getType(uri);
                    if (mime == null) mime = "";
                    boolean isImg = mime.startsWith("image/") || displayName.toLowerCase().matches(".*\\.(jpg|jpeg|png|webp|heic)$");

                    String ext = isImg ? ".jpg" : ".mp4";
                    int dotIdx = displayName.lastIndexOf('.');
                    if (dotIdx > 0 && dotIdx < displayName.length() - 1) {
                        ext = displayName.substring(dotIdx).toLowerCase();
                    }
                    String uid = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                    File cachedFile = new File(mediaDir, uid + ext);
                    copyUriToFile(uri, cachedFile);

                    JSObject item = new JSObject();
                    item.put("name", displayName);
                    item.put("type", isImg ? "image" : "video");
                    item.put("nativePath", cachedFile.getAbsolutePath());
                    item.put("size", cachedFile.length());
                    item.put("playable", true);

                    if (isImg) {
                        item.put("duration", 4.0);
                        item.put("width", 1080);
                        item.put("height", 1920);
                        item.put("codec", "IMG");
                        item.put("thumbDataUrl", "");
                    } else {
                        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                        try {
                            mmr.setDataSource(cachedFile.getAbsolutePath());
                            String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                            String wStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);
                            String hStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);
                            String rotStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);

                            long durMs = durStr != null ? Long.parseLong(durStr) : 4000L;
                            int w = wStr != null ? Integer.parseInt(wStr) : 1080;
                            int h = hStr != null ? Integer.parseInt(hStr) : 1920;
                            int rot = rotStr != null ? Integer.parseInt(rotStr) : 0;
                            if (rot == 90 || rot == 270) {
                                int tmp = w; w = h; h = tmp;
                            }

                            long probeUs = Math.min(800_000L, Math.max(100_000L, (durMs * 1000L) / 6L));
                            Bitmap thumb = extractScaledFrame(mmr, probeUs, 320, 180);
                            String thumbUrl = bitmapToJpegDataUrl(thumb, 76);
                            if (thumb != null) thumb.recycle();

                            item.put("duration", Math.round((durMs / 10.0)) / 100.0);
                            item.put("width", w);
                            item.put("height", h);
                            item.put("codec", "HW");
                            item.put("thumbDataUrl", thumbUrl);
                        } catch (Exception e) {
                            item.put("duration", 5.0);
                            item.put("width", 1080);
                            item.put("height", 1920);
                            item.put("codec", "MP4");
                            item.put("thumbDataUrl", "");
                        } finally {
                            try { mmr.release(); } catch (Exception ignored) {}
                        }
                    }
                    outArr.put(item);
                } catch (Exception ignored) {}
            }

            JSObject res = new JSObject();
            res.put("canceled", false);
            res.put("files", outArr);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void analyzeClipMotion(PluginCall call) {
        final String path = call.getString("nativePath", "");
        final double durIn = call.getDouble("duration", 4.0);
        final double targetWinSec = call.getDouble("targetWinSec", 3.0);

        if (path == null || path.isEmpty() || !new File(path).exists()) {
            JSObject fb = new JSObject();
            fb.put("analyzed", false);
            fb.put("rejected", false);
            call.resolve(fb);
            return;
        }

        ioExecutor.execute(() -> {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(path);
                String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                double dur = (durStr != null) ? (Long.parseLong(durStr) / 1000.0) : durIn;
                if (dur < 1.2) {
                    JSObject fb = new JSObject();
                    fb.put("analyzed", false);
                    fb.put("rejected", false);
                    call.resolve(fb);
                    return;
                }

                double scanDur = Math.min(36.0, dur);
                int maxSamples = 22;
                double stepSec = Math.max(0.35, scanDur / maxSamples);
                List<Double> times = new ArrayList<>();
                for (double t = 0.08; t < scanDur - 0.08 && times.size() < maxSamples; t += stepSec) {
                    times.add(Math.round(t * 100.0) / 100.0);
                }
                if (times.size() < 3) {
                    JSObject fb = new JSObject();
                    fb.put("analyzed", false);
                    fb.put("rejected", false);
                    call.resolve(fb);
                    return;
                }

                final int w = 80, h = 45;
                List<float[]> lumas = new ArrayList<>();
                List<Double> validTimes = new ArrayList<>();
                List<Double> sharpVals = new ArrayList<>();
                List<Double> brightVals = new ArrayList<>();
                int[] pixels = new int[w * h];
                long wallStart = System.currentTimeMillis();

                for (double t : times) {
                    if (System.currentTimeMillis() - wallStart > 5500L) break;
                    long timeUs = (long) (t * 1_000_000L);
                    Bitmap bm = extractExactScaledFrame(mmr, timeUs, w, h);
                    if (bm == null) continue;
                    Bitmap argb = bm;
                    if (bm.getWidth() != w || bm.getHeight() != h) {
                        argb = Bitmap.createScaledBitmap(bm, w, h, true);
                        if (argb != bm) bm.recycle();
                    }
                    argb.getPixels(pixels, 0, w, 0, 0, w, h);
                    argb.recycle();

                    float[] gray = new float[w * h];
                    double sumBr = 0.0;
                    for (int i = 0; i < pixels.length; i++) {
                        int c = pixels[i];
                        int r = (c >> 16) & 0xFF;
                        int g = (c >> 8) & 0xFF;
                        int b = c & 0xFF;
                        float l = 0.299f * r + 0.587f * g + 0.114f * b;
                        gray[i] = l;
                        sumBr += l;
                    }
                    brightVals.add(sumBr / (w * h));

                    double gradSum = 0.0;
                    for (int y = 1; y < h - 1; y++) {
                        int row = y * w;
                        for (int x = 1; x < w - 1; x++) {
                            int idx = row + x;
                            gradSum += Math.abs(gray[idx + 1] - gray[idx - 1]) + Math.abs(gray[idx + w] - gray[idx - w]);
                        }
                    }
                    sharpVals.add(gradSum / ((w - 2) * (h - 2)));
                    lumas.add(gray);
                    validTimes.add(t);
                }

                int n = lumas.size();
                if (n < 3) {
                    JSObject fb = new JSObject();
                    fb.put("analyzed", false);
                    fb.put("rejected", false);
                    call.resolve(fb);
                    return;
                }

                double[] borderRates = new double[n];
                double[] totalRates = new double[n];
                int y1 = (int) (h * 0.2), y2 = (int) (h * 0.8);
                int x1 = (int) (w * 0.2), x2 = (int) (w * 0.8);

                for (int i = 1; i < n; i++) {
                    float[] a = lumas.get(i - 1);
                    float[] b = lumas.get(i);
                    double tot = 0.0, cen = 0.0;
                    int cenCnt = 0;
                    for (int y = 0; y < h; y++) {
                        int row = y * w;
                        for (int x = 0; x < w; x++) {
                            double d = Math.abs(b[row + x] - a[row + x]) / 255.0;
                            tot += d;
                            if (y >= y1 && y < y2 && x >= x1 && x < x2) { cen += d; cenCnt++; }
                        }
                    }
                    double dt = Math.max(0.25, validTimes.get(i) - validTimes.get(i - 1));
                    double normFactor = 0.40 / dt; // normalize diff to a 0.40s step!
                    double totMean = (tot / (w * h)) * Math.min(1.4, normFactor);
                    double cenMean = (cen / Math.max(1, cenCnt)) * Math.min(1.4, normFactor);
                    double borMean = Math.max(0.0, (totMean - cenMean * 0.36) / 0.64);
                    totalRates[i] = totMean;
                    borderRates[i] = borMean;
                }
                totalRates[0] = totalRates[1];
                borderRates[0] = borderRates[1];

                double[] jerks = new double[n];
                for (int i = 1; i < n; i++) jerks[i] = Math.abs(borderRates[i] - borderRates[i - 1]);
                jerks[0] = jerks[1];

                List<Double> sortedSharp = new ArrayList<>(sharpVals);
                Collections.sort(sortedSharp);
                double medSharp = sortedSharp.get(sortedSharp.size() / 2);
                if (medSharp < 1.0) medSharp = 12.0;
                double sharpFailThresh = Math.max(3.8, medSharp * 0.40);

                double[] frameScores = new double[n];
                boolean[] frameFailed = new boolean[n];
                String[] frameReasons = new String[n];
                int failTotal = 0;
                double scoreSumAll = 0.0;

                for (int i = 0; i < n; i++) {
                    double sh = sharpVals.get(i);
                    double br = brightVals.get(i);
                    double sharpPts = Math.min(35.0, (sh / Math.max(18.0, medSharp * 1.15)) * 35.0);
                    double shakePen = Math.min(1.0, Math.max(totalRates[i], borderRates[i] * 1.2) / 0.125);
                    double jerkPen = Math.min(1.0, jerks[i] / 0.065);
                    double smoothPts = Math.max(0.0, 34.0 * (1.0 - shakePen)) + Math.max(0.0, 16.0 * (1.0 - jerkPen));
                    double expPts = (br >= 60 && br <= 210) ? 15.0 : Math.max(0.0, 15.0 - (Math.min(Math.abs(br - 60), Math.abs(br - 210)) / 65.0) * 15.0);

                    boolean fail = false;
                    StringBuilder rsn = new StringBuilder();
                    if (borderRates[i] > 0.095 || totalRates[i] > 0.115) { fail = true; rsn.append("giật"); }
                    if (jerks[i] > 0.052) { fail = true; if (rsn.length() > 0) rsn.append("+"); rsn.append("rung lắc"); }
                    if (sh < sharpFailThresh) { fail = true; if (rsn.length() > 0) rsn.append("+"); rsn.append("mờ"); }
                    if (br < 20 || br > 246) { fail = true; if (rsn.length() > 0) rsn.append("+"); rsn.append("tối/cháy"); }

                    double sc = sharpPts + smoothPts + expPts;
                    if (fail) { sc *= 0.30; failTotal++; }
                    frameScores[i] = sc;
                    frameFailed[i] = fail;
                    frameReasons[i] = rsn.toString();
                    scoreSumAll += sc;
                }

                // Build failZones
                JSArray failZones = new JSArray();
                int fStart = -1;
                StringBuilder fRsn = new StringBuilder();
                for (int i = 0; i <= n; i++) {
                    boolean bad = (i < n) && frameFailed[i];
                    if (bad) {
                        if (fStart == -1) { fStart = i; fRsn.setLength(0); }
                        if (!frameReasons[i].isEmpty() && fRsn.indexOf(frameReasons[i]) < 0) {
                            if (fRsn.length() > 0) fRsn.append(",");
                            fRsn.append(frameReasons[i]);
                        }
                    } else if (fStart != -1) {
                        double z0 = Math.max(0.0, Math.round((validTimes.get(fStart) - stepSec / 2.0) * 100.0) / 100.0);
                        double z1 = Math.min(dur, Math.round((validTimes.get(i - 1) + stepSec / 2.0) * 100.0) / 100.0);
                        if (z1 - z0 >= 0.30) {
                            JSObject fz = new JSObject();
                            fz.put("start", z0);
                            fz.put("end", z1);
                            fz.put("reason", fRsn.length() > 0 ? fRsn.toString() : "giật");
                            failZones.put(fz);
                        }
                        fStart = -1;
                    }
                }

                // Sliding continuous clean window search
                double winSec = Math.min(scanDur, Math.max(1.4, targetWinSec));
                List<double[]> cands = new ArrayList<>(); // [start, end, score, failRatio]
                for (int i = 0; i < n; i++) {
                    double wIn = validTimes.get(i);
                    double wOut = Math.min(dur, wIn + winSec);
                    if (wOut - wIn < Math.min(dur, 1.1)) continue;
                    double minS = 100.0, sumS = 0.0;
                    int cnt = 0, fails = 0;
                    for (int k = i; k < n && validTimes.get(k) <= wOut; k++) {
                        double s = frameScores[k];
                        if (s < minS) minS = s;
                        sumS += s; cnt++;
                        if (frameFailed[k]) fails++;
                    }
                    if (cnt == 0) continue;
                    double fRatio = (double) fails / cnt;
                    double sc = 0.50 * minS + 0.50 * (sumS / cnt) - fRatio * 48.0;
                    if (dur >= 4.0) {
                        if (wIn < 0.55) sc -= 8.0;
                        if (dur - wOut < 0.35) sc -= 5.0;
                    }
                    double relPos = (wIn + wOut) / (2.0 * Math.max(1.0, scanDur));
                    if (relPos >= 0.25 && relPos <= 0.90) sc += (relPos - 0.25) * 6.0;
                    cands.add(new double[]{wIn, wOut, Math.max(0.0, sc), fRatio});
                }
                cands.sort((a, b) -> Double.compare(b[2], a[2]));

                JSArray cleanWindows = new JSArray();
                List<double[]> keptCands = new ArrayList<>();
                for (double[] c : cands) {
                    if (keptCands.size() >= 3) break;
                    // Strictly reject shaky windows (failRatio >= 0.35 or score < 44)!
                    if (c[3] >= 0.35 || c[2] < 44.0) continue;
                    boolean overlap = false;
                    for (double[] ex : keptCands) {
                        if (!(c[1] <= ex[0] + 0.45 || c[0] >= ex[1] - 0.45)) { overlap = true; break; }
                    }
                    if (overlap) continue;
                    keptCands.add(c);
                    JSObject cw = new JSObject();
                    cw.put("start", Math.round(c[0] * 100.0) / 100.0);
                    cw.put("end", Math.round(c[1] * 100.0) / 100.0);
                    cw.put("score", Math.round(c[2] * 10.0) / 10.0);
                    cw.put("failRatio", Math.round(c[3] * 100.0) / 100.0);
                    cleanWindows.put(cw);
                }

                double shakyRatio = (double) failTotal / Math.max(1, n);
                double avgScore = scoreSumAll / Math.max(1, n);
                boolean rejected = (shakyRatio >= 0.62) || (keptCands.isEmpty());

                JSObject bestWin = new JSObject();
                if (!keptCands.isEmpty()) {
                    double[] b0 = keptCands.get(0);
                    double bEnd = b0[1];
                    for (int k = 0; k < n; k++) {
                        if (validTimes.get(k) > bEnd && validTimes.get(k) - b0[0] <= 5.0) {
                            if (!frameFailed[k] && frameScores[k] >= 58.0) bEnd = Math.min(dur, validTimes.get(k) + stepSec / 2.0);
                            else break;
                        }
                    }
                    bestWin.put("start", Math.round(b0[0] * 100.0) / 100.0);
                    bestWin.put("end", Math.round(bEnd * 100.0) / 100.0);
                    bestWin.put("score", Math.round(b0[2] * 10.0) / 10.0);
                } else if (!cands.isEmpty()) {
                    double[] b0 = cands.get(0);
                    bestWin.put("start", Math.round(b0[0] * 100.0) / 100.0);
                    bestWin.put("end", Math.round(b0[1] * 100.0) / 100.0);
                    bestWin.put("score", Math.round(b0[2] * 10.0) / 10.0);
                } else {
                    bestWin.put("start", 0.0);
                    bestWin.put("end", Math.min(dur, targetWinSec));
                    bestWin.put("score", 30.0);
                }

                JSObject out = new JSObject();
                out.put("analyzed", true);
                out.put("engine", "Android Hardware MediaMetadataRetriever");
                out.put("avgScore", Math.round(avgScore * 10.0) / 10.0);
                out.put("shakyRatio", Math.round(shakyRatio * 100.0) / 100.0);
                out.put("rejected", rejected);
                out.put("rejectReason", rejected ? ("Rung giật " + Math.round(shakyRatio * 100) + "% khung hình") : "");
                out.put("bestWindow", bestWin);
                out.put("cleanWindows", cleanWindows);
                out.put("failZones", failZones);
                call.resolve(out);
            } catch (Exception e) {
                JSObject fb = new JSObject();
                fb.put("analyzed", false);
                fb.put("rejected", false);
                fb.put("error", e.getMessage());
                call.resolve(fb);
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
        });
    }

    @PluginMethod
    public void saveAndShareImage(PluginCall call) {
        final String dataUrl = call.getString("dataUrl", "");
        final String fileName = call.getString("fileName", "EditorLo_ContactSheet.jpg");
        final String title = call.getString("title", "Ảnh Contact Sheet cho Antigravity");
        if (dataUrl == null || !dataUrl.contains(",")) {
            call.reject("Thiếu dữ liệu ảnh Contact Sheet.");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                String b64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                String galleryUriStr = "";

                // Save straight into Pictures/EditorLo so user can pick it in Antigravity / Gallery anytime!
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                    cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/EditorLo");
                    cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                    Uri imgUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                    if (imgUri != null) {
                        try (OutputStream os = resolver.openOutputStream(imgUri)) {
                            if (os != null) os.write(bytes);
                        }
                        cv.clear();
                        cv.put(MediaStore.Images.Media.IS_PENDING, 0);
                        resolver.update(imgUri, cv, null, null);
                        galleryUriStr = imgUri.toString();

                        // Also pop Android Share Sheet cleanly so user can send directly to Antigravity / Chat!
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("image/jpeg");
                        sendIntent.putExtra(Intent.EXTRA_STREAM, imgUri);
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(sendIntent, title);
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(chooser);
                    }
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("fileName", fileName);
                res.put("galleryUri", galleryUriStr);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Lỗi lưu ảnh Contact Sheet: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void buildContactSheet(PluginCall call) {
        JSArray pathsArr = call.getArray("clips");
        if (pathsArr == null || pathsArr.length() == 0) {
            JSObject r = new JSObject();
            r.put("dataUrl", "");
            r.put("sheets", new JSArray());
            call.resolve(r);
            return;
        }

        ioExecutor.execute(() -> {
            try {
                List<Bitmap> tiles = new ArrayList<>();
                List<String> labels = new ArrayList<>();
                int clipCount = Math.min(12, pathsArr.length());
                int perClip = clipCount <= 6 ? 4 : (clipCount <= 9 ? 3 : 2);
                int maxTotalTiles = 36;

                for (int i = 0; i < clipCount; i++) {
                    JSONObject obj = pathsArr.getJSONObject(i);
                    String path = obj.optString("nativePath", "");
                    String name = obj.optString("name", "clip_" + (i + 1));
                    double durSec = obj.optDouble("duration", 4.0);
                    if (path.isEmpty() || !new File(path).exists()) continue;

                    MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                    try {
                        mmr.setDataSource(path);
                        double[] fracs = perClip == 4 ? new double[]{0.14, 0.38, 0.64, 0.86}
                                : (perClip == 3 ? new double[]{0.18, 0.50, 0.84}
                                : new double[]{0.25, 0.75});
                        for (double fr : fracs) {
                            if (tiles.size() >= maxTotalTiles) break;
                            long tUs = (long) (Math.max(0.08, durSec * fr) * 1_000_000L);
                            Bitmap bm = extractScaledFrame(mmr, tUs, 288, 162);
                            if (bm != null) {
                                tiles.add(bm);
                                labels.add("#" + (i + 1) + " " + name + " @" + String.format(Locale.US, "%.1fs", durSec * fr));
                            }
                        }
                    } catch (Exception ignored) {
                    } finally {
                        try { mmr.release(); } catch (Exception ignored) {}
                    }
                }

                if (tiles.isEmpty()) {
                    JSObject r = new JSObject();
                    r.put("dataUrl", "");
                    r.put("sheets", new JSArray());
                    call.resolve(r);
                    return;
                }

                // Pack into sheets of up to 12 tiles (4x3) so Gemini sees every frame sharply
                final int tilesPerSheet = 12;
                final int tw = 288, th = 162;
                JSArray sheetsArr = new JSArray();
                String firstSheetUrl = "";

                Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
                bgP.setColor(Color.argb(195, 0, 0, 0));
                Paint txtP = new Paint(Paint.ANTI_ALIAS_FLAG);
                txtP.setColor(Color.WHITE);
                txtP.setTextSize(13f);
                txtP.setTypeface(Typeface.DEFAULT_BOLD);

                for (int offset = 0; offset < tiles.size(); offset += tilesPerSheet) {
                    int end = Math.min(tiles.size(), offset + tilesPerSheet);
                    int count = end - offset;
                    int cols = Math.min(4, Math.max(1, (int) Math.ceil(Math.sqrt(count))));
                    int rows = (int) Math.ceil((double) count / cols);
                    Bitmap sheet = Bitmap.createBitmap(cols * tw, rows * th, Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(sheet);
                    canvas.drawColor(Color.parseColor("#090c12"));

                    for (int k = 0; k < count; k++) {
                        int idx = offset + k;
                        int col = k % cols;
                        int row = k / cols;
                        int x = col * tw;
                        int y = row * th;
                        Bitmap bm = tiles.get(idx);
                        canvas.drawBitmap(bm, null, new RectF(x, y, x + tw, y + th), null);
                        bm.recycle();
                        canvas.drawRect(x, y + th - 22, x + tw, y + th, bgP);
                        String lbl = labels.get(idx);
                        if (lbl.length() > 40) lbl = lbl.substring(0, 40);
                        canvas.drawText(lbl, x + 6, y + th - 7, txtP);
                    }

                    String url = bitmapToJpegDataUrl(sheet, 82);
                    sheet.recycle();
                    if (firstSheetUrl.isEmpty()) firstSheetUrl = url;
                    sheetsArr.put(url);
                }

                JSObject r = new JSObject();
                r.put("dataUrl", firstSheetUrl);
                r.put("sheets", sheetsArr);
                call.resolve(r);
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("dataUrl", "");
                r.put("sheets", new JSArray());
                call.resolve(r);
            }
        });
    }

    @PluginMethod
    public void writeTempAudioBase64(PluginCall call) {
        final String b64 = call.getString("base64", "");
        final String fileName = call.getString("fileName", "master_bgm_sfx.wav")
                .replaceAll("[^a-zA-Z0-9_\\.\\-]+", "_");
        if (b64 == null || b64.isEmpty()) {
            call.reject("Thiếu dữ liệu âm thanh base64.");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "editorlo_audio");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, fileName);
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("nativePath", outFile.getAbsolutePath());
                res.put("size", outFile.length());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Lỗi ghi file âm thanh tạm: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void extractSpeechAudioNative(PluginCall call) {
        final JSArray clipsArr = call.getArray("clips");
        final double maxTotalSec = call.getDouble("maxTotalSec", 90.0);
        if (clipsArr == null || clipsArr.length() == 0) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("base64", "");
            call.resolve(r);
            return;
        }

        ioExecutor.execute(() -> {
            final int targetSr = 12000;
            List<short[]> pcmChunks = new ArrayList<>();
            List<String> mapLines = new ArrayList<>();
            JSObject speechMapObj = new JSObject();
            double cursorSec = 0.0;

            try {
                for (int i = 0; i < clipsArr.length(); i++) {
                    JSONObject c = clipsArr.getJSONObject(i);
                    String cid = c.optString("id", "c" + i);
                    String cname = c.optString("name", "clip_" + (i + 1));
                    String path = c.optString("nativePath", "");
                    double durHint = c.optDouble("duration", 4.0);
                    if (path.isEmpty() || !new File(path).exists()) continue;

                    double budgetSec = Math.max(0.0, maxTotalSec - cursorSec);
                    double decodeCap = Math.min(Math.max(durHint, 1.0), Math.max(15.0, budgetSec));
                    short[] mono12k = decodeAudioTo12kMono(path, decodeCap);
                    if (mono12k == null || mono12k.length < targetSr / 2) continue;

                    double totalSec = mono12k.length / (double) targetSr;
                    // Adaptive Noise-Floor VAD (25ms windows)
                    int winSize = Math.max(1, (int) Math.round(targetSr * 0.025));
                    int numWin = (mono12k.length + winSize - 1) / winSize;
                    double[] winDbs = new double[numWin];
                    double[] validDbs = new double[numWin];
                    int validCnt = 0;
                    int maxAbsAll = 0;

                    for (int w = 0; w < numWin; w++) {
                        int s = w * winSize;
                        int e = Math.min(mono12k.length, s + winSize);
                        double sumSq = 0.0;
                        for (int k = s; k < e; k++) {
                            int v = mono12k[k];
                            int av = Math.abs(v);
                            if (av > maxAbsAll) maxAbsAll = av;
                            double fv = v / 32768.0;
                            sumSq += fv * fv;
                        }
                        double rms = Math.sqrt(sumSq / Math.max(1, e - s));
                        double db = rms > 1e-7 ? 20.0 * Math.log10(rms) : -120.0;
                        winDbs[w] = db;
                        if (db > -100.0) validDbs[validCnt++] = db;
                    }

                    double noiseFloor = -45.0;
                    double speechPeak = -18.0;
                    if (validCnt > 0) {
                        double[] sorted = Arrays.copyOf(validDbs, validCnt);
                        Arrays.sort(sorted);
                        noiseFloor = sorted[Math.min(validCnt - 1, (int) (validCnt * 0.18))];
                        speechPeak = sorted[Math.min(validCnt - 1, (int) (validCnt * 0.88))];
                    }
                    double dynRange = Math.max(0.0, speechPeak - noiseFloor);
                    double threshDb = Math.max(-42.0, Math.min(-17.0, noiseFloor + Math.max(5.0, dynRange * 0.34)));

                    boolean[] isSil = new boolean[numWin];
                    int activeCnt = 0;
                    for (int w = 0; w < numWin; w++) {
                        boolean sil = winDbs[w] < threshDb;
                        isSil[w] = sil;
                        if (!sil) activeCnt++;
                    }
                    double speechRatio = activeCnt / (double) Math.max(1, numWin);
                    boolean hasSpeech = totalSec >= 1.8 && speechPeak > -30.0 && dynRange >= 7.5 && speechRatio >= 0.12 && speechRatio <= 0.92;

                    // Compute keepRanges (skip silences >= 0.45s with 0.13s pad)
                    List<double[]> silRanges = new ArrayList<>();
                    int st = -1;
                    for (int w = 0; w <= numWin; w++) {
                        boolean sil = (w < numWin) && isSil[w];
                        if (sil && st == -1) st = w;
                        else if (!sil && st != -1) {
                            double t0 = st * 0.025;
                            double t1 = Math.min(totalSec, w * 0.025);
                            if (t1 - t0 >= 0.45) {
                                double a = Math.min(t1, t0 + 0.13);
                                double b = Math.max(a, t1 - 0.13);
                                if (b - a >= 0.14) silRanges.add(new double[]{a, b});
                            }
                            st = -1;
                        }
                    }

                    JSArray keepArr = new JSArray();
                    double cur = 0.0;
                    double keptSec = 0.0;
                    for (double[] sr : silRanges) {
                        if (sr[0] - cur >= 0.30) {
                            JSObject kr = new JSObject();
                            kr.put("start", Math.round(cur * 1000.0) / 1000.0);
                            kr.put("end", Math.round(sr[0] * 1000.0) / 1000.0);
                            keepArr.put(kr);
                            keptSec += (sr[0] - cur);
                        }
                        cur = sr[1];
                    }
                    if (totalSec - cur >= 0.30) {
                        JSObject kr = new JSObject();
                        kr.put("start", Math.round(cur * 1000.0) / 1000.0);
                        kr.put("end", Math.round(totalSec * 1000.0) / 1000.0);
                        keepArr.put(kr);
                        keptSec += (totalSec - cur);
                    }
                    if (keepArr.length() == 0) {
                        JSObject kr = new JSObject();
                        kr.put("start", 0.0);
                        kr.put("end", Math.round(totalSec * 1000.0) / 1000.0);
                        keepArr.put(kr);
                        keptSec = totalSec;
                    }

                    JSObject sm = new JSObject();
                    sm.put("decoded", true);
                    sm.put("hasSpeech", hasSpeech);
                    sm.put("speechRatio", Math.round(speechRatio * 100.0) / 100.0);
                    sm.put("totalSec", Math.round(totalSec * 100.0) / 100.0);
                    sm.put("savedSec", Math.round(Math.max(0.0, totalSec - keptSec) * 100.0) / 100.0);
                    sm.put("noiseFloor", Math.round(noiseFloor * 10.0) / 10.0);
                    sm.put("keepRanges", keepArr);
                    speechMapObj.put(cid, sm);

                    // Pack non-silent clip into Gemini WAV payload while within maxTotalSec
                    if (cursorSec < maxTotalSec && maxAbsAll > 260) {
                        double takeSec = Math.min(totalSec, maxTotalSec - cursorSec);
                        int takeSamples = Math.min(mono12k.length, (int) Math.floor(takeSec * targetSr));
                        if (takeSamples >= targetSr / 2) {
                            short[] slice = (takeSamples == mono12k.length) ? mono12k : Arrays.copyOf(mono12k, takeSamples);
                            double actualSec = slice.length / (double) targetSr;
                            double segStart = cursorSec;
                            double segEnd = segStart + actualSec;
                            mapLines.add(String.format(Locale.US,
                                    "  - Trong file audio đính kèm, đoạn [%.1fs -> %.1fs] là âm thanh của Clip \"%s\" (tương ứng 0.0s -> %.1fs của file gốc).",
                                    segStart, segEnd, cname, actualSec));
                            pcmChunks.add(slice);
                            pcmChunks.add(new short[(int) Math.floor(0.35 * targetSr)]);
                            cursorSec = segEnd + 0.35;
                        }
                    }
                }

                String b64 = "";
                if (!pcmChunks.isEmpty()) {
                    int totalSamples = 0;
                    for (short[] ch : pcmChunks) totalSamples += ch.length;
                    short[] merged = new short[totalSamples];
                    int pos = 0;
                    for (short[] ch : pcmChunks) {
                        System.arraycopy(ch, 0, merged, pos, ch.length);
                        pos += ch.length;
                    }
                    byte[] wavBytes = encodePcm16ToWavBytes(merged, targetSr);
                    b64 = Base64.encodeToString(wavBytes, Base64.NO_WRAP);
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("base64", b64);
                res.put("mimeType", "audio/wav");
                res.put("durationSec", Math.round(cursorSec * 10.0) / 10.0);
                res.put("audioMapText", String.join("\n", mapLines));
                res.put("speechMap", speechMapObj);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", e.getMessage());
                res.put("base64", "");
                res.put("speechMap", speechMapObj);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void buildAndUploadVideoProxy(PluginCall call) {
        final JSArray clipsArr = call.getArray("clips");
        final String apiKey = call.getString("apiKey", "").trim();
        final double maxTotalSec = call.getDouble("maxTotalSec", 75.0);
        final double maxPerClipSec = call.getDouble("maxPerClipSec", 15.0);
        final boolean isPortrait = Boolean.TRUE.equals(call.getBoolean("isPortrait", true));

        if (clipsArr == null || clipsArr.length() == 0 || apiKey.length() < 10) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("error", "Thiếu clip nguồn hoặc Gemini API Key.");
            call.resolve(r);
            return;
        }

        ioExecutor.execute(() -> {
            final List<Bitmap> labelBitmaps = new ArrayList<>();
            File proxyFile = null;
            try {
                final int pw = isPortrait ? 360 : 640;
                final int ph = isPortrait ? 640 : 360;
                final List<EditedMediaItem> items = new ArrayList<>();
                final List<String> mapLines = new ArrayList<>();
                double cursorSec = 0.0;

                for (int i = 0; i < clipsArr.length() && cursorSec < maxTotalSec; i++) {
                    JSONObject obj = clipsArr.getJSONObject(i);
                    String path = obj.optString("nativePath", "");
                    String name = obj.optString("name", "clip_" + (i + 1));
                    double durSec = Math.max(0.5, obj.optDouble("duration", 4.0));
                    if (path.isEmpty() || !new File(path).exists()) continue;

                    double takeSec = Math.min(durSec, Math.min(maxPerClipSec, maxTotalSec - cursorSec));
                    if (takeSec < 0.6) continue;
                    long endMs = Math.max(600L, Math.round(takeSec * 1000.0));

                    MediaItem mi = new MediaItem.Builder()
                            .setUri(Uri.fromFile(new File(path)))
                            .setClippingConfiguration(
                                    new MediaItem.ClippingConfiguration.Builder()
                                            .setStartPositionMs(0L)
                                            .setEndPositionMs(endMs)
                                            .build()
                            )
                            .build();

                    List<Effect> vfx = new ArrayList<>();
                    vfx.add(Presentation.createForWidthAndHeight(pw, ph, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP));
                    Bitmap lblBmp = renderProxyLabelBitmap(pw, ph, "#" + (i + 1) + " " + name);
                    if (lblBmp != null) {
                        labelBitmaps.add(lblBmp);
                        vfx.add(new OverlayEffect(ImmutableList.<TextureOverlay>of(
                                BitmapOverlay.createStaticBitmapOverlay(lblBmp))));
                    }

                    EditedMediaItem emi = new EditedMediaItem.Builder(mi)
                            .setEffects(new Effects(Collections.<AudioProcessor>emptyList(), vfx))
                            .build();
                    items.add(emi);

                    mapLines.add(String.format(Locale.US,
                            "  - Proxy [%.1fs -> %.1fs] = Clip #%d \"%s\" (tương ứng 0.0s -> %.1fs của file gốc, tổng %.1fs).",
                            cursorSec, cursorSec + takeSec, i + 1, name, takeSec, durSec));
                    cursorSec += takeSec;
                }

                if (items.isEmpty()) {
                    recycleAll(labelBitmaps);
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", "Không có clip video hợp lệ để nén proxy.");
                    call.resolve(r);
                    return;
                }

                File proxyDir = new File(getContext().getCacheDir(), "editorlo_proxy");
                if (!proxyDir.exists()) proxyDir.mkdirs();
                proxyFile = new File(proxyDir, "gemini_proxy_360p.mp4");
                if (proxyFile.exists()) proxyFile.delete();
                final File finalProxyFile = proxyFile;

                final CountDownLatch latch = new CountDownLatch(1);
                final AtomicReference<String> txErr = new AtomicReference<>(null);

                mainHandler.post(() -> {
                    try {
                        Composition comp = new Composition.Builder(
                                Collections.singletonList(new EditedMediaItemSequence(items)))
                                .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                                .build();
                        Transformer tx = new Transformer.Builder(getContext())
                                .setVideoMimeType(MimeTypes.VIDEO_H264)
                                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                                .addListener(new Transformer.Listener() {
                                    @Override
                                    public void onCompleted(Composition c, ExportResult r) {
                                        latch.countDown();
                                    }

                                    @Override
                                    public void onError(Composition c, ExportResult r, ExportException e) {
                                        txErr.set(e.getMessage());
                                        latch.countDown();
                                    }
                                })
                                .build();
                        tx.start(comp, finalProxyFile.getAbsolutePath());
                    } catch (Exception e) {
                        txErr.set(e.getMessage());
                        latch.countDown();
                    }
                });

                boolean finished = latch.await(70, TimeUnit.SECONDS);
                recycleAll(labelBitmaps);

                if (!finished || txErr.get() != null || !finalProxyFile.exists() || finalProxyFile.length() < 1000L) {
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", txErr.get() != null ? txErr.get() : "Nén proxy 360p timeout.");
                    call.resolve(r);
                    return;
                }

                // Cap upload size at 28 MB for fast mobile upload
                if (finalProxyFile.length() > 28L * 1024L * 1024L) {
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", "Video proxy vượt quá 28MB -> tự chuyển sang Contact Sheet + Audio.");
                    call.resolve(r);
                    return;
                }

                JSONObject uploaded = uploadFileResumableToGemini(finalProxyFile, "video/mp4", apiKey);
                String fileUri = uploaded.optString("uri", "");
                String fileName = uploaded.optString("name", "");
                if (fileUri.isEmpty() || fileName.isEmpty()) {
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", "Không nhận được file_uri từ Gemini File API.");
                    call.resolve(r);
                    return;
                }

                boolean active = pollGeminiFileActive(fileName, apiKey, 28000L);
                if (!active) {
                    JSObject r = new JSObject();
                    r.put("ok", false);
                    r.put("error", "Gemini File API xử lý video quá lâu -> fallback Contact Sheet.");
                    call.resolve(r);
                    return;
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("fileUri", fileUri);
                res.put("fileName", fileName);
                res.put("mimeType", "video/mp4");
                res.put("durationSec", Math.round(cursorSec * 10.0) / 10.0);
                res.put("fileSize", finalProxyFile.length());
                res.put("proxyMapText", String.join("\n", mapLines));
                call.resolve(res);
            } catch (Exception e) {
                recycleAll(labelBitmaps);
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", e.getMessage());
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void deleteGeminiFile(PluginCall call) {
        final String fileName = call.getString("fileName", "").trim();
        final String apiKey = call.getString("apiKey", "").trim();
        if (fileName.isEmpty() || apiKey.length() < 10) {
            JSObject r = new JSObject();
            r.put("ok", false);
            call.resolve(r);
            return;
        }
        ioExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String cleanName = fileName.startsWith("files/") ? fileName : ("files/" + fileName);
                URL url = new URL("https://generativelanguage.googleapis.com/v1beta/" + cleanName + "?key=" + apiKey);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("DELETE");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                int code = conn.getResponseCode();
                JSObject r = new JSObject();
                r.put("ok", code >= 200 && code < 300);
                call.resolve(r);
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("ok", false);
                call.resolve(r);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void exportTimeline(PluginCall call) {
        JSArray scenesArr = call.getArray("scenes");
        if (scenesArr == null || scenesArr.length() == 0) {
            call.reject("Chưa có phân cảnh nào trên timeline.");
            return;
        }

        final String projectName = call.getString("projectName", "EditorLo_Mobile")
                .replaceAll("[^a-zA-Z0-9_\\-]+", "_");
        final int outW = call.getInt("width", 1080);
        final int outH = call.getInt("height", 1920);
        final boolean burnSubtitles = Boolean.TRUE.equals(call.getBoolean("burnSubtitles", true));
        final boolean muteAllAudio = Boolean.TRUE.equals(call.getBoolean("muteAllAudio", false));
        final String bgmSfxPath = call.getString("bgmSfxPath", "");
        final JSObject colorObj = call.getObject("color", null);
        final float gradeContrast = colorObj != null ? (float) colorObj.optDouble("contrast", 0.0) : 0.0f;
        final float gradeLightness = colorObj != null ? (float) colorObj.optDouble("lightness", 0.0) : 0.0f;
        final float gradeSaturation = colorObj != null ? (float) colorObj.optDouble("saturation", 0.0) : 0.0f;
        final float gradeRed = colorObj != null ? (float) colorObj.optDouble("redScale", 1.0) : 1.0f;
        final float gradeGreen = colorObj != null ? (float) colorObj.optDouble("greenScale", 1.0) : 1.0f;
        final float gradeBlue = colorObj != null ? (float) colorObj.optDouble("blueScale", 1.0) : 1.0f;
        long totalVideoMs = 0L;

        // Detect if we need a dedicated Speech Audio Sequence (B-Roll overlays carrying A-Roll voice, or dynamic subtitle splits!)
        boolean useSeparateSpeechTrack = false;
        if (!muteAllAudio) {
            try {
                for (int i = 0; i < scenesArr.length(); i++) {
                    JSONObject sc = scenesArr.getJSONObject(i);
                    String vp = sc.optString("nativePath", "");
                    String ap = sc.optString("audioNativePath", "");
                    boolean hasMultiSubs = burnSubtitles && sc.optJSONArray("subtitles") != null && sc.optJSONArray("subtitles").length() > 1;
                    if ((!ap.isEmpty() && !ap.equals(vp)) || hasMultiSubs) {
                        useSeparateSpeechTrack = true;
                        break;
                    }
                }
            } catch (Exception ignored) {}
        }

        final List<EditedMediaItem> videoItems = new ArrayList<>();
        final List<EditedMediaItem> speechAudioItems = new ArrayList<>();
        final List<Bitmap> overlayBitmaps = new ArrayList<>();
        final List<File> tempSilenceFiles = new ArrayList<>();
        File silDir = new File(getContext().getCacheDir(), "editorlo_sil");
        if (!silDir.exists()) silDir.mkdirs();

        try {
            for (int i = 0; i < scenesArr.length(); i++) {
                JSONObject sc = scenesArr.getJSONObject(i);
                String nativePath = sc.optString("nativePath", "");
                if (nativePath.isEmpty()) continue;
                File srcFile = new File(nativePath);
                if (!srcFile.exists()) continue;

                boolean isImg = "image".equalsIgnoreCase(sc.optString("type", "video"));
                long startMs = Math.max(0L, Math.round(sc.optDouble("sourceStart", 0.0) * 1000.0));
                long durMs = Math.max(300L, Math.round(sc.optDouble("duration", 2.0) * 1000.0));
                long maxMs = Math.max(startMs + durMs, Math.round(sc.optDouble("mediaDuration", 10.0) * 1000.0));
                long endMs = Math.min(maxMs, startMs + durMs);
                if (endMs <= startMs + 200L) endMs = startMs + Math.max(300L, durMs);
                long actualDurMs = Math.max(300L, endMs - startMs);
                totalVideoMs += actualDurMs;

                boolean mute = muteAllAudio || sc.optBoolean("mute", false);
                float sceneZoom = (float) Math.max(1.0, Math.min(1.18, sc.optDouble("zoom", 1.0)));

                // Build subtitle slices for this scene (supports dynamic multi-cue subtitles!)
                List<long[]> subBounds = new ArrayList<>();
                List<String> subTexts = new ArrayList<>();
                List<String> subRoles = new ArrayList<>();

                JSONArray cuesArr = burnSubtitles ? sc.optJSONArray("subtitles") : null;
                if (cuesArr != null && cuesArr.length() > 0) {
                    long curOff = 0L;
                    for (int c = 0; c < cuesArr.length(); c++) {
                        JSONObject cue = cuesArr.optJSONObject(c);
                        if (cue == null) continue;
                        long cs = Math.max(curOff, Math.min(actualDurMs, Math.round(cue.optDouble("startMs", curOff))));
                        long ce = Math.max(cs, Math.min(actualDurMs, Math.round(cue.optDouble("endMs", actualDurMs))));
                        String ct = cue.optString("text", "").trim();
                        String cr = cue.optString("role", sc.optString("textRole", "emphasis_caption"));
                        if (ce - cs < 120L) continue;
                        if (cs - curOff >= 120L) {
                            subBounds.add(new long[]{curOff, cs});
                            subTexts.add("");
                            subRoles.add("emphasis_caption");
                        } else if (cs > curOff) {
                            cs = curOff;
                        }
                        subBounds.add(new long[]{cs, ce});
                        subTexts.add(ct);
                        subRoles.add(cr);
                        curOff = ce;
                    }
                    if (actualDurMs - curOff >= 120L) {
                        subBounds.add(new long[]{curOff, actualDurMs});
                        subTexts.add("");
                        subRoles.add("emphasis_caption");
                    } else if (!subBounds.isEmpty() && curOff < actualDurMs) {
                        subBounds.get(subBounds.size() - 1)[1] = actualDurMs;
                    }
                }
                if (subBounds.isEmpty()) {
                    subBounds.add(new long[]{0L, actualDurMs});
                    subTexts.add(burnSubtitles ? sc.optString("subtitle", "").trim() : "");
                    subRoles.add(sc.optString("textRole", "emphasis_caption"));
                }

                // Emit Video sub-items for each subtitle slice (zero audio stutter when useSeparateSpeechTrack is true!)
                for (int sb = 0; sb < subBounds.size(); sb++) {
                    long relS = subBounds.get(sb)[0];
                    long relE = subBounds.get(sb)[1];
                    long sliceDur = Math.max(120L, relE - relS);
                    long clipS = startMs + relS;
                    long clipE = Math.min(endMs, startMs + relE);
                    if (clipE <= clipS + 80L) clipE = clipS + 120L;

                    MediaItem.Builder miBuilder = new MediaItem.Builder().setUri(Uri.fromFile(srcFile));
                    if (!isImg) {
                        miBuilder.setClippingConfiguration(
                                new MediaItem.ClippingConfiguration.Builder()
                                        .setStartPositionMs(clipS)
                                        .setEndPositionMs(clipE)
                                        .build()
                        );
                    }

                    List<Effect> videoEffects = new ArrayList<>();
                    videoEffects.add(Presentation.createForWidthAndHeight(
                            outW, outH, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP));
                    if (sceneZoom > 1.005f) {
                        videoEffects.add(new ScaleAndRotateTransformation.Builder()
                                .setScale(sceneZoom, sceneZoom)
                                .build());
                    }
                    if (Math.abs(gradeContrast) > 0.01f) {
                        videoEffects.add(new Contrast(Math.max(-0.8f, Math.min(0.8f, gradeContrast))));
                    }
                    if (Math.abs(gradeLightness) > 0.5f || Math.abs(gradeSaturation) > 0.5f) {
                        videoEffects.add(new HslAdjustment.Builder()
                                .adjustLightness(Math.max(-80f, Math.min(80f, gradeLightness)))
                                .adjustSaturation(Math.max(-85f, Math.min(85f, gradeSaturation)))
                                .build());
                    }
                    if (Math.abs(gradeRed - 1.0f) > 0.01f || Math.abs(gradeGreen - 1.0f) > 0.01f || Math.abs(gradeBlue - 1.0f) > 0.01f) {
                        videoEffects.add(new RgbAdjustment.Builder()
                                .setRedScale(Math.max(0.5f, Math.min(1.5f, gradeRed)))
                                .setGreenScale(Math.max(0.5f, Math.min(1.5f, gradeGreen)))
                                .setBlueScale(Math.max(0.5f, Math.min(1.5f, gradeBlue)))
                                .build());
                    }

                    String cueText = subTexts.get(sb);
                    String cueRole = subRoles.get(sb);
                    if (!cueText.isEmpty()) {
                        Bitmap subBmp = renderSubtitleOverlayBitmap(outW / 2, outH / 2, cueText, cueRole, outW < outH);
                        if (subBmp != null) {
                            overlayBitmaps.add(subBmp);
                            videoEffects.add(new OverlayEffect(ImmutableList.<TextureOverlay>of(
                                    BitmapOverlay.createStaticBitmapOverlay(subBmp))));
                        }
                    }

                    EditedMediaItem.Builder emiBuilder = new EditedMediaItem.Builder(miBuilder.build());
                    if (isImg) {
                        emiBuilder.setDurationUs(sliceDur * 1000L);
                        emiBuilder.setFrameRate(30);
                    }
                    if (useSeparateSpeechTrack || mute) {
                        emiBuilder.setRemoveAudio(true);
                    }
                    emiBuilder.setEffects(new Effects(Collections.<AudioProcessor>emptyList(), videoEffects));
                    videoItems.add(emiBuilder.build());
                }

                // Build matching continuous Speech Audio item on Sequence 1 (preserves A-Roll speech across B-Roll cutaways!)
                if (useSeparateSpeechTrack) {
                    String audioPath = sc.optString("audioNativePath", nativePath);
                    File audioFile = (!audioPath.isEmpty()) ? new File(audioPath) : srcFile;
                    boolean audioIsImg = audioPath.equals(nativePath) && isImg;
                    if (!mute && !audioIsImg && audioFile.exists()) {
                        long aStartMs = Math.max(0L, Math.round(sc.optDouble("audioSourceStart", startMs / 1000.0) * 1000.0));
                        long aMaxMs = Math.max(aStartMs + actualDurMs, Math.round(sc.optDouble("audioMediaDuration", maxMs / 1000.0) * 1000.0));
                        long aEndMs = Math.min(aMaxMs, aStartMs + actualDurMs);
                        if (aEndMs <= aStartMs + 150L) aEndMs = aStartMs + actualDurMs;
                        MediaItem ami = new MediaItem.Builder()
                                .setUri(Uri.fromFile(audioFile))
                                .setClippingConfiguration(
                                        new MediaItem.ClippingConfiguration.Builder()
                                                .setStartPositionMs(aStartMs)
                                                .setEndPositionMs(aEndMs)
                                                .build()
                                )
                                .build();
                        speechAudioItems.add(new EditedMediaItem.Builder(ami).setRemoveVideo(true).build());
                    } else {
                        File silWav = new File(silDir, "sil_" + i + "_" + actualDurMs + ".wav");
                        writeSilenceWavFile(silWav, actualDurMs, 22050);
                        tempSilenceFiles.add(silWav);
                        MediaItem silMi = new MediaItem.Builder().setUri(Uri.fromFile(silWav)).build();
                        speechAudioItems.add(new EditedMediaItem.Builder(silMi).setRemoveVideo(true).build());
                    }
                }
            }
        } catch (Exception e) {
            recycleAll(overlayBitmaps);
            call.reject("Lỗi chuẩn bị timeline Media3: " + e.getMessage());
            return;
        }

        if (videoItems.isEmpty()) {
            recycleAll(overlayBitmaps);
            call.reject("Không tìm thấy file nguồn cục bộ cho các cảnh đã chọn.");
            return;
        }

        File outDir = new File(getContext().getCacheDir(), "editorlo_exports");
        if (!outDir.exists()) outDir.mkdirs();
        final String fileName = projectName + "_" + (System.currentTimeMillis() % 100000) + ".mp4";
        final File outFile = new File(outDir, fileName);
        if (outFile.exists()) outFile.delete();

        final long finalTotalVideoMs = totalVideoMs;
        final boolean hasSeparateSpeech = useSeparateSpeechTrack && !speechAudioItems.isEmpty();
        // Media3 Transformer MUST run on the Main Thread Looper!
        mainHandler.post(() -> {
            try {
                cancelActiveInternal();
                List<EditedMediaItemSequence> sequences = new ArrayList<>();
                sequences.add(new EditedMediaItemSequence(videoItems));

                // v3.3 Dedicated Speech Audio Sequence (keeps A-Roll voice 100% intact across B-Roll overlays & subtitle cues!)
                if (hasSeparateSpeech) {
                    sequences.add(new EditedMediaItemSequence(speechAudioItems));
                }

                // Parallel Master Audio Track (Auto-Ducked BGM + Peak-Aligned SFX mixed cleanly in hardware!)
                if (bgmSfxPath != null && !bgmSfxPath.isEmpty()) {
                    File bgmFile = new File(bgmSfxPath);
                    if (bgmFile.exists() && bgmFile.length() > 100L) {
                        MediaItem.Builder amiB = new MediaItem.Builder().setUri(Uri.fromFile(bgmFile));
                        if (finalTotalVideoMs > 400L) {
                            amiB.setClippingConfiguration(
                                    new MediaItem.ClippingConfiguration.Builder()
                                            .setStartPositionMs(0L)
                                            .setEndPositionMs(finalTotalVideoMs)
                                            .build()
                            );
                        }
                        EditedMediaItem bgmItem = new EditedMediaItem.Builder(amiB.build())
                                .setRemoveVideo(true)
                                .build();
                        sequences.add(new EditedMediaItemSequence(Collections.singletonList(bgmItem)));
                    }
                }

                Composition composition = new Composition.Builder(sequences)
                        .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                        .build();

                Transformer transformer = new Transformer.Builder(getContext())
                        .setVideoMimeType(MimeTypes.VIDEO_H264)
                        .setAudioMimeType(MimeTypes.AUDIO_AAC)
                        .addListener(new Transformer.Listener() {
                            @Override
                            public void onCompleted(Composition comp, ExportResult exportResult) {
                                stopPoller();
                                activeTransformer = null;
                                recycleAll(overlayBitmaps);
                                for (File sf : tempSilenceFiles) { try { sf.delete(); } catch (Exception ignored) {} }
                                ioExecutor.execute(() -> {
                                    String galleryUriStr = saveVideoToGallery(outFile, fileName);
                                    JSObject res = new JSObject();
                                    res.put("ok", true);
                                    res.put("fileName", fileName);
                                    res.put("filePath", outFile.getAbsolutePath());
                                    res.put("galleryUri", galleryUriStr);
                                    res.put("fileSize", outFile.length());
                                    res.put("engine", hasSeparateSpeech ? "AndroidX Media3 Multi-Track 1080p" : "AndroidX Media3 Hardware 1080p");
                                    call.resolve(res);
                                });
                            }

                            @Override
                            public void onError(Composition comp, ExportResult exportResult, ExportException exportException) {
                                stopPoller();
                                activeTransformer = null;
                                recycleAll(overlayBitmaps);
                                for (File sf : tempSilenceFiles) { try { sf.delete(); } catch (Exception ignored) {} }
                                call.reject("Media3 Export lỗi: " + exportException.getMessage());
                            }
                        })
                        .build();

                activeTransformer = transformer;
                transformer.start(composition, outFile.getAbsolutePath());

                final ProgressHolder holder = new ProgressHolder();
                activeProgressPoller = new Runnable() {
                    @Override
                    public void run() {
                        if (activeTransformer == null) return;
                        int state = activeTransformer.getProgress(holder);
                        if (state == Transformer.PROGRESS_STATE_AVAILABLE) {
                            JSObject ev = new JSObject();
                            ev.put("progress", holder.progress);
                            notifyListeners("exportProgress", ev);
                        }
                        mainHandler.postDelayed(this, 220);
                    }
                };
                mainHandler.postDelayed(activeProgressPoller, 220);
            } catch (Exception e) {
                stopPoller();
                activeTransformer = null;
                recycleAll(overlayBitmaps);
                for (File sf : tempSilenceFiles) { try { sf.delete(); } catch (Exception ignored) {} }
                call.reject("Không khởi chạy được bộ xuất phần cứng Media3: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void cancelExport(PluginCall call) {
        mainHandler.post(() -> {
            cancelActiveInternal();
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void shareVideoUri(PluginCall call) {
        String uriStr = call.getString("uri", "");
        String title = call.getString("title", "Mở trong CapCut");
        if (uriStr.isEmpty()) {
            call.reject("Thiếu đường dẫn video.");
            return;
        }
        try {
            Uri uri = Uri.parse(uriStr);
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("video/mp4");
            sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(sendIntent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Không mở được bảng chia sẻ: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openCapCut(PluginCall call) {
        String[] pkgs = new String[]{"com.lemon.lvoverseas", "com.lemon.lv"};
        for (String pkg : pkgs) {
            Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launch);
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("package", pkg);
                call.resolve(r);
                return;
            }
        }
        JSObject r = new JSObject();
        r.put("ok", false);
        r.put("error", "Chưa tìm thấy ứng dụng CapCut trên điện thoại.");
        call.resolve(r);
    }

    private void cancelActiveInternal() {
        stopPoller();
        if (activeTransformer != null) {
            try { activeTransformer.cancel(); } catch (Exception ignored) {}
            activeTransformer = null;
        }
    }

    private void stopPoller() {
        if (activeProgressPoller != null) {
            mainHandler.removeCallbacks(activeProgressPoller);
            activeProgressPoller = null;
        }
    }

    private void recycleAll(List<Bitmap> list) {
        for (Bitmap b : list) {
            if (b != null && !b.isRecycled()) {
                try { b.recycle(); } catch (Exception ignored) {}
            }
        }
        list.clear();
    }

    private Bitmap renderSubtitleOverlayBitmap(int w, int h, String text, String role, boolean isPortrait) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        c.drawColor(Color.TRANSPARENT);

        boolean isBig = "hook_title".equals(role) || "chapter_title".equals(role) || "price_highlight".equals(role);
        float textSize = isPortrait ? (isBig ? w * 0.068f : w * 0.052f) : (isBig ? h * 0.085f : h * 0.064f);

        Paint txtP = new Paint(Paint.ANTI_ALIAS_FLAG);
        txtP.setTextSize(textSize);
        txtP.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        txtP.setTextAlign(Paint.Align.CENTER);
        txtP.setColor(isBig ? Color.parseColor("#FDE047") : Color.WHITE);

        // Word-wrap into max 2 clean lines inside 84% width
        float maxLineW = w * 0.84f;
        List<String> lines = new ArrayList<>();
        String[] words = text.split("\\s+");
        StringBuilder cur = new StringBuilder();
        for (String wd : words) {
            String test = cur.length() == 0 ? wd : cur + " " + wd;
            if (txtP.measureText(test) <= maxLineW) {
                cur.setLength(0);
                cur.append(test);
            } else {
                if (cur.length() > 0) lines.add(cur.toString());
                cur.setLength(0);
                cur.append(wd);
            }
        }
        if (cur.length() > 0) lines.add(cur.toString());
        if (lines.size() > 3) lines = lines.subList(0, 3);

        float lineH = textSize * 1.28f;
        float blockH = lines.size() * lineH;
        float maxMeasured = 0f;
        for (String ln : lines) maxMeasured = Math.max(maxMeasured, txtP.measureText(ln));

        // Safe-Zone positioning: 9:16 sits above TikTok/Reels bottom 30% UI; 16:9 sits cleanly near bottom
        float centerY = isBig
                ? (isPortrait ? h * 0.24f : h * 0.22f)
                : (isPortrait ? h * 0.67f : h * 0.84f);

        float padX = textSize * 0.55f;
        float padY = textSize * 0.32f;
        RectF pill = new RectF(
                (w - maxMeasured) / 2f - padX,
                centerY - blockH / 2f - padY,
                (w + maxMeasured) / 2f + padX,
                centerY + blockH / 2f + padY
        );
        Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgP.setColor(Color.argb(188, 9, 11, 16));
        c.drawRoundRect(pill, textSize * 0.35f, textSize * 0.35f, bgP);

        Paint strokeP = new Paint(txtP);
        strokeP.setStyle(Paint.Style.STROKE);
        strokeP.setStrokeWidth(Math.max(3f, textSize * 0.11f));
        strokeP.setColor(Color.BLACK);

        Paint.FontMetrics fm = txtP.getFontMetrics();
        float baseOffset = -(fm.ascent + fm.descent) / 2f;
        for (int i = 0; i < lines.size(); i++) {
            float y = (centerY - blockH / 2f) + (i + 0.5f) * lineH + baseOffset;
            c.drawText(lines.get(i), w / 2f, y, strokeP);
            c.drawText(lines.get(i), w / 2f, y, txtP);
        }
        return bmp;
    }

    private String saveVideoToGallery(File srcFile, String displayName) {
        try {
            ContentResolver resolver = getContext().getContentResolver();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Video.Media.DISPLAY_NAME, displayName);
                cv.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                cv.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/EditorLo");
                cv.put(MediaStore.Video.Media.IS_PENDING, 1);
                Uri itemUri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, cv);
                if (itemUri != null) {
                    try (OutputStream os = resolver.openOutputStream(itemUri);
                         InputStream is = new FileInputStream(srcFile)) {
                        if (os != null) {
                            byte[] buf = new byte[131072];
                            int len;
                            while ((len = is.read(buf)) > 0) os.write(buf, 0, len);
                        }
                    }
                    cv.clear();
                    cv.put(MediaStore.Video.Media.IS_PENDING, 0);
                    resolver.update(itemUri, cv, null, null);
                    return itemUri.toString();
                }
            }
        } catch (Exception ignored) {}
        return Uri.fromFile(srcFile).toString();
    }

    private String queryDisplayName(Uri uri) {
        String fallback = "clip_" + (System.currentTimeMillis() % 10000) + ".mp4";
        try (Cursor cursor = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String n = cursor.getString(idx);
                    if (n != null && !n.trim().isEmpty()) return n.trim();
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    private void copyUriToFile(Uri uri, File dst) throws Exception {
        try (InputStream is = getContext().getContentResolver().openInputStream(uri);
             OutputStream os = new FileOutputStream(dst)) {
            if (is == null) throw new IllegalStateException("Cannot open input stream");
            byte[] buf = new byte[131072];
            int len;
            while ((len = is.read(buf)) > 0) os.write(buf, 0, len);
        }
    }

    private Bitmap extractExactScaledFrame(MediaMetadataRetriever mmr, long timeUs, int reqW, int reqH) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                Bitmap b = mmr.getScaledFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST, reqW, reqH);
                if (b != null) return b;
                Bitmap bs = mmr.getScaledFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, reqW, reqH);
                if (bs != null) return bs;
            }
            Bitmap full = mmr.getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST);
            if (full == null) full = mmr.getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (full == null) return null;
            Bitmap scaled = Bitmap.createScaledBitmap(full, reqW, reqH, true);
            if (scaled != full) full.recycle();
            return scaled;
        } catch (Exception e) {
            return null;
        }
    }

    private Bitmap extractScaledFrame(MediaMetadataRetriever mmr, long timeUs, int reqW, int reqH) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                Bitmap b = mmr.getScaledFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, reqW, reqH);
                if (b != null) return b;
            }
            Bitmap full = mmr.getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (full == null) return null;
            Bitmap scaled = Bitmap.createScaledBitmap(full, reqW, reqH, true);
            if (scaled != full) full.recycle();
            return scaled;
        } catch (Exception e) {
            return null;
        }
    }

    private String bitmapToJpegDataUrl(Bitmap bmp, int quality) {
        if (bmp == null) return "";
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos);
        return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
    }

    private short[] decodeAudioTo12kMono(String filePath, double maxSec) {
        final int targetSr = 12000;
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(filePath);
            int audioTrack = -1;
            MediaFormat format = null;
            for (int t = 0; t < extractor.getTrackCount(); t++) {
                MediaFormat f = extractor.getTrackFormat(t);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    audioTrack = t;
                    format = f;
                    break;
                }
            }
            if (audioTrack < 0 || format == null) return null;
            extractor.selectTrack(audioTrack);

            String mime = format.getString(MediaFormat.KEY_MIME);
            int srcSr = format.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? format.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
            int channels = format.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
            if (srcSr <= 0) srcSr = 44100;
            if (channels <= 0) channels = 1;

            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(format, null, null, 0);
            codec.start();

            long maxUs = (long) (Math.max(1.0, maxSec) * 1_000_000L);
            int maxTargetSamples = (int) Math.ceil(maxSec * targetSr) + 256;
            short[] out = new short[Math.min(maxTargetSamples, targetSr * 120)];
            int outCount = 0;
            double ratio = (double) srcSr / (double) targetSr;
            double fracPos = 0.0;

            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inputDone = false;
            boolean outputDone = false;
            long wallStart = System.currentTimeMillis();

            while (!outputDone && outCount < out.length && (System.currentTimeMillis() - wallStart) < 12000L) {
                if (!inputDone) {
                    int inIdx = codec.dequeueInputBuffer(8000L);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        if (inBuf != null) {
                            int sz = extractor.readSampleData(inBuf, 0);
                            long pts = extractor.getSampleTime();
                            if (sz < 0 || pts > maxUs) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inputDone = true;
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sz, pts, 0);
                                extractor.advance();
                            }
                        }
                    }
                }

                int outIdx = codec.dequeueOutputBuffer(info, 8000L);
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFmt = codec.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        srcSr = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                        ratio = (double) srcSr / (double) targetSr;
                    }
                    if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        channels = Math.max(1, outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset);
                        outBuf.limit(info.offset + info.size);
                        byte[] raw = new byte[info.size];
                        outBuf.get(raw);
                        int frames = raw.length / (2 * channels);
                        ByteBuffer le = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN);
                        while (fracPos < frames && outCount < out.length) {
                            int fIdx = (int) fracPos;
                            int sum = 0;
                            int byteBase = fIdx * channels * 2;
                            for (int ch = 0; ch < channels; ch++) {
                                if (byteBase + ch * 2 + 1 < raw.length) {
                                    sum += le.getShort(byteBase + ch * 2);
                                }
                            }
                            out[outCount++] = (short) (sum / channels);
                            fracPos += ratio;
                        }
                        fracPos -= frames;
                        if (fracPos < 0.0) fracPos = 0.0;
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        outputDone = true;
                    }
                }
            }
            return outCount > 0 ? Arrays.copyOf(out, outCount) : null;
        } catch (Exception e) {
            return null;
        } finally {
            if (codec != null) {
                try { codec.stop(); } catch (Exception ignored) {}
                try { codec.release(); } catch (Exception ignored) {}
            }
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    private byte[] encodePcm16ToWavBytes(short[] pcm, int sampleRate) {
        int dataBytes = pcm.length * 2;
        ByteBuffer buf = ByteBuffer.allocate(44 + dataBytes).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(36 + dataBytes);
        buf.put("WAVE".getBytes(StandardCharsets.US_ASCII));
        buf.put("fmt ".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(16);
        buf.putShort((short) 1);
        buf.putShort((short) 1);
        buf.putInt(sampleRate);
        buf.putInt(sampleRate * 2);
        buf.putShort((short) 2);
        buf.putShort((short) 16);
        buf.put("data".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(dataBytes);
        for (short s : pcm) buf.putShort(s);
        return buf.array();
    }

    private void writeSilenceWavFile(File outFile, long durMs, int sampleRate) throws Exception {
        int numSamples = Math.max(120, (int) Math.round((Math.max(100L, durMs) / 1000.0) * sampleRate));
        short[] zeros = new short[numSamples];
        byte[] wav = encodePcm16ToWavBytes(zeros, sampleRate);
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(wav);
        }
    }

    private Bitmap renderProxyLabelBitmap(int w, int h, String label) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        c.drawColor(Color.TRANSPARENT);
        String txt = label.length() > 30 ? label.substring(0, 30) : label;
        Paint txtP = new Paint(Paint.ANTI_ALIAS_FLAG);
        txtP.setColor(Color.WHITE);
        txtP.setTextSize(Math.max(14f, Math.min(w, h) * 0.045f));
        txtP.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        float tw = txtP.measureText(txt);
        Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgP.setColor(Color.argb(190, 9, 11, 16));
        c.drawRoundRect(new RectF(8f, 8f, tw + 24f, 40f), 8f, 8f, bgP);
        c.drawText(txt, 16f, 30f, txtP);
        return bmp;
    }

    private JSONObject uploadFileResumableToGemini(File file, String mimeType, String apiKey) throws Exception {
        long fileLen = file.length();
        // Step 1: Start resumable upload session
        URL startUrl = new URL("https://generativelanguage.googleapis.com/upload/v1beta/files?key=" + apiKey);
        HttpURLConnection startConn = (HttpURLConnection) startUrl.openConnection();
        String uploadUrl = "";
        try {
            startConn.setRequestMethod("POST");
            startConn.setDoOutput(true);
            startConn.setConnectTimeout(15000);
            startConn.setReadTimeout(25000);
            startConn.setRequestProperty("X-Goog-Upload-Protocol", "resumable");
            startConn.setRequestProperty("X-Goog-Upload-Command", "start");
            startConn.setRequestProperty("X-Goog-Upload-Header-Content-Length", String.valueOf(fileLen));
            startConn.setRequestProperty("X-Goog-Upload-Header-Content-Type", mimeType);
            startConn.setRequestProperty("Content-Type", "application/json");
            byte[] meta = "{\"file\":{\"display_name\":\"editorlo_proxy_360p.mp4\"}}".getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = startConn.getOutputStream()) {
                os.write(meta);
            }
            int code = startConn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Gemini File start HTTP " + code);
            }
            uploadUrl = startConn.getHeaderField("X-Goog-Upload-URL");
            if (uploadUrl == null || uploadUrl.isEmpty()) {
                uploadUrl = startConn.getHeaderField("x-goog-upload-url");
            }
        } finally {
            startConn.disconnect();
        }
        if (uploadUrl == null || uploadUrl.isEmpty()) {
            throw new IllegalStateException("Missing X-Goog-Upload-URL");
        }

        // Step 2: Stream file bytes directly from disk (zero RAM spike!)
        HttpURLConnection upConn = (HttpURLConnection) new URL(uploadUrl).openConnection();
        try {
            upConn.setRequestMethod("POST");
            upConn.setDoOutput(true);
            upConn.setFixedLengthStreamingMode(fileLen);
            upConn.setConnectTimeout(20000);
            upConn.setReadTimeout(90000);
            upConn.setRequestProperty("X-Goog-Upload-Offset", "0");
            upConn.setRequestProperty("X-Goog-Upload-Command", "upload, finalize");
            upConn.setRequestProperty("Content-Type", mimeType);
            try (OutputStream os = upConn.getOutputStream();
                 FileInputStream fis = new FileInputStream(file)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = fis.read(buf)) > 0) os.write(buf, 0, n);
            }
            int code = upConn.getResponseCode();
            String body = readStreamText(code >= 200 && code < 300 ? upConn.getInputStream() : upConn.getErrorStream());
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Gemini File upload HTTP " + code + ": " + body);
            }
            JSONObject root = new JSONObject(body);
            return root.has("file") ? root.getJSONObject("file") : root;
        } finally {
            upConn.disconnect();
        }
    }

    private boolean pollGeminiFileActive(String fileName, String apiKey, long timeoutMs) {
        String cleanName = fileName.startsWith("files/") ? fileName : ("files/" + fileName);
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://generativelanguage.googleapis.com/v1beta/" + cleanName + "?key=" + apiKey);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(10000);
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    String body = readStreamText(conn.getInputStream());
                    JSONObject obj = new JSONObject(body);
                    String state = obj.optString("state", "");
                    if ("ACTIVE".equalsIgnoreCase(state)) return true;
                    if ("FAILED".equalsIgnoreCase(state)) return false;
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
            try { Thread.sleep(1400L); } catch (InterruptedException ie) { break; }
        }
        return false;
    }

    private String readStreamText(InputStream is) {
        if (is == null) return "";
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String ln;
            while ((ln = br.readLine()) != null) sb.append(ln);
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
