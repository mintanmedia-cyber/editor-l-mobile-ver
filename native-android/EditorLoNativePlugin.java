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
import androidx.media3.effect.Presentation;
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

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
        ret.put("engine", "AndroidX Media3 Hardware Transformer");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("supports1080p", true);
        ret.put("supportsHdrToneMap", true);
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
    public void buildContactSheet(PluginCall call) {
        JSArray pathsArr = call.getArray("clips");
        if (pathsArr == null || pathsArr.length() == 0) {
            JSObject r = new JSObject();
            r.put("dataUrl", "");
            call.resolve(r);
            return;
        }

        ioExecutor.execute(() -> {
            try {
                List<Bitmap> tiles = new ArrayList<>();
                List<String> labels = new ArrayList<>();
                int clipCount = Math.min(10, pathsArr.length());
                int perClip = clipCount <= 4 ? 3 : (clipCount <= 7 ? 2 : 1);

                for (int i = 0; i < clipCount; i++) {
                    JSONObject obj = pathsArr.getJSONObject(i);
                    String path = obj.optString("nativePath", "");
                    String name = obj.optString("name", "clip_" + (i + 1));
                    double durSec = obj.optDouble("duration", 4.0);
                    if (path.isEmpty() || !new File(path).exists()) continue;

                    MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                    try {
                        mmr.setDataSource(path);
                        double[] fracs = perClip == 3 ? new double[]{0.20, 0.52, 0.82}
                                : (perClip == 2 ? new double[]{0.25, 0.75} : new double[]{0.35});
                        for (double fr : fracs) {
                            if (tiles.size() >= 16) break;
                            long tUs = (long) (Math.max(0.1, durSec * fr) * 1_000_000L);
                            Bitmap bm = extractScaledFrame(mmr, tUs, 288, 162);
                            if (bm != null) {
                                tiles.add(bm);
                                labels.add("#" + (i + 1) + " " + name + " @" + String.format("%.1fs", durSec * fr));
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
                    call.resolve(r);
                    return;
                }

                int cols = Math.min(4, Math.max(1, (int) Math.ceil(Math.sqrt(tiles.size()))));
                int rows = (int) Math.ceil((double) tiles.size() / cols);
                int tw = 288, th = 162;
                Bitmap sheet = Bitmap.createBitmap(cols * tw, rows * th, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(sheet);
                canvas.drawColor(Color.parseColor("#090c12"));

                Paint bgP = new Paint(Paint.ANTI_ALIAS_FLAG);
                bgP.setColor(Color.argb(190, 0, 0, 0));
                Paint txtP = new Paint(Paint.ANTI_ALIAS_FLAG);
                txtP.setColor(Color.WHITE);
                txtP.setTextSize(13f);
                txtP.setTypeface(Typeface.DEFAULT_BOLD);

                for (int idx = 0; idx < tiles.size(); idx++) {
                    int col = idx % cols;
                    int row = idx / cols;
                    int x = col * tw;
                    int y = row * th;
                    Bitmap bm = tiles.get(idx);
                    canvas.drawBitmap(bm, null, new RectF(x, y, x + tw, y + th), null);
                    bm.recycle();
                    canvas.drawRect(x, y + th - 22, x + tw, y + th, bgP);
                    String lbl = labels.get(idx);
                    if (lbl.length() > 38) lbl = lbl.substring(0, 38);
                    canvas.drawText(lbl, x + 6, y + th - 7, txtP);
                }

                String url = bitmapToJpegDataUrl(sheet, 82);
                sheet.recycle();
                JSObject r = new JSObject();
                r.put("dataUrl", url);
                call.resolve(r);
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("dataUrl", "");
                call.resolve(r);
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

        final List<EditedMediaItem> editedItems = new ArrayList<>();
        final List<Bitmap> overlayBitmaps = new ArrayList<>();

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

                boolean mute = sc.optBoolean("mute", false);
                String subtitle = burnSubtitles ? sc.optString("subtitle", "").trim() : "";
                String textRole = sc.optString("textRole", "emphasis_caption");

                MediaItem.Builder miBuilder = new MediaItem.Builder().setUri(Uri.fromFile(srcFile));
                if (!isImg) {
                    miBuilder.setClippingConfiguration(
                            new MediaItem.ClippingConfiguration.Builder()
                                    .setStartPositionMs(startMs)
                                    .setEndPositionMs(endMs)
                                    .build()
                    );
                }

                List<Effect> videoEffects = new ArrayList<>();
                videoEffects.add(Presentation.createForWidthAndHeight(
                        outW, outH, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP));

                if (!subtitle.isEmpty()) {
                    Bitmap subBmp = renderSubtitleOverlayBitmap(outW / 2, outH / 2, subtitle, textRole, outW < outH);
                    if (subBmp != null) {
                        overlayBitmaps.add(subBmp);
                        ImmutableList<TextureOverlay> overlays = ImmutableList.<TextureOverlay>of(
                                BitmapOverlay.createStaticBitmapOverlay(subBmp));
                        videoEffects.add(new OverlayEffect(overlays));
                    }
                }

                EditedMediaItem.Builder emiBuilder = new EditedMediaItem.Builder(miBuilder.build());
                if (isImg) {
                    emiBuilder.setDurationUs(durMs * 1000L);
                    emiBuilder.setFrameRate(30);
                }
                if (mute) {
                    emiBuilder.setRemoveAudio(true);
                }
                emiBuilder.setEffects(new Effects(Collections.<AudioProcessor>emptyList(), videoEffects));
                editedItems.add(emiBuilder.build());
            }
        } catch (Exception e) {
            recycleAll(overlayBitmaps);
            call.reject("Lỗi chuẩn bị timeline Media3: " + e.getMessage());
            return;
        }

        if (editedItems.isEmpty()) {
            recycleAll(overlayBitmaps);
            call.reject("Không tìm thấy file nguồn cục bộ cho các cảnh đã chọn.");
            return;
        }

        File outDir = new File(getContext().getCacheDir(), "editorlo_exports");
        if (!outDir.exists()) outDir.mkdirs();
        final String fileName = projectName + "_" + (System.currentTimeMillis() % 100000) + ".mp4";
        final File outFile = new File(outDir, fileName);
        if (outFile.exists()) outFile.delete();

        // Media3 Transformer MUST run on the Main Thread Looper!
        mainHandler.post(() -> {
            try {
                cancelActiveInternal();
                EditedMediaItemSequence sequence = new EditedMediaItemSequence(editedItems);
                Composition composition = new Composition.Builder(Collections.singletonList(sequence))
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
                                ioExecutor.execute(() -> {
                                    String galleryUriStr = saveVideoToGallery(outFile, fileName);
                                    JSObject res = new JSObject();
                                    res.put("ok", true);
                                    res.put("fileName", fileName);
                                    res.put("filePath", outFile.getAbsolutePath());
                                    res.put("galleryUri", galleryUriStr);
                                    res.put("fileSize", outFile.length());
                                    res.put("engine", "AndroidX Media3 Hardware 1080p");
                                    call.resolve(res);
                                });
                            }

                            @Override
                            public void onError(Composition comp, ExportResult exportResult, ExportException exportException) {
                                stopPoller();
                                activeTransformer = null;
                                recycleAll(overlayBitmaps);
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
}
