'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Globe,
  Loader2,
  Music,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { coachVoiceEngine } from '@/lib/coachVoicePlayer';
import {
  DEFAULT_COACH_APPEARANCE,
  DEFAULT_COACH_PHRASES,
  DEFAULT_GLOBAL_COACH_CONFIG,
  type CoachAppearance,
  type CoachMood,
  type CoachPhraseEntry,
  type CoachPhrases,
  type CoachVoiceGender,
  type GlobalCoachConfig,
} from '@/lib/healthTypes';
import { signedFetch } from '@/lib/requestSigner';

const CoachCharacter3DPreview = dynamic(() => import('./CoachCharacter3D'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[256px] items-center justify-center rounded-3xl border border-white/[0.08] bg-[#141416] text-xs text-zinc-400">
      Đang tải sân khấu 3D...
    </div>
  ),
});

interface HealthCoachSettingsProps {
  section: 'phrases' | 'admin';
  userRole: string;
  appearance?: CoachAppearance | null;
  phrases?: CoachPhrases | null;
  voiceGender?: CoachVoiceGender;
  globalCoach?: GlobalCoachConfig | null;
  customGlbUrl?: string | null;
  darkMode?: boolean;
  onSaved: () => Promise<void> | void;
}

const MOOD_TABS: Array<{ key: CoachMood; label: string }> = [
  { key: 'over_calories', label: 'Lố calo' },
  { key: 'weight_up', label: 'Tăng cân' },
  { key: 'lazy_log', label: 'Chưa ghi' },
  { key: 'on_track', label: 'Đúng hướng' },
];

const SKIN_SWATCHES = ['#FDE2C8', '#F1C27D', '#E0AC69', '#C68642', '#8D5524'];
const OUTFIT_SWATCHES = ['#10B981', '#0EA5E9', '#F43F5E', '#F59E0B', '#6366F1', '#18181B'];
const HAIR_SWATCHES = ['#1F2937', '#451A03', '#92400E', '#D97706', '#E4E4E7'];
const ACCESSORIES: Array<{ key: CoachAppearance['accessory']; label: string }> = [
  { key: 'headband', label: 'Băng đô' },
  { key: 'glasses', label: 'Kính' },
  { key: 'whistle', label: 'Còi HLV' },
  { key: 'none', label: 'Không' },
];

