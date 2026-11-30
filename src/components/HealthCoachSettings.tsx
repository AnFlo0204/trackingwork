'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { Play, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_COACH_APPEARANCE,
  DEFAULT_COACH_PHRASES,
  type CoachAppearance,
  type CoachMood,
  type CoachPhrases,
} from '@/lib/healthTypes';
import { signedFetch } from '@/lib/requestSigner';
import { speakCoachPhrase } from './CoachCharacter3D';

interface HealthCoachSettingsProps {
  initialAppearance?: CoachAppearance | null;
  initialPhrases?: CoachPhrases | null;
  customGlbUrl?: string | null;
  onSaved: () => Promise<void>;
}

const SKIN_SWATCHES = ['#FDE2C8', '#F1C27D', '#D99B66', '#9C623E'];
const OUTFIT_SWATCHES = ['#10B981', '#0284C7', '#6366F1', '#F43F5E', '#18181B'];
const HAIR_SWATCHES = ['#1F2937', '#78350F', '#D97706', '#E4E4E7'];
const ACCESSORIES: Array<{ key: CoachAppearance['accessory']; label: string }> = [
  { key: 'headband', label: 'Băng đô' },
  { key: 'glasses', label: 'Kính' },
  { key: 'whistle', label: 'Còi' },
  { key: 'none', label: 'Trống' },
];

const MOOD_TABS: Array<{ key: CoachMood; label: string }> = [
  { key: 'on_track', label: 'Đúng hướng' },
  { key: 'over_calories', label: 'Vượt calo' },
  { key: 'weight_up', label: 'Cân tăng' },
  { key: 'lazy_log', label: 'Lười ghi' },
];

