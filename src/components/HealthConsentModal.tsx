'use client';

import { useState } from 'react';
import { Loader2, Lock, ShieldCheck } from 'lucide-react';

interface HealthConsentModalProps {
  saving: boolean;
  errorMessage?: string | null;
  onAccept: () => Promise<void>;
  onBackToChores: () => void;
}

export function HealthConsentModal({
  saving,
  errorMessage,
  onAccept,
  onBackToChores,
}: HealthConsentModalProps) {
  const [checked, setChecked] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/65 backdrop-blur-md">
      <div className="glass-card w-full max-w-lg rounded-b-none sm:rounded-[28px] px-5 pt-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-7 space-y-4 max-h-full overflow-y-auto text-slate-900 dark:text-white">
        <div className="flex items-center gap-3">
          <div className="btn-luminous w-11 h-11 rounded-2xl flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500 inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Chính sách &amp; Bảo mật thông tin
            </p>
            <h2 className="text-base font-bold leading-snug">
              Chính sách Bảo mật Thông tin Sức khỏe
            </h2>
          </div>
        </div>

        <div className="glass-card-inner p-4 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          <p>
            <strong>1. Quyền riêng tư tuyệt đối:</strong> Toàn bộ dữ liệu chiều cao, cân nặng, BMI,
            nhật ký calo và ảnh bữa ăn là thông tin cá nhân của riêng bạn.
          </p>
          <p>
            <strong>2. Không chia sẻ với Quản trị viên (Admin):</strong> Quản trị viên và các thành
            viên khác trong gia đình <strong>không có quyền xem, tra cứu hay truy cập</strong> dữ
            liệu sức khỏe của bạn trên hệ thống. Dữ liệu này cũng không hiển thị trên bảng Minh
            bạch chung.
          </p>
          <p>
            <strong>3. Xử lý ảnh bằng AI:</strong> Ảnh món ăn bạn chụp chỉ được gửi qua máy chủ bảo
            mật tới AI để ước tính calo/dinh dưỡng và không dùng cho mục đích khác.
          </p>
          <p>
            <strong>4. Quyền kiểm soát dữ liệu:</strong> Bạn có toàn quyền chỉnh sửa hoặc xóa vĩnh
            viễn dữ liệu cân nặng và bữa ăn của mình bất cứ lúc nào.
          </p>
          <p>
            <strong>5. Lưu ý tham khảo:</strong> Các chỉ số BMI, TDEE và calo AI ước tính chỉ mang
            tính hỗ trợ theo dõi cá nhân, không thay thế tư vấn y tế chuyên môn.
          </p>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none py-1">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-0.5 w-5 h-5 accent-emerald-500 shrink-0 rounded"
          />
          <span className="text-xs font-semibold leading-snug">
            Tôi đã đọc và đồng ý với Chính sách Bảo mật Thông tin Sức khỏe
          </span>
        </label>

        {errorMessage && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-500">
            {errorMessage}
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onBackToChores}
            disabled={saving}
            className="glass-pill h-12 px-5 rounded-full text-xs font-semibold transition active:scale-95 disabled:opacity-50"
          >
            Quay lại
          </button>
          <button
            type="button"
            disabled={!checked || saving}
            onClick={() => void onAccept()}
            className="btn-luminous flex-1 h-12 rounded-full disabled:opacity-40 text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? 'Đang lưu...' : 'Tiếp tục'}
          </button>
        </div>
      </div>
    </div>
  );
}
