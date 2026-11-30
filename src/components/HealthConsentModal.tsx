'use client';

import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

interface HealthConsentModalProps {
  saving: boolean;
  onAccept: () => Promise<void>;
  onBackToChores: () => void;
}

export function HealthConsentModal({
  saving,
  onAccept,
  onBackToChores,
}: HealthConsentModalProps) {
  const [checked, setChecked] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,20px)+12px)] sm:p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="w-full max-w-lg bg-white dark:bg-[#0B1215] border-t sm:border border-[#E5E7EB] dark:border-[#334155] rounded-t-3xl sm:rounded-2xl px-5 pt-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4 max-h-full overflow-y-auto">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] dark:bg-[#064E3B] text-[#059669] dark:text-[#34D399] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#059669] inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Chính sách &amp; Bảo mật thông tin
            </p>
            <h2 className="text-base font-bold text-[#111827] dark:text-[#F8FAFC]">
              Chính sách Bảo mật Thông tin Sức khỏe
            </h2>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F8F9FA] dark:bg-[#0F172A] border border-[#E5E7EB] dark:border-[#334155] p-4 space-y-2.5 text-xs leading-relaxed text-[#374151] dark:text-[#CBD5E1]">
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

        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#059669] shrink-0"
          />
          <span className="text-xs font-medium text-[#111827] dark:text-[#F8FAFC]">
            Tôi đã đọc và đồng ý với Chính sách Bảo mật Thông tin Sức khỏe
          </span>
        </label>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onBackToChores}
            className="h-11 px-4 rounded-xl border border-[#E5E7EB] dark:border-[#334155] text-xs font-semibold text-[#6B7280] dark:text-[#CBD5E1]"
          >
            Quay lại
          </button>
          <button
            type="button"
            disabled={!checked || saving}
            onClick={() => void onAccept()}
            className="flex-1 h-11 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-sm font-semibold transition"
          >
            {saving ? 'Đang lưu...' : 'Tiếp tục'}
          </button>
        </div>
      </div>
    </div>
  );
}