export function HealthCoachSettings({
  initialAppearance,
  initialPhrases,
  customGlbUrl,
  onSaved,
}: HealthCoachSettingsProps) {
  const [appearance, setAppearance] = useState<CoachAppearance>(
    initialAppearance || { ...DEFAULT_COACH_APPEARANCE },
  );
  const [phrases, setPhrases] = useState<CoachPhrases>(
    initialPhrases || {
      over_calories: [...DEFAULT_COACH_PHRASES.over_calories],
      weight_up: [...DEFAULT_COACH_PHRASES.weight_up],
      lazy_log: [...DEFAULT_COACH_PHRASES.lazy_log],
      on_track: [...DEFAULT_COACH_PHRASES.on_track],
    },
  );
  const [activeMood, setActiveMood] = useState<CoachMood>('on_track');
  const [newPhrase, setNewPhrase] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingGlb, setUploadingGlb] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  async function saveCoachState(nextApp: CoachAppearance, nextPhr: CoachPhrases) {
    setSaving(true);
    try {
      const res = await signedFetch('/api/health/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'coach',
          coach_appearance: nextApp,
          coach_phrases: nextPhr,
        }),
      });
      if (res.ok) {
        setMsg('Đã lưu Coach 3D');
        setTimeout(() => setMsg(null), 2500);
        await onSaved();
      }
    } finally {
      setSaving(false);
    }
  }

  function updatePhraseItem(idx: number, val: string) {
    setPhrases((prev) => {
      const copy = [...prev[activeMood]];
      copy[idx] = val;
      return { ...prev, [activeMood]: copy };
    });
  }

  function deletePhraseItem(idx: number) {
    setPhrases((prev) => {
      const copy = prev[activeMood].filter((_, i) => i !== idx);
      return {
        ...prev,
        [activeMood]: copy.length > 0 ? copy : [...DEFAULT_COACH_PHRASES[activeMood]],
      };
    });
  }

  function addPhraseItem() {
    const clean = newPhrase.trim();
    if (!clean) return;
    setPhrases((prev) => ({
      ...prev,
      [activeMood]: [clean, ...prev[activeMood]],
    }));
    setNewPhrase('');
  }

  async function handleUploadGlb(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingGlb(true);
    try {
      const fd = new FormData();
      fd.append('model', file);
      const res = await signedFetch('/api/health/coach-model', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg(json?.error || 'Lỗi tải tệp .glb');
        return;
      }
      setMsg('Đã nạp mô hình .glb');
      await onSaved();
    } finally {
      setUploadingGlb(false);
    }
  }

  async function handleResetGlb() {
    setUploadingGlb(true);
    try {
      await signedFetch('/api/health/coach-model', { method: 'DELETE' });
      setMsg('Đã quay về Coach mặc định');
      await onSaved();
    } finally {
      setUploadingGlb(false);
    }
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/30 px-3 py-2 text-xs font-semibold text-[#10B981]">
          {msg}
        </div>
      )}

      {/* Live Appearance Swatches */}
      <div className="space-y-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          Ngoại hình Coach 3D
        </p>

        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <span className="text-[#71717A] block mb-1">Da</span>
            <div className="flex gap-1.5">
              {SKIN_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAppearance((a) => ({ ...a, skinTone: c }))}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${
                    appearance.skinTone === c ? 'border-[#10B981] scale-110' : 'border-transparent'
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="text-[#71717A] block mb-1">Áo</span>
            <div className="flex gap-1.5 flex-wrap">
              {OUTFIT_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAppearance((a) => ({ ...a, outfitColor: c }))}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${
                    appearance.outfitColor === c ? 'border-white ring-2 ring-[#10B981]' : 'border-transparent'
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="text-[#71717A] block mb-1">Tóc</span>
            <div className="flex gap-1.5">
              {HAIR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAppearance((a) => ({ ...a, hairColor: c }))}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${
                    appearance.hairColor === c ? 'border-[#10B981] scale-110' : 'border-transparent'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          {ACCESSORIES.map((acc) => (
            <button
              key={acc.key}
              type="button"
              onClick={() => setAppearance((a) => ({ ...a, accessory: acc.key }))}
              className={`h-8 px-2.5 rounded-lg text-xs font-medium border transition ${
                appearance.accessory === acc.key
                  ? 'border-[#10B981] bg-[#10B981]/10 text-[#10B981]'
                  : 'border-[#E4E4E7] dark:border-white/10 text-[#71717A]'
              }`}
            >
              {acc.label}
            </button>
          ))}
        </div>
      </div>

      {/* Private Vietnamese Phrase Dictionary */}
      <div className="space-y-2.5 pt-2 border-t border-[#E4E4E7] dark:border-white/[0.07]">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          Từ điển câu thoại riêng tư
        </p>

        <div className="grid grid-cols-4 gap-1 bg-black/[0.04] dark:bg-white/[0.04] p-1 rounded-xl">
          {MOOD_TABS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setActiveMood(m.key)}
              className={`h-8 rounded-lg text-[11px] font-semibold transition ${
                activeMood === m.key
                  ? 'bg-white dark:bg-[#1E1E24] text-[#10B981] shadow-xs'
                  : 'text-[#71717A]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            placeholder="Thêm câu nhắc mới..."
            className="flex-1 h-9 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs"
          />
          <button
            type="button"
            onClick={addPhraseItem}
            className="h-9 px-3 rounded-xl bg-[#10B981] text-white text-xs font-semibold inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm
          </button>
        </div>

        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
          {phrases[activeMood].map((txt, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                type="text"
                value={txt}
                onChange={(e) => updatePhraseItem(idx, e.target.value)}
                className="flex-1 h-9 px-2.5 rounded-lg border border-[#E4E4E7] dark:border-white/10 bg-[#FAFAFA] dark:bg-[#09090B] text-xs"
              />
              <button
                type="button"
                onClick={() => speakCoachPhrase(txt)}
                aria-label="Nghe thử"
                className="w-8 h-9 rounded-lg border border-[#E4E4E7] dark:border-white/10 flex items-center justify-center text-[#10B981]"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => deletePhraseItem(idx)}
                aria-label="Xóa câu"
                className="w-8 h-9 rounded-lg text-[#71717A] hover:text-[#F43F5E] flex items-center justify-center"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Optional Custom .GLB Upload */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E4E4E7] dark:border-white/[0.07]">
        <button
          type="button"
          disabled={uploadingGlb}
          onClick={() => glbInputRef.current?.click()}
          className="h-9 px-3 rounded-xl border border-[#E4E4E7] dark:border-white/10 text-xs font-medium inline-flex items-center gap-1.5"
        >
          <Upload className="w-3.5 h-3.5" />
          {uploadingGlb ? 'Đang tải...' : 'Nạp mô hình .GLB'}
        </button>
        {customGlbUrl && (
          <button
            type="button"
            disabled={uploadingGlb}
            onClick={() => void handleResetGlb()}
            className="h-9 px-3 rounded-xl text-xs font-medium text-[#F59E0B] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Mặc định
          </button>
        )}
        <input
          ref={glbInputRef}
          type="file"
          accept=".glb,model/gltf-binary"
          onChange={(e) => void handleUploadGlb(e)}
          className="sr-only"
        />
      </div>

      <button
        type="button"
        disabled={saving}
        onClick={() => void saveCoachState(appearance, phrases)}
        className="w-full h-10 rounded-xl bg-[#10B981] text-white text-xs font-semibold"
      >
        {saving ? 'Đang lưu...' : 'Lưu Coach & Câu thoại'}
      </button>
    </div>
  );
}