export function HealthCoachSettings({
  section,
  userRole,
  appearance,
  phrases,
  voiceGender = 'female',
  globalCoach,
  customGlbUrl,
  darkMode = true,
  onSaved,
}: HealthCoachSettingsProps) {
  const isAdmin = userRole === 'admin';
  const safeGlobal = globalCoach || DEFAULT_GLOBAL_COACH_CONFIG;

  const [draftAppearance, setDraftAppearance] = useState<CoachAppearance>(
    appearance || DEFAULT_COACH_APPEARANCE,
  );
  const [draftPhrases, setDraftPhrases] = useState<CoachPhrases>(
    phrases || DEFAULT_COACH_PHRASES,
  );
  const [draftVoiceGender, setDraftVoiceGender] = useState<CoachVoiceGender>(voiceGender);
  const [activeMood, setActiveMood] = useState<CoachMood>('over_calories');
  const [newPhraseText, setNewPhraseText] = useState('');

  // Personal saving / audio state
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [uploadingAudioId, setUploadingAudioId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Admin Global 3D Sync state (Direct-to-Supabase <= 30MB)
  const [adminScale, setAdminScale] = useState<number>(safeGlobal.model_scale ?? 1.0);
  const [adminYOffset, setAdminYOffset] = useState<number>(safeGlobal.model_y_offset ?? 0.0);
  const [pendingGlbFile, setPendingGlbFile] = useState<File | null>(null);
  const [pendingGlbPreviewUrl, setPendingGlbPreviewUrl] = useState<string | null>(null);
  const [syncingGlobal, setSyncingGlobal] = useState(false);
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  const [adminErr, setAdminErr] = useState<string | null>(null);
  const globalGlbInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftAppearance(appearance || DEFAULT_COACH_APPEARANCE);
  }, [appearance]);

  useEffect(() => {
    if (phrases) setDraftPhrases(phrases);
  }, [phrases]);

  useEffect(() => {
    setDraftVoiceGender(voiceGender);
  }, [voiceGender]);

  useEffect(() => {
    setAdminScale(safeGlobal.model_scale ?? 1.0);
    setAdminYOffset(safeGlobal.model_y_offset ?? 0.0);
  }, [safeGlobal.model_scale, safeGlobal.model_y_offset]);

  useEffect(() => {
    return () => {
      if (pendingGlbPreviewUrl) URL.revokeObjectURL(pendingGlbPreviewUrl);
      coachVoiceEngine.stop();
    };
  }, [pendingGlbPreviewUrl]);

  const cardClass = darkMode
    ? 'rounded-3xl border border-white/[0.08] bg-[#141416] p-5'
    : 'rounded-3xl border border-black/[0.05] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.04)]';

  const inputClass = darkMode
    ? 'w-full rounded-2xl border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none'
    : 'w-full rounded-2xl border border-black/10 bg-[#F5F5F7] px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none';

  // --- Admin Global .GLB Handlers (Direct-to-Supabase Signed Upload <= 30MB) ---
  const handleSelectGlobalGlb = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAdminErr(null);
    setAdminMsg(null);

    if (!file.name.toLowerCase().endsWith('.glb')) {
      setAdminErr('Vui lòng chọn tệp mô hình 3D định dạng .glb.');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setAdminErr('Dung lượng tệp .glb vượt quá giới hạn 30MB.');
      return;
    }

    if (pendingGlbPreviewUrl) URL.revokeObjectURL(pendingGlbPreviewUrl);
    const preview = URL.createObjectURL(file);
    setPendingGlbFile(file);
    setPendingGlbPreviewUrl(preview);
  };

  const handlePublishGlobalGlb = async () => {
    setSyncingGlobal(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      let uploadedStoragePath: string | null = null;

      if (pendingGlbFile) {
        // 1. Get Supabase Signed Upload URL directly from /api/health/glb-upload-url (bypasses Vercel 4.5MB body limit)
        const initRes = await signedFetch('/api/health/glb-upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: pendingGlbFile.name,
            fileSize: pendingGlbFile.size,
          }),
        });
        const initJson = (await initRes.json()) as {
          signedUrl?: string;
          storagePath?: string;
          publicUrl?: string;
          error?: string;
        };
        if (!initRes.ok || !initJson.signedUrl || !initJson.storagePath) {
          throw new Error(initJson.error || 'Không tạo được đường dẫn tải tệp .glb.');
        }

        // 2. Direct PUT binary to Supabase Storage (up to 30MB)
        const putRes = await fetch(initJson.signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'model/gltf-binary' },
          body: pendingGlbFile,
        });
        if (!putRes.ok) {
          const errText = await putRes.text().catch(() => '');
          throw new Error(
            `Tải tệp .glb lên kho lưu trữ thất bại (${putRes.status})${errText ? `: ${errText.slice(0, 120)}` : ''}`,
          );
        }
        uploadedStoragePath = initJson.storagePath;
      }

      // 3. Persist publicUrl + scale + y-offset in app_config
      const pubRes = await signedFetch('/api/health/global-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          storagePath: uploadedStoragePath,
          model_scale: adminScale,
          model_y_offset: adminYOffset,
        }),
      });
      const pubJson = (await pubRes.json()) as { error?: string };
      if (!pubRes.ok) {
        throw new Error(pubJson.error || 'Đồng bộ thất bại.');
      }

      setPendingGlbFile(null);
      if (pendingGlbPreviewUrl) {
        URL.revokeObjectURL(pendingGlbPreviewUrl);
        setPendingGlbPreviewUrl(null);
      }
      setAdminMsg('Đã đồng bộ Model 3D toàn web thành công!');
      await onSaved();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'Lỗi đồng bộ Model 3D.');
    } finally {
      setSyncingGlobal(false);
    }
  };

  const handleResetGlobalGlb = async () => {
    setSyncingGlobal(true);
    setAdminErr(null);
    setAdminMsg(null);
    try {
      const res = await signedFetch('/api/health/global-coach', { method: 'DELETE' });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể gỡ model toàn web.');
      setPendingGlbFile(null);
      if (pendingGlbPreviewUrl) {
        URL.revokeObjectURL(pendingGlbPreviewUrl);
        setPendingGlbPreviewUrl(null);
      }
      setAdminScale(1.0);
      setAdminYOffset(0.0);
      setAdminMsg('Đã đặt lại Trainer 3D mặc định cho toàn web.');
      await onSaved();
    } catch (err) {
      setAdminErr(err instanceof Error ? err.message : 'Lỗi khi đặt lại model.');
    } finally {
      setSyncingGlobal(false);
    }
  };

  // --- Personal Coach Phrases & Audio Handlers ---
  const handlePreviewVoice = async (entry: CoachPhraseEntry) => {
    setErrorMsg(null);
    if (playingId === entry.id) {
      coachVoiceEngine.stop();
      setPlayingId(null);
      return;
    }
    setPlayingId(entry.id);
    await coachVoiceEngine.speak({
      text: entry.text,
      audioUrl: entry.audioUrl || null,
      voiceGender: draftVoiceGender,
      onEnd: () => setPlayingId((prev) => (prev === entry.id ? null : prev)),
      onError: (msg) => {
        setPlayingId(null);
        setErrorMsg(msg);
      },
    });
  };

  const handlePhraseTextChange = (mood: CoachMood, id: string, nextText: string) => {
    setDraftPhrases((prev) => ({
      ...prev,
      [mood]: prev[mood].map((item) => (item.id === id ? { ...item, text: nextText } : item)),
    }));
  };

  const handleAddPhrase = () => {
    const clean = newPhraseText.trim();
    if (!clean) return;
    const entry: CoachPhraseEntry = {
      id: `${activeMood}-${Date.now().toString(36)}`,
      text: clean.slice(0, 220),
      audioPath: null,
      audioUrl: null,
    };
    setDraftPhrases((prev) => ({
      ...prev,
      [activeMood]: [...prev[activeMood], entry].slice(0, 12),
    }));
    setNewPhraseText('');
  };

  const handleDeletePhrase = async (mood: CoachMood, entry: CoachPhraseEntry) => {
    if (draftPhrases[mood].length <= 1) {
      setErrorMsg('Cần giữ lại ít nhất 1 lời thoại cho mỗi trạng thái.');
      return;
    }
    if (entry.audioPath) {
      await signedFetch('/api/health/coach-audio', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioPath: entry.audioPath }),
      }).catch(() => undefined);
    }
    setDraftPhrases((prev) => ({
      ...prev,
      [mood]: prev[mood].filter((item) => item.id !== entry.id),
    }));
  };

  const handleUploadPhraseAudio = async (
    mood: CoachMood,
    entry: CoachPhraseEntry,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (file.size > 3 * 1024 * 1024) {
      setErrorMsg('Tệp âm thanh vượt quá giới hạn 3MB.');
      return;
    }

    setUploadingAudioId(entry.id);
    try {
      const fd = new FormData();
      fd.set('audio', file, file.name);
      const res = await signedFetch('/api/health/coach-audio', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        audioPath?: string;
        audioUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.audioPath) {
        throw new Error(json.error || 'Tải tệp âm thanh thất bại.');
      }

      if (entry.audioPath) {
        await signedFetch('/api/health/coach-audio', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioPath: entry.audioPath }),
        }).catch(() => undefined);
      }

      const nextPhrases: CoachPhrases = {
        ...draftPhrases,
        [mood]: draftPhrases[mood].map((item) =>
          item.id === entry.id
            ? { ...item, audioPath: json.audioPath || null, audioUrl: json.audioUrl || null }
            : item,
        ),
      };
      setDraftPhrases(nextPhrases);

      await signedFetch('/api/health/global-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_phrases',
          coach_phrases: nextPhrases,
          coach_voice_gender: draftVoiceGender,
        }),
      });
      setStatusMsg('Đã gắn tệp âm thanh toàn web cho câu thoại.');
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi tải âm thanh.');
    } finally {
      setUploadingAudioId(null);
    }
  };

  const handleRemovePhraseAudio = async (mood: CoachMood, entry: CoachPhraseEntry) => {
    if (!entry.audioPath) return;
    setUploadingAudioId(entry.id);
    try {
      await signedFetch('/api/health/coach-audio', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioPath: entry.audioPath }),
      });
      const nextPhrases: CoachPhrases = {
        ...draftPhrases,
        [mood]: draftPhrases[mood].map((item) =>
          item.id === entry.id ? { ...item, audioPath: null, audioUrl: null } : item,
        ),
      };
      setDraftPhrases(nextPhrases);
      await signedFetch('/api/health/global-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_phrases',
          coach_phrases: nextPhrases,
          coach_voice_gender: draftVoiceGender,
        }),
      });
      await onSaved();
    } finally {
      setUploadingAudioId(null);
    }
  };

  const handleSavePersonalCoach = async () => {
    setSavingPersonal(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await signedFetch('/api/health/global-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_phrases',
          coach_phrases: draftPhrases,
          coach_voice_gender: draftVoiceGender,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Không thể lưu lời thoại 3D.');
      setStatusMsg('Đã đồng bộ giọng nói & lời thoại 3D toàn web!');
      await onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi lưu lời thoại 3D.');
    } finally {
      setSavingPersonal(false);
    }
  };

  // --- TAB: QUẢN TRỊ 3D (ADMIN ONLY) ---
  if (section === 'admin') {
    if (!isAdmin) {
      return (
        <div className={cardClass}>
          <p className="text-sm text-zinc-400">
            Mục này chỉ dành cho Quản trị viên để đồng bộ mô hình 3D chung.
          </p>
        </div>
      );
    }

    const previewGlobalConfig: GlobalCoachConfig = {
      glb_url: pendingGlbPreviewUrl || safeGlobal.glb_url,
      version_timestamp: safeGlobal.version_timestamp,
      model_scale: adminScale,
      model_y_offset: adminYOffset,
    };

    return (
      <div className="space-y-4">
        <div className={cardClass}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
                <Globe className="h-4 w-4" />
                Đồng bộ Model 3D toàn web
              </div>
              <p className={`mt-1 text-xs leading-relaxed ${darkMode ? 'text-zinc-400' : 'text-zinc-600'}`}>
                Tải trực tiếp tệp <code className="font-mono">.glb</code> (≤ 30MB, hỗ trợ Draco) lên kho lưu trữ và căn chỉnh khung hình. Hoàn toàn tách biệt với dữ liệu sức khỏe cá nhân.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-500" />
          </div>

          <div className="mt-4">
            <CoachCharacter3DPreview
              mood={activeMood}
              appearance={draftAppearance}
              phrases={draftPhrases}
              voiceGender={draftVoiceGender}
              globalCoach={previewGlobalConfig}
              customGlbUrl={customGlbUrl}
              overrideScale={adminScale}
              overrideYOffset={adminYOffset}
              compact
              darkMode={darkMode}
              onResetDefaultModel={handleResetGlobalGlb}
            />
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={globalGlbInputRef}
                type="file"
                accept=".glb,model/gltf-binary"
                className="hidden"
                onChange={handleSelectGlobalGlb}
              />
              <button
                type="button"
                onClick={() => globalGlbInputRef.current?.click()}
                className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold transition active:scale-95 ${
                  darkMode
                    ? 'border-white/15 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12]'
                    : 'border-black/10 bg-[#F5F5F7] text-zinc-800 hover:bg-zinc-200/80'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                {pendingGlbFile
                  ? `${pendingGlbFile.name} (${(pendingGlbFile.size / (1024 * 1024)).toFixed(1)} MB)`
                  : 'Chọn file .glb (≤ 30MB)'}
              </button>

              {safeGlobal.glb_url && (
                <button
                  type="button"
                  onClick={handleResetGlobalGlb}
                  disabled={syncingGlobal}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Đặt lại mặc định
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-400">
                  <span>Tỷ lệ (Scale)</span>
                  <span className="tabular-nums font-semibold text-emerald-500">
                    {adminScale.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.05}
                  value={adminScale}
                  onChange={(e) => setAdminScale(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-400">
                  <span>Độ cao (Offset Y)</span>
                  <span className="tabular-nums font-semibold text-emerald-500">
                    {adminYOffset >= 0 ? `+${adminYOffset.toFixed(2)}` : adminYOffset.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1.5}
                  max={1.5}
                  step={0.05}
                  value={adminYOffset}
                  onChange={(e) => setAdminYOffset(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handlePublishGlobalGlb}
              disabled={syncingGlobal || (!pendingGlbFile && !safeGlobal.glb_url)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-600 active:scale-[0.99] disabled:opacity-50"
            >
              {syncingGlobal ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Globe className="h-4 w-4" />
              )}
              {syncingGlobal ? 'Đang tải trực tiếp & đồng bộ...' : 'Đồng bộ toàn web'}
            </button>

            {adminMsg && <p className="text-xs font-medium text-emerald-500">{adminMsg}</p>}
            {adminErr && <p className="text-xs font-medium text-rose-500">{adminErr}</p>}
          </div>
        </div>
      </div>
    );
  }

  // --- TAB: LỜI THOẠI 3D (ADMIN ONLY) ---
  if (!isAdmin) {
    return (
      <div className={cardClass}>
        <p className="text-sm text-zinc-400">
          Mục Lời thoại 3D chỉ dành cho Quản trị viên.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* VIETNAMESE NEURAL VOICE SELECTOR */}
      <div className={cardClass}>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-400">Giọng đọc tiếng Việt AI</span>
          <Volume2 className="h-4 w-4 text-emerald-500" />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setDraftVoiceGender('female')}
            className={`rounded-2xl border px-3.5 py-3 text-left text-xs font-semibold transition ${
              draftVoiceGender === 'female'
                ? 'border-emerald-500 bg-emerald-500/12 text-emerald-500'
                : darkMode
                  ? 'border-white/10 bg-black/40 text-zinc-300'
                  : 'border-black/10 bg-[#F5F5F7] text-zinc-700'
            }`}
          >
            <div>Nữ • Hoài My</div>
            <div className="mt-0.5 text-[11px] font-normal opacity-70">Tự nhiên (+5%)</div>
          </button>
          <button
            type="button"
            onClick={() => setDraftVoiceGender('male')}
            className={`rounded-2xl border px-3.5 py-3 text-left text-xs font-semibold transition ${
              draftVoiceGender === 'male'
                ? 'border-emerald-500 bg-emerald-500/12 text-emerald-500'
                : darkMode
                  ? 'border-white/10 bg-black/40 text-zinc-300'
                  : 'border-black/10 bg-[#F5F5F7] text-zinc-700'
            }`}
          >
            <div>Nam • Nam Minh</div>
            <div className="mt-0.5 text-[11px] font-normal opacity-70">Trầm ấm</div>
          </button>
        </div>
      </div>

      {/* PRIVATE PHRASE DICTIONARY + CUSTOM .MP3/.M4A PER PHRASE */}
      <div className={cardClass}>
        <div className="mb-3">
          <div className="text-xs font-semibold text-zinc-400">
            Lời thoại &amp; Ghi âm riêng tư (.mp3 / .m4a ≤ 3MB)
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Riêng tư cho tài khoản của bạn. Có thể gắn file ghi âm thật cho từng câu thoại.
          </p>
        </div>

        <div className="mb-3 grid grid-cols-4 gap-1.5">
          {MOOD_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveMood(tab.key)}
              className={`rounded-xl px-2 py-2 text-[11px] font-semibold transition ${
                activeMood === tab.key
                  ? 'bg-emerald-500 text-white'
                  : darkMode
                    ? 'bg-white/[0.05] text-zinc-400 hover:text-zinc-200'
                    : 'bg-[#F5F5F7] text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          {(draftPhrases[activeMood] || []).map((entry) => {
            const isPlayingThis = playingId === entry.id;
            const isUploadingThis = uploadingAudioId === entry.id;
            return (
              <div
                key={entry.id}
                className={`rounded-2xl border p-3 ${
                  darkMode ? 'border-white/[0.08] bg-black/40' : 'border-black/[0.06] bg-[#F5F5F7]'
                }`}
              >
                <input
                  type="text"
                  value={entry.text}
                  onChange={(e) => handlePhraseTextChange(activeMood, entry.id, e.target.value)}
                  maxLength={220}
                  className={inputClass}
                />
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePreviewVoice(entry)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        isPlayingThis
                          ? 'bg-emerald-500 text-white'
                          : darkMode
                            ? 'bg-white/10 text-zinc-200 hover:bg-white/15'
                            : 'bg-white text-zinc-800 shadow-sm hover:bg-zinc-100'
                      }`}
                    >
                      {isPlayingThis ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      {isPlayingThis ? 'Dừng' : 'Nghe thử'}
                    </button>

                    <label
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        entry.audioPath
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                          : darkMode
                            ? 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
                            : 'border-black/10 bg-white text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {isUploadingThis ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Music className="h-3 w-3" />
                      )}
                      {entry.audioPath ? 'Đổi .mp3/.m4a' : 'Gắn .mp3/.m4a'}
                      <input
                        type="file"
                        accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/aac"
                        className="hidden"
                        disabled={isUploadingThis}
                        onChange={(e) => void handleUploadPhraseAudio(activeMood, entry, e)}
                      />
                    </label>

                    {entry.audioPath && (
                      <button
                        type="button"
                        onClick={() => void handleRemovePhraseAudio(activeMood, entry)}
                        className="text-[11px] font-medium text-rose-500 hover:underline"
                      >
                        Gỡ file
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeletePhrase(activeMood, entry)}
                    aria-label="Xóa câu thoại"
                    className="rounded-full p-1.5 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            type="text"
            value={newPhraseText}
            onChange={(e) => setNewPhraseText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddPhrase();
              }
            }}
            placeholder="Thêm câu nhắc nhở tiếng Việt mới..."
            className={inputClass}
          />
          <button
            type="button"
            onClick={handleAddPhrase}
            className={`inline-flex shrink-0 items-center gap-1 rounded-2xl px-4 py-2 text-xs font-semibold transition ${
              darkMode ? 'bg-white text-black hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm
          </button>
        </div>
      </div>

      {/* DEFAULT 3D TRAINER APPEARANCE */}
      {!safeGlobal.glb_url && (
        <div className={cardClass}>
          <div className="mb-3 text-xs font-semibold text-zinc-400">
            Ngoại hình Coach 3D mặc định
          </div>

          <div className="space-y-3.5">
            <div>
              <div className="mb-1.5 text-[11px] text-zinc-400">Màu áo tập</div>
              <div className="flex gap-2">
                {OUTFIT_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDraftAppearance((p) => ({ ...p, outfitColor: c }))}
                    className={`h-7 w-7 rounded-full border-2 transition ${
                      draftAppearance.outfitColor === c ? 'scale-110 border-emerald-400' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1.5 text-[11px] text-zinc-400">Màu da</div>
                <div className="flex gap-1.5">
                  {SKIN_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftAppearance((p) => ({ ...p, skinTone: c }))}
                      className={`h-6 w-6 rounded-full border-2 transition ${
                        draftAppearance.skinTone === c ? 'scale-110 border-emerald-400' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] text-zinc-400">Màu tóc</div>
                <div className="flex gap-1.5">
                  {HAIR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftAppearance((p) => ({ ...p, hairColor: c }))}
                      className={`h-6 w-6 rounded-full border-2 transition ${
                        draftAppearance.hairColor === c ? 'scale-110 border-emerald-400' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] text-zinc-400">Phụ kiện</div>
              <div className="grid grid-cols-4 gap-1.5">
                {ACCESSORIES.map((acc) => (
                  <button
                    key={acc.key}
                    type="button"
                    onClick={() => setDraftAppearance((p) => ({ ...p, accessory: acc.key }))}
                    className={`rounded-xl px-2 py-2 text-[11px] font-semibold transition ${
                      draftAppearance.accessory === acc.key
                        ? 'bg-emerald-500 text-white'
                        : darkMode
                          ? 'bg-white/[0.05] text-zinc-400'
                          : 'bg-[#F5F5F7] text-zinc-600'
                    }`}
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleSavePersonalCoach}
        disabled={savingPersonal}
        className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-50"
      >
        {savingPersonal ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        {savingPersonal ? 'Đang lưu...' : 'Lưu cài đặt giọng nói & lời thoại'}
      </button>

      {statusMsg && <p className="text-center text-xs font-medium text-emerald-500">{statusMsg}</p>}
      {errorMsg && <p className="text-center text-xs font-medium text-rose-500">{errorMsg}</p>}
    </div>
  );
}
