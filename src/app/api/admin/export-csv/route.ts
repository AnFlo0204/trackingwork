import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { getAuthenticatedProfile } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { formatIsoToVn, getVnDateParts } from '@/lib/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
};

function qualityLabel(status: string | null | undefined): { text: string; color: string } {
  switch (status) {
    case 'ok':
      return { text: 'Đạt tốt', color: 'FF059669' };
    case 'flagged':
      return { text: 'Cần xem lại', color: 'FFD97706' };
    case 'reopened':
      return { text: 'Làm lại', color: 'FFDC2626' };
    default:
      return { text: 'Hoàn thành', color: 'FF0F172A' };
  }
}

export async function GET() {
  const me = await getAuthenticatedProfile();
  if (!me || me.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const [logsRes, profilesRes, choresRes] = await Promise.all([
    supabase
      .from('chore_logs')
      .select(
        'id, chore_id, profile_id, chore_title_snapshot, points_awarded, bonus_awarded, quality_status, proof_url, server_timestamp',
      )
      .order('server_timestamp', { ascending: false })
      .limit(5000),
    supabase
      .from('profiles')
      .select('id, username, display_name, current_balance, is_active')
      .order('display_name', { ascending: true }),
    supabase.from('chores').select('id, title'),
  ]);

  const profiles = profilesRes.data || [];
  const logs = logsRes.data || [];

  const profileMap = new Map<string, { name: string; balance: number }>();
  for (const p of profiles) {
    profileMap.set(p.id, {
      name: p.display_name || p.username,
      balance: Number(p.current_balance || 0),
    });
  }
  const choreMap = new Map<string, string>();
  for (const c of choresRes.data || []) {
    choreMap.set(c.id, c.title);
  }

  // Aggregate per-member stats
  const summaryMap = new Map<
    string,
    { name: string; count: number; points: number; bonus: number; balance: number }
  >();
  for (const p of profiles) {
    if (!p.is_active) continue;
    summaryMap.set(p.id, {
      name: p.display_name || p.username,
      count: 0,
      points: 0,
      bonus: 0,
      balance: Number(p.current_balance || 0),
    });
  }

  for (const row of logs) {
    if (row.quality_status === 'reopened') continue;
    const entry = summaryMap.get(row.profile_id);
    if (entry) {
      entry.count += 1;
      entry.points += Number(row.points_awarded || 0);
      entry.bonus += Number(row.bonus_awarded || 0);
    }
  }

  const rankedSummary = Array.from(summaryMap.values()).sort(
    (a, b) => b.points - a.points || b.count - a.count || a.name.localeCompare(b.name, 'vi'),
  );

  const nowIso = new Date().toISOString();
  const vnNowStr = formatIsoToVn(nowIso);
  const vnDateFile = getVnDateParts(Date.now()).dateStr;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'trackingwork';
  wb.created = new Date();

  // =========================================================================
  // SHEET 1: TỔNG QUAN THÀNH VIÊN
  // =========================================================================
  const wsSummary = wb.addWorksheet('Tổng quan thành viên', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  wsSummary.columns = [
    { key: 'rank', width: 10 },
    { key: 'name', width: 26 },
    { key: 'count', width: 18 },
    { key: 'points', width: 16 },
    { key: 'bonus', width: 22 },
    { key: 'balance', width: 22 },
  ];

  // Title Banner
  wsSummary.mergeCells('A1:F1');
  const titleCell = wsSummary.getCell('A1');
  titleCell.value = 'BÁO CÁO TỔNG HỢP VIỆC NHÀ — TRACKINGWORK';
  titleCell.font = { name: 'Segoe UI', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
  wsSummary.getRow(1).height = 34;

  // Subtitle
  wsSummary.mergeCells('A2:F2');
  const subCell = wsSummary.getCell('A2');
  subCell.value = `Thời điểm xuất báo cáo (Giờ Việt Nam): ${vnNowStr}  •  Tổng số lượt ghi nhận: ${logs.length.toLocaleString('vi-VN')}`;
  subCell.font = { name: 'Segoe UI', size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  wsSummary.getRow(2).height = 22;

  wsSummary.getRow(3).height = 8;

  // Header Row
  const sumHeader = wsSummary.getRow(4);
  sumHeader.values = [
    'Hạng',
    'Thành viên',
    'Số việc đã làm',
    'Tổng điểm',
    'Tiền thưởng (VNĐ)',
    'Số dư ví quỹ (VNĐ)',
  ];
  sumHeader.height = 28;
  sumHeader.eachCell((cell) => {
    cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });

  let totCount = 0;
  let totPoints = 0;
  let totBonus = 0;
  let totBalance = 0;

  rankedSummary.forEach((item, idx) => {
    totCount += item.count;
    totPoints += item.points;
    totBonus += item.bonus;
    totBalance += item.balance;

    const r = wsSummary.addRow([
      idx + 1,
      item.name,
      item.count,
      item.points,
      item.bonus,
      item.balance,
    ]);
    r.height = 24;
    const isZebra = idx % 2 === 1;
    r.eachCell((cell, colNumber) => {
      cell.font = {
        name: 'Segoe UI',
        size: 10.5,
        bold: colNumber === 2 || colNumber === 4,
        color: { argb: colNumber === 4 ? 'FF059669' : 'FF0F172A' },
      };
      if (isZebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.border = THIN_BORDER;
      if (colNumber === 1) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 2) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0';
      }
    });
  });

  // Total Footer Row
  const totalRow = wsSummary.addRow([
    '',
    'TỔNG CỘNG',
    totCount,
    totPoints,
    totBonus,
    totBalance,
  ]);
  totalRow.height = 28;
  totalRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FF065F46' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
    cell.border = THIN_BORDER;
    if (colNumber >= 3) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = '#,##0';
    } else {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  // =========================================================================
  // SHEET 2: LỊCH SỬ CHI TIẾT
  // =========================================================================
  const wsLogs = wb.addWorksheet('Lịch sử chi tiết', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  wsLogs.columns = [
    { key: 'stt', width: 8 },
    { key: 'time', width: 22 },
    { key: 'member', width: 20 },
    { key: 'chore', width: 28 },
    { key: 'points', width: 12 },
    { key: 'bonus', width: 18 },
    { key: 'status', width: 16 },
    { key: 'photo', width: 16 },
  ];

  wsLogs.mergeCells('A1:H1');
  const logTitle = wsLogs.getCell('A1');
  logTitle.value = 'LỊCH SỬ HOÀN THÀNH VIỆC NHÀ CHI TIẾT';
  logTitle.font = { name: 'Segoe UI', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  logTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  logTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };
  wsLogs.getRow(1).height = 32;

  wsLogs.mergeCells('A2:H2');
  const logSub = wsLogs.getCell('A2');
  logSub.value = `Cập nhật lúc: ${vnNowStr} (UTC+7)  •  Bấm vào "Xem ảnh" ở cột cuối để mở ảnh xác thực`;
  logSub.font = { name: 'Segoe UI', size: 10, italic: true, color: { argb: 'FF475569' } };
  logSub.alignment = { vertical: 'middle', horizontal: 'center' };
  logSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  wsLogs.getRow(2).height = 22;

  wsLogs.getRow(3).height = 8;

  const logHeader = wsLogs.getRow(4);
  logHeader.values = [
    'STT',
    'Thời gian (Giờ VN)',
    'Thành viên',
    'Công việc',
    'Điểm',
    'Thưởng (VNĐ)',
    'Trạng thái',
    'Ảnh xác thực',
  ];
  logHeader.height = 28;
  logHeader.eachCell((cell) => {
    cell.font = { name: 'Segoe UI', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = THIN_BORDER;
  });

  wsLogs.autoFilter = 'A4:H4';

  logs.forEach((row, idx) => {
    const q = qualityLabel(row.quality_status);
    const r = wsLogs.addRow([
      idx + 1,
      formatIsoToVn(row.server_timestamp),
      profileMap.get(row.profile_id)?.name || '',
      choreMap.get(row.chore_id) || row.chore_title_snapshot || '',
      Number(row.points_awarded || 0),
      Number(row.bonus_awarded || 0),
      q.text,
      row.proof_url ? { text: 'Xem ảnh', hyperlink: row.proof_url } : '',
    ]);
    r.height = 23;
    const isZebra = idx % 2 === 1;

    r.eachCell((cell, colNumber) => {
      if (isZebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.border = THIN_BORDER;

      if (colNumber === 1 || colNumber === 2) {
        cell.font = { name: 'Segoe UI', size: 10, color: { argb: 'FF334155' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 3 || colNumber === 4) {
        cell.font = { name: 'Segoe UI', size: 10, bold: colNumber === 3, color: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      } else if (colNumber === 5 || colNumber === 6) {
        cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FF059669' } };
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0';
      } else if (colNumber === 7) {
        cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: q.color } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 8) {
        cell.font = { name: 'Segoe UI', size: 10, underline: true, color: { argb: 'FF0284C7' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });
  });

  const buffer = await wb.xlsx.writeBuffer();

  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="bao-cao-viec-nha-${vnDateFile}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
