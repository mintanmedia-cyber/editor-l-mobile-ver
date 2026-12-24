(function (global) {
  'use strict';
  const EditorLo = (global.EditorLo = global.EditorLo || {});

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID().toUpperCase();
    return 'XXXXXXXX-XXXX-4XXX-YXXX-XXXXXXXXXXXX'.replace(/[XY]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'X' ? r : (r & 0x3) | 0x8).toString(16).toUpperCase();
    });
  }
  function toUs(sec) { const n = Number(sec); return Number.isFinite(n) && n > 0 ? Math.round(n * 1000000) : 0; }
  function hexToRgb01(hex) {
    const h = String(hex || '#FFFFFF').replace('#', '');
    if (h.length !== 6) return [1, 1, 1];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  function b64ToBytes(b64) {
    const bin = atob(b64 || '');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function formatSrtTime(sec) {
    const msTotal = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(msTotal / 3600000), m = Math.floor((msTotal % 3600000) / 60000), s = Math.floor((msTotal % 60000) / 1000), ms = msTotal % 1000;
    const p = (v, n = 2) => String(v).padStart(n, '0');
    return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
  }
  function buildMasterSrt(scenes, captionMode) {
    const lines = [];
    let i = 1;
    for (const sc of scenes) {
      const txt = (sc.subtitle || '').trim();
      if (!txt) continue;
      if (String(captionMode || '').startsWith('2word') && EditorLo.DirectorEngine) {
        for (const ch of EditorLo.DirectorEngine.chunkCaption2Words(txt, sc.start, sc.duration)) {
          lines.push(String(i++), `${formatSrtTime(ch.start)} --> ${formatSrtTime(ch.end)}`, ch.text, '');
        }
      } else {
        lines.push(String(i++), `${formatSrtTime(sc.start)} --> ${formatSrtTime(sc.start + sc.duration)}`, txt, '');
      }
    }
    return lines.join('\r\n');
  }
  function resolveMediaPath(mediaItem, baseDir) {
    if (!mediaItem) return '';
    const cleanBase = (baseDir || '').trim().replace(/[/\\]+$/, '');
    if (!cleanBase) return `##_MEDIA_DIR_##\\${mediaItem.name || 'clip.mp4'}`;
    const sep = cleanBase.includes('\\') || /^[A-Za-z]:/.test(cleanBase) ? '\\' : '/';
    return `${cleanBase}${sep}${mediaItem.name}`;
  }

  function buildCapCutDraft(state) {
    const tpl = EditorLo.CAPCUT_TEMPLATE || {
      version: 360000, new_version: '193.0.0', app_version: '9.8.0',
      materials_keys: ['audios', 'audio_fades', 'canvases', 'effects', 'speeds', 'texts', 'transitions', 'videos'],
      base_config: {}, meta_skeleton: {}, companion_text: {}, draft_extra_b64: '', extra_fields: {}
    };

    const draftId = state.draftId || uuid();
    const timelineId = uuid();
    const projectName = (state.projectName || 'EditorLo_Project').trim();
    const aspect = state.aspect || '16:9';
    const canvasW = aspect === '9:16' ? 1080 : (aspect === '1:1' ? 1080 : 1920);
    const canvasH = aspect === '9:16' ? 1920 : (aspect === '1:1' ? 1080 : 1080);
    const fps = 30.0;
    const grade = state.colorGrade || {};
    const pack = EditorLo.ThemePacks.getPack(state.themePackId === 'auto' ? 'review' : state.themePackId);
    const scenes = (state.scenes || []).slice().sort((a, b) => a.start - b.start);
    const totalDurSec = scenes.reduce((m, s) => Math.max(m, s.start + s.duration), 0);
    const totalDurUs = toUs(totalDurSec);

    // Populate ALL 56 real CapCut materials keys from Sample_Draft
    const materials = {};
    for (const k of tpl.materials_keys) materials[k] = [];
    ['audios', 'audio_fades', 'canvases', 'effects', 'speeds', 'texts', 'transitions', 'videos'].forEach((k) => { if (!materials[k]) materials[k] = []; });

    const resourceFiles = [];
    const hasColorGrade = EditorLo.ColorLutEngine && EditorLo.ColorLutEngine.isGradeActive(grade);
    let lutRelPath = '', lutDisplayName = '';
    if (hasColorGrade) {
      if (grade.customLut && grade.customLut.rawText) {
        const safeLutName = grade.customLut.fileName.replace(/[^A-Za-z0-9_.\-]/g, '_');
        lutRelPath = `Resources/${safeLutName}`;
        lutDisplayName = grade.customLut.title || safeLutName;
        resourceFiles.push({ relPath: lutRelPath, content: grade.customLut.rawText });
      } else {
        lutRelPath = `Resources/EditorLo_${grade.presetId || 'Custom'}.cube`;
        lutDisplayName = `EditorLo_${grade.presetId || 'Custom'}`;
        resourceFiles.push({ relPath: lutRelPath, content: EditorLo.ColorLutEngine.generateCubeFromGrade(grade, 17) });
      }
    }

    function createClipAdjustEffects() {
      const refs = [];
      if (!hasColorGrade) return refs;
      const specs = [
        { type: 'brightness', val: (Number(grade.brightness) || 0) / 100 },
        { type: 'contrast', val: (Number(grade.contrast) || 0) / 100 },
        { type: 'saturation', val: (Number(grade.saturation) || 0) / 100 },
        { type: 'temperature', val: (Number(grade.temperature) || 0) / 100 },
        { type: 'highlight', val: (Number(grade.highlights) || 0) / 100 },
        { type: 'shadow', val: (Number(grade.shadows) || 0) / 100 },
        { type: 'vignette', val: (Number(grade.vignette) || 0) / 100 }
      ];
      for (const sp of specs) {
        if (Math.abs(sp.val) < 0.005) continue;
        const eid = uuid();
        materials.effects.push({ id: eid, name: sp.type, type: sp.type, value: Number(sp.val.toFixed(3)), category_id: 'adjust', category_name: 'adjust', enable_skin_tone_correction: false, path: '', resource_id: '', source_platform: 0 });
        refs.push(eid);
      }
      if (lutRelPath) {
        const lid = uuid();
        materials.effects.push({ id: lid, name: lutDisplayName, type: 'lut', value: Number(((grade.lutStrength ?? 100) / 100).toFixed(2)), category_id: 'lut', category_name: 'lut', path: `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/${lutRelPath}`, resource_id: lid, source_platform: 0 });
        refs.push(lid);
      }
      return refs;
    }

    const v1Segments = [], a1SfxSegments = [], a2BgmSegments = [], t1SubtitleSegments = [], synthesizedSfxCache = {};
    const draftMaterialsList = [];

    scenes.forEach((sc, idx) => {
      const targetStartUs = toUs(sc.start), targetDurUs = Math.max(250000, toUs(sc.duration)), srcStartUs = toUs(sc.sourceStart || 0);
      const media = (state.media || []).find((m) => m.id === sc.mediaId) || state.media[0];
      const matId = uuid(), speedId = uuid(), canvasId = uuid(), fadeId = uuid();
      const isImage = media && media.type === 'image';
      const resolvedPath = resolveMediaPath(media, state.windowsBaseDir);

      materials.videos.push({
        id: matId, type: isImage ? 'photo' : 'video', material_name: media ? media.name : `clip_${idx + 1}.mp4`,
        path: resolvedPath, width: (media && media.width) || canvasW, height: (media && media.height) || canvasH,
        duration: Math.max(targetDurUs + srcStartUs, toUs((media && media.duration) || sc.duration)),
        crop: { lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1, upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0 },
        has_audio: !isImage, check_flag: 63487
      });
      draftMaterialsList.push({
        ai_group_type: '', create_time: Math.floor(Date.now() / 1000), duration: toUs((media && media.duration) || sc.duration),
        extra_info: media ? media.name : `clip_${idx + 1}.mp4`, file_Path: resolvedPath,
        height: (media && media.height) || canvasH, id: matId, import_time: Math.floor(Date.now() / 1000),
        import_time_ms: Date.now() * 1000, item_source: 1, md5: '', metetype: isImage ? 'photo' : 'video',
        roughcut_time_range: { duration: -1, start: -1 }, sub_time_range: { duration: -1, start: -1 }, type: 0,
        width: (media && media.width) || canvasW
      });

      materials.speeds.push({ id: speedId, type: 'speed', mode: 0, speed: 1.0, curve_speed: null });
      materials.canvases.push({ id: canvasId, type: 'canvas_color', color: '#000000', blur: 0.0 });
      materials.audio_fades.push({ id: fadeId, type: 'audio_fade', fade_type: 0, fade_in_duration: 30000, fade_out_duration: 30000 });

      const extraRefs = [speedId, canvasId, fadeId, ...createClipAdjustEffects()];
      if (sc.transition && sc.transition !== 'none' && idx < scenes.length - 1) {
        const trId = uuid();
        materials.transitions.push({ id: trId, name: sc.transition, type: 'transition', duration: 400000, is_overlap: false, effect_id: '' });
        extraRefs.push(trId);
      }

      const scaleVal = Number(sc.zoom) || 1.0;
      v1Segments.push({
        id: uuid(), material_id: matId, source_timerange: { start: srcStartUs, duration: targetDurUs }, target_timerange: { start: targetStartUs, duration: targetDurUs },
        extra_material_refs: extraRefs, clip: { alpha: 1.0, flip: { horizontal: false, vertical: false }, rotation: 0.0, scale: { x: scaleVal, y: scaleVal }, transform: { x: 0.0, y: 0.0 } },
        volume: 1.0, last_nonzero_volume: 1.0, visible: true, speed: 1.0, reverse: false, enable_adjust: true, enable_lut: true
      });

      if (state.sfxMode !== 'none' && state.enableSfx && sc.sfx && sc.sfx !== 'none' && EditorLo.AudioEngine) {
        if (!synthesizedSfxCache[sc.sfx]) {
          const sfxBuilt = EditorLo.AudioEngine.synthesizeSfxSamples(sc.sfx);
          const rel = `Resources/sfx_${sc.sfx}.wav`;
          resourceFiles.push({ relPath: rel, content: sfxBuilt.wavBytes });
          synthesizedSfxCache[sc.sfx] = { rel, durationUs: toUs(sfxBuilt.duration) };
        }
        const info = synthesizedSfxCache[sc.sfx], sfxMatId = uuid();
        materials.audios.push({ id: sfxMatId, type: 'sound', name: `sfx_${sc.sfx}.wav`, path: `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/${info.rel}`, duration: info.durationUs, category_name: 'sound' });
        a1SfxSegments.push({ id: uuid(), material_id: sfxMatId, source_timerange: { start: 0, duration: info.durationUs }, target_timerange: { start: targetStartUs, duration: Math.min(info.durationUs, targetDurUs) }, extra_material_refs: [], volume: 0.38, visible: true });
      }

      const subText = (sc.subtitle || '').trim();
      if (subText) {
        const roleSpec = (pack.roles && pack.roles[sc.textRole]) || EditorLo.ThemePacks.REVIEW_ROLES.emphasis_caption;
        const rgb = hexToRgb01(roleSpec.color);
        const baseY = typeof sc.yPos === 'number' ? sc.yPos : roleSpec.y;
        const yPos = aspect === '9:16' && state.safeZone916 ? Math.max(-0.48, baseY) : baseY;
        const chunks = state.String(captionMode || '').startsWith('2word') && EditorLo.DirectorEngine
          ? EditorLo.DirectorEngine.chunkCaption2Words(subText, sc.start, sc.duration)
          : [{ start: sc.start, end: sc.start + sc.duration, text: subText }];
        for (const ch of chunks) {
          const textId = uuid();
          materials.texts.push({
            id: textId, type: 'subtitle',
            content: JSON.stringify({
              styles: [{ fill: { alpha: 1.0, content: { render_type: 'solid', solid: { alpha: 1.0, color: rgb } } }, strokes: [{ content: { solid: { color: [0.0, 0.0, 0.0] } }, width: 0.09 }], font: { id: '', path: '' }, size: aspect === '9:16' ? Math.max(8.5, roleSpec.size * 0.95) : roleSpec.size, bold: true, range: [0, ch.text.length] }],
              text: ch.text
            }),
            alignment: 1, global_alpha: 1.0, background_alpha: state.textContrast === 'high_box' ? 0.84 : (roleSpec.bgPill ? 0.55 : 0.0), background_color: '#000000', check_flag: 7
          });
          t1SubtitleSegments.push({ id: uuid(), material_id: textId, target_timerange: { start: toUs(ch.start), duration: Math.max(150000, toUs(ch.end - ch.start)) }, extra_material_refs: [], clip: { alpha: 1.0, flip: { horizontal: false, vertical: false }, rotation: 0.0, scale: { x: 1.0, y: 1.0 }, transform: { x: 0.0, y: yPos } }, visible: true });
        }
      }
    });

    if (state.enableBgm && totalDurUs > 0 && EditorLo.AudioEngine) {
      const bgm = EditorLo.AudioEngine.synthesizeFlowBgm(scenes, totalDurSec, pack.bgmStyle, true);
      const bgmRel = 'Resources/bgm_flow_ducked.wav';
      resourceFiles.push({ relPath: bgmRel, content: bgm.wavBytes });
      const bgmId = uuid(), bgmDurUs = toUs(bgm.duration);
      materials.audios.push({ id: bgmId, type: 'extract_music', name: 'bgm_flow_ducked.wav', path: `##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##/${bgmRel}`, duration: bgmDurUs, category_name: 'music' });
      a2BgmSegments.push({ id: uuid(), material_id: bgmId, source_timerange: { start: 0, duration: Math.min(bgmDurUs, totalDurUs) }, target_timerange: { start: 0, duration: Math.min(bgmDurUs, totalDurUs) }, extra_material_refs: [], volume: 0.24, visible: true });
    }

    const tracks = [{ id: uuid(), type: 'video', attribute: 0, flag: 0, is_default_name: true, name: 'V1_Main', segments: v1Segments }];
    if (a1SfxSegments.length) tracks.push({ id: uuid(), type: 'audio', attribute: 0, flag: 0, is_default_name: true, name: 'A1_SFX', segments: a1SfxSegments });
    if (a2BgmSegments.length) tracks.push({ id: uuid(), type: 'audio', attribute: 0, flag: 0, is_default_name: true, name: 'A2_BGM_Ducked', segments: a2BgmSegments });
    if (t1SubtitleSegments.length) tracks.push({ id: uuid(), type: 'text', attribute: 0, flag: 0, is_default_name: true, name: 'T1_Subtitles_Top', segments: t1SubtitleSegments });

    const nowSec = Math.floor(Date.now() / 1000);
    const nowUs = Date.now() * 1000;
    const cfg = JSON.parse(JSON.stringify(tpl.base_config || {}));
    const draftJson = {
      canvas_config: { width: canvasW, height: canvasH, ratio: aspect, background: null },
      color_space: 0,
      config: cfg,
      cover: null, create_time: nowUs, draft_type: 'video', duration: totalDurUs, extra_info: null, fps,
      free_render_index_mode_on: false, group_container: null, id: draftId, is_drop_frame_timecode: false,
      keyframe_graph_list: [],
      keyframes: { adjusts: [], audios: [], effects: [], filters: [], handwrites: [], stickers: [], texts: [], videos: [] },
      last_modified_platform: { app_id: 359289, app_source: 'cc', app_version: tpl.app_version || '9.8.0', device_id: '', hard_disk_id: '', mac_address: '', os: 'windows', os_version: '10.0.22631' },
      materials, mutable_config: null, name: projectName, new_version: tpl.new_version || '193.0.0', path: '',
      platform: { app_id: 359289, app_source: 'cc', app_version: tpl.app_version || '9.8.0', device_id: '', hard_disk_id: '', mac_address: '', os: 'windows', os_version: '10.0.22631' },
      relationships: [], render_index_track_mode_on: true, retouch_cover: null, source: 'default',
      static_cover_image_path: '', time_marks: null, tracks, update_time: nowUs, version: Number(tpl.version) || 360000,
      ...(tpl.extra_fields || {})
    };

    const metaObj = JSON.parse(JSON.stringify(tpl.meta_skeleton || {}));
    metaObj.draft_id = draftId;
    metaObj.draft_name = projectName;
    metaObj.tm_draft_create = nowUs;
    metaObj.tm_draft_modified = nowUs;
    metaObj.tm_duration = totalDurUs;
    metaObj.draft_materials = [
      { type: 0, value: draftMaterialsList },
      { type: 1, value: [] }, { type: 2, value: [] }, { type: 3, value: [] }, { type: 6, value: [] }, { type: 7, value: [] }, { type: 8, value: [] }
    ];

    const draftStr = JSON.stringify(draftJson, null, 2);
    const metaStr = JSON.stringify(metaObj, null, 2);
    const draftSettings = `[General]\ncloud_last_modify_platform=windows\ndraft_create_time=${nowSec}\ndraft_last_edit_time=${nowSec}\nreal_edit_seconds=5\nreal_edit_keys=1\n`;
    const timelineProj = JSON.stringify({
      config: { color_space: -1, hdr_vivid: false, mixed_track_mode_on: false, render_index_track_mode_on: true, use_float_render: false },
      create_time: nowUs, id: uuid(), main_timeline_id: timelineId,
      timelines: [{ create_time: nowUs, id: timelineId, is_marked_delete: false, name: 'Timeline 01', update_time: nowUs }],
      update_time: nowUs, version: 0
    }, null, 2);
    const timelineLayout = JSON.stringify({ dockItems: [{ dockIndex: 0, ratio: 1, timelineIds: [timelineId], timelineNames: ['Timeline 01'] }], layoutOrientation: 1 });
    const virtualStore = JSON.stringify({ draft_materials: [], draft_virtual_store: [{ type: 0, value: [{ creation_time: 0, display_name: '', filter_type: 0, id: '', import_time: 0, import_time_us: 0, material_color_tag: '', sort_sub_type: 0, sort_type: 0, subdraft_filter_type: 0 }] }, { type: 1, value: [] }, { type: 2, value: [] }] });
    const idMapping = JSON.stringify({ id_mapping: { mapping: [], next_index: 1000, version: '1.0.0' } });

    const bundleFiles = [
      { relPath: 'draft_info.json', content: draftStr },
      { relPath: 'draft_content.json', content: draftStr },
      { relPath: 'draft_meta_info.json', content: metaStr },
      { relPath: 'draft_settings', content: draftSettings },
      { relPath: 'draft_virtual_store.json', content: virtualStore },
      { relPath: 'key_value.json', content: '{}' },
      { relPath: 'timeline_layout.json', content: timelineLayout },
      { relPath: 'Timelines/project.json', content: timelineProj },
      { relPath: `Timelines/${timelineId}/draft_content.json`, content: draftStr },
      { relPath: `Timelines/${timelineId}/draft_info.json`, content: draftStr },
      { relPath: 'common_attachment/attachment_id_mapping.json', content: idMapping },
      { relPath: 'subtitles.srt', content: buildMasterSrt(scenes, state.captionMode) },
      { relPath: 'edl.json', content: EditorLo.DirectorEngine.generateEdlAndFfmpeg(state).edlJson },
      { relPath: 'render_ffmpeg.sh', content: EditorLo.DirectorEngine.generateEdlAndFfmpeg(state).ffmpegScript },
      { relPath: 'project.md', content: EditorLo.DirectorEngine.generateProjectMarkdown(state, EditorLo.DirectorEngine.runSelfQC(state)) },
      ...resourceFiles
    ];

    if (tpl.draft_extra_b64) bundleFiles.push({ relPath: 'draft.extra', content: b64ToBytes(tpl.draft_extra_b64) });
    for (const [rel, text] of Object.entries(tpl.companion_text || {})) {
      bundleFiles.push({ relPath: rel, content: text });
    }
    if (state.coverJpegBytes instanceof Uint8Array) {
      bundleFiles.push({ relPath: 'draft_cover.jpg', content: state.coverJpegBytes });
    }

    return { draftId, projectName, totalDurUs, draftJson, bundleFiles };
  }

  // Real PowerShell CapCut Windows Installer that copies ALL files AND registers cleanly into root_meta_info.json (backup first!)
  function buildWindowsInstallerScripts(safeFolder, draftId, totalDurUs) {
    const ps1 = [
      'param([string]$ProjFolder = "' + safeFolder + '")',
      '$ErrorActionPreference = "Stop"',
      '$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path',
      '$SrcProj = Join-Path $ScriptDir $ProjFolder',
      'if (-not (Test-Path $SrcProj)) { Write-Host "[LOI] Khong tim thay thu muc du an: $SrcProj" -ForegroundColor Red; exit 1 }',
      '$CapCutRoot = Join-Path $env:LOCALAPPDATA "CapCut\\User Data\\Projects\\com.lveditor.draft"',
      'if (-not (Test-Path $CapCutRoot)) {',
      '  $Alt = Join-Path $env:LOCALAPPDATA "CapCut Drafts"',
      '  if (Test-Path $Alt) { $CapCutRoot = $Alt } else { Write-Host "[LOI] Khong tim thay thu muc CapCut Drafts tren may Windows nay." -ForegroundColor Red; exit 1 }',
      '}',
      '$DestProj = Join-Path $CapCutRoot $ProjFolder',
      'if (Test-Path $DestProj) { Remove-Item -Recurse -Force $DestProj }',
      'Copy-Item -Recurse -Force $SrcProj $DestProj',
      'foreach ($sub in @("matting","qr_upload","smart_crop","subdraft")) { New-Item -ItemType Directory -Force -Path (Join-Path $DestProj $sub) | Out-Null }',
      '$MediaDir = Read-Host "Nhap duong dan thu muc chua video goc tren may Windows (Enter de bo qua neu da co)"',
      'if ($MediaDir -and (Test-Path $MediaDir)) {',
      '  $CleanMedia = $MediaDir.TrimEnd("\\","/")',
      '  foreach ($jf in @("draft_content.json","draft_info.json","draft_meta_info.json")) {',
      '    $fp = Join-Path $DestProj $jf',
      '    if (Test-Path $fp) {',
      '      $txt = [IO.File]::ReadAllText($fp, [Text.Encoding]::UTF8)',
      '      $escaped = $CleanMedia.Replace("\\","\\\\")',
      '      $txt = $txt.Replace("##_MEDIA_DIR_##", $escaped)',
      '      [IO.File]::WriteAllText($fp, $txt, (New-Object Text.UTF8Encoding($false)))',
      '    }',
      '  }',
      '}',
      '# Update draft_meta_info.json paths',
      '$MetaPath = Join-Path $DestProj "draft_meta_info.json"',
      'if (Test-Path $MetaPath) {',
      '  $meta = Get-Content -Raw -Encoding UTF8 $MetaPath | ConvertFrom-Json',
      '  $meta.draft_fold_path = $DestProj',
      '  $meta.draft_root_path = $CapCutRoot',
      '  $meta.draft_cover = Join-Path $DestProj "draft_cover.jpg"',
      '  [IO.File]::WriteAllText($MetaPath, ($meta | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding($false)))',
      '}',
      '# Backup & Register inside root_meta_info.json (exact CapCut schema)',
      '$RootMetaPath = Join-Path $CapCutRoot "root_meta_info.json"',
      'if (Test-Path $RootMetaPath) {',
      '  $ts = Get-Date -Format "yyyyMMdd_HHmmss"',
      '  Copy-Item -Force $RootMetaPath "$RootMetaPath.editorlo_bak_$ts"',
      '  $root = Get-Content -Raw -Encoding UTF8 $RootMetaPath | ConvertFrom-Json',
      '} else {',
      '  $root = [PSCustomObject]@{ all_draft_store = @(); draft_ids = 0; root_path = $CapCutRoot }',
      '}',
      '$nowUs = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() * 1000)',
      '$entry = [PSCustomObject]@{',
      '  cloud_draft_cover = $false; cloud_draft_sync = $false; draft_cloud_last_action_download = $false;',
      '  draft_cloud_purchase_info = ""; draft_cloud_template_id = ""; draft_cloud_tutorial_info = ""; draft_cloud_videocut_purchase_info = "";',
      '  draft_cover = (Join-Path $DestProj "draft_cover.jpg");',
      '  draft_fold_path = $DestProj;',
      '  draft_id = "' + draftId + '";',
      '  draft_is_ai_shorts = $false; draft_is_cloud_temp_draft = $false; draft_is_infinite_canvas_draft = $false;',
      '  draft_is_invisible = $false; draft_is_pippit_draft = $false; draft_is_web_article_video = $false;',
      '  draft_json_file = (Join-Path $DestProj "draft_content.json");',
      '  draft_name = $ProjFolder; draft_new_version = ""; draft_root_path = $CapCutRoot;',
      '  draft_timeline_materials_size = 0; draft_type = ""; draft_web_article_video_enter_from = "";',
      '  pippit_avatar_url = ""; pippit_extra_info = ""; pippit_id = ""; pippit_user_name = "";',
      '  streaming_edit_draft_ready = $true; tm_draft_cloud_completed = ""; tm_draft_cloud_entry_id = -1;',
      '  tm_draft_cloud_modified = 0; tm_draft_cloud_parent_entry_id = -1; tm_draft_cloud_space_id = -1; tm_draft_cloud_user_id = -1;',
      '  tm_draft_create = $nowUs; tm_draft_modified = $nowUs; tm_draft_removed = 0; tm_duration = ' + Math.max(0, Math.round(totalDurUs || 0)),
      '}',
      '$store = @($root.all_draft_store | Where-Object { $_.draft_fold_path -ne $DestProj })',
      '$store = @($entry) + $store',
      '$root.all_draft_store = $store',
      '$root.draft_ids = $store.Count',
      '[IO.File]::WriteAllText($RootMetaPath, ($root | ConvertTo-Json -Depth 20 -Compress), (New-Object Text.UTF8Encoding($false)))',
      'Write-Host "[OK] Da cai dat & dang ky du an \'$ProjFolder\' vao CapCut Desktop! Hay dong han CapCut (neu dang mo) roi mo lai." -ForegroundColor Green',
    ].join('\r\n');

    const bat = [
      '@echo off',
      'chcp 65001 >nul',
      'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install_To_CapCut_Windows.ps1"',
      'pause'
    ].join('\r\n');
    return { ps1, bat };
  }

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function createZipArchive(entries) {
    const enc = new TextEncoder(), localParts = [], centralParts = [];
    let offset = 0;
    for (const ent of entries) {
      const nameB = enc.encode(ent.path.replace(/\\/g, '/'));
      const dataB = ent.content instanceof Uint8Array ? ent.content : enc.encode(String(ent.content));
      const crc = crc32(dataB);
      const lh = new Uint8Array(30 + nameB.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, dataB.length, true); lv.setUint32(22, dataB.length, true);
      lv.setUint16(26, nameB.length, true); lh.set(nameB, 30); localParts.push(lh, dataB);

      const ch = new Uint8Array(46 + nameB.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, dataB.length, true); cv.setUint32(24, dataB.length, true);
      cv.setUint16(28, nameB.length, true); cv.setUint32(42, offset, true); ch.set(nameB, 46);
      centralParts.push(ch);
      offset += lh.length + dataB.length;
    }
    const cSize = centralParts.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, cSize, true); ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cSize + 22);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of centralParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function buildExportZip(state) {
    const built = buildCapCutDraft(state);
    const safeFolder = built.projectName.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'EditorLo_Project';
    const entries = built.bundleFiles.map((f) => ({ path: `${safeFolder}/${f.relPath}`, content: f.content }));
    const { ps1, bat } = buildWindowsInstallerScripts(safeFolder, built.draftId, built.totalDurUs);
    entries.push({ path: 'Install_To_CapCut_Windows.ps1', content: ps1 });
    entries.push({ path: 'Install_To_CapCut_Windows.bat', content: bat });
    return { ...built, safeFolder, zipFileName: `${safeFolder}_EditorLo_CapCut.zip`, zipBytes: createZipArchive(entries) };
  }

  EditorLo.CapCutEngine = { uuid, toUs, buildMasterSrt, buildCapCutDraft, buildExportZip, createZipArchive };
})(window);
