import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DESK_ID,
  DISTRICT_NAME,
  OFFICE_NAME,
  PORTAL_TITLE,
  formatOfficerName,
  formatShiftDateWindow,
  getFilenameDateTimeStamp,
  type DeoSchedule,
  type ShiftName,
} from '../types/caa';

interface DeoSchedulePdfParams {
  schedules: DeoSchedule[];
  shiftFilter: 'all' | ShiftName;
  dateFilter: string;
  generatedBy: string;
}

type RGB = [number, number, number];

const NAVY: RGB = [30, 58, 138];
const BLUE: RGB = [29, 78, 216];
const CYAN: RGB = [14, 116, 144];
const AMBER: RGB = [180, 83, 9];
const EMERALD: RGB = [4, 120, 87];
const SLATE_DARK: RGB = [15, 23, 42];
const SLATE_MID: RGB = [71, 85, 105];
const SLATE_LIGHT: RGB = [248, 250, 252];
const BORDER_COLOR: RGB = [203, 213, 225];

function getLastTableY(doc: jsPDF, fallback: number): number {
  const anyDoc = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return anyDoc.lastAutoTable?.finalY ?? fallback;
}

function formatStatusLabel(status: DeoSchedule['status']): string {
  if (status === 'on_duty') return 'On Duty';
  if (status === 'completed') return 'Completed';
  return 'Scheduled';
}

export function exportDeoSchedulePdf({
  schedules,
  shiftFilter,
  dateFilter,
  generatedBy,
}: DeoSchedulePdfParams): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const now = new Date();
  const generatedLabel = now.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // Top Header Banner
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 27, 'F');
  doc.setFillColor(...AMBER);
  doc.rect(0, 27, pageWidth, 1.4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('DEO SHIFT SCHEDULE & STAGE TARGETS', 14, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(219, 234, 254);
  doc.text(
    `${PORTAL_TITLE}  |  ${OFFICE_NAME}, ${DISTRICT_NAME}  |  Desk ID: ${DESK_ID}`,
    14,
    18
  );

  const filterSummary = `Shift: ${shiftFilter === 'all' ? 'All Shifts' : shiftFilter}  |  Date: ${
    dateFilter || 'All Dates'
  }`;
  doc.text(filterSummary, 14, 23.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`Prepared By: ${generatedBy}`, pageWidth - 14, 12, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(219, 234, 254);
  doc.text(`Generated: ${generatedLabel}`, pageWidth - 14, 18, { align: 'right' });
  doc.text(`Total Scheduled Shifts: ${schedules.length.toLocaleString('en-IN')}`, pageWidth - 14, 23.5, {
    align: 'right',
  });

  // Compute KPI Totals
  const morningCount = schedules.filter((s) => s.shift === 'Morning').length;
  const dayCount = schedules.filter((s) => s.shift === 'Day').length;
  const eveningCount = schedules.filter((s) => s.shift === 'Evening').length;
  const nightCount = schedules.filter((s) => s.shift === 'Night').length;

  const sumScanDone = schedules.reduce((acc, s) => acc + (s.scannedFiles ?? 0), 0);
  const sumScanTarget = schedules.reduce((acc, s) => acc + (s.assignedScanning ?? 0), 0);
  const sumUploadDone = schedules.reduce((acc, s) => acc + (s.uploadedFiles ?? 0), 0);
  const sumUploadTarget = schedules.reduce((acc, s) => acc + (s.assignedUploading ?? 0), 0);
  const sumFwdDone = schedules.reduce((acc, s) => acc + (s.forwardedFiles ?? 0), 0);
  const sumFwdTarget = schedules.reduce((acc, s) => acc + (s.assignedForwarding ?? 0), 0);

  const pct = (done: number, target: number) =>
    target > 0 ? `${((done / target) * 100).toFixed(1)}%` : '0.0%';

  // 4-Card KPI Summary Strip
  const kpiY = 33;
  const gap = 4;
  const cardW = (pageWidth - 28 - gap * 3) / 4;
  const cardH = 19;

  const kpis: {
    label: string;
    value: string;
    sub: string;
    accent: RGB;
  }[] = [
    {
      label: 'SCHEDULED DEO SHIFTS',
      value: schedules.length.toLocaleString('en-IN'),
      sub: `M: ${morningCount} · Day: ${dayCount} · Eve: ${eveningCount} · Night: ${nightCount}`,
      accent: NAVY,
    },
    {
      label: 'SCANNED (DONE / TARGET)',
      value: `${sumScanDone.toLocaleString('en-IN')} / ${sumScanTarget.toLocaleString('en-IN')}`,
      sub: `${pct(sumScanDone, sumScanTarget)} Scanning target achieved`,
      accent: BLUE,
    },
    {
      label: 'UPLOADED (DONE / TARGET)',
      value: `${sumUploadDone.toLocaleString('en-IN')} / ${sumUploadTarget.toLocaleString('en-IN')}`,
      sub: `${pct(sumUploadDone, sumUploadTarget)} Uploading target achieved`,
      accent: CYAN,
    },
    {
      label: 'FORWARDED TO SIB (DONE / TARGET)',
      value: `${sumFwdDone.toLocaleString('en-IN')} / ${sumFwdTarget.toLocaleString('en-IN')}`,
      sub: `${pct(sumFwdDone, sumFwdTarget)} Auto-synced from Uploading`,
      accent: AMBER,
    },
  ];

  kpis.forEach((card, idx) => {
    const cx = 14 + idx * (cardW + gap);
    doc.setFillColor(...SLATE_LIGHT);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, kpiY, cardW, cardH, 2, 2, 'FD');

    doc.setFillColor(...card.accent);
    doc.rect(cx, kpiY, 2.2, cardH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...card.accent);
    doc.text(card.label, cx + 5, kpiY + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...SLATE_DARK);
    doc.text(card.value, cx + 5, kpiY + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_MID);
    doc.text(card.sub, cx + 5, kpiY + 16.5);
  });

  // Roster Table
  const tableStartY = kpiY + cardH + 6;
  const rows = schedules.map((item, idx) => {
    const workstationRemarks = [item.workstation, item.remarks].filter(Boolean).join(' · ') || '—';
    const shiftTiming = `${item.shift}\n${formatShiftDateWindow(item.shift, item.scheduleDate)}`;
    return [
      String(idx + 1),
      item.scheduleDate,
      shiftTiming,
      item.deoName,
      formatOfficerName(item.iasOfficer),
      item.duties.join(', '),
      `${(item.scannedFiles ?? 0).toLocaleString('en-IN')} / ${(item.assignedScanning ?? 0).toLocaleString('en-IN')}`,
      `${(item.uploadedFiles ?? 0).toLocaleString('en-IN')} / ${(item.assignedUploading ?? 0).toLocaleString('en-IN')}`,
      `${(item.forwardedFiles ?? 0).toLocaleString('en-IN')} / ${(item.assignedForwarding ?? 0).toLocaleString('en-IN')}`,
      formatStatusLabel(item.status),
      workstationRemarks,
    ];
  });

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: 14, right: 14, bottom: 24 },
    head: [
      [
        'Sl',
        'Date',
        'Shift',
        'DEO Full Name',
        'IAS Officer Lot',
        'Assigned Duties',
        'Scanned (Done/Tgt)',
        'Uploaded (Done/Tgt)',
        'Forwarded (Done/Tgt)',
        'Status',
        'Workstation & Remarks',
      ],
    ],
    body: rows,
    foot: [
      [
        '',
        'TOTAL',
        `${schedules.length} Shifts`,
        '',
        '',
        '',
        `${sumScanDone.toLocaleString('en-IN')} / ${sumScanTarget.toLocaleString('en-IN')}`,
        `${sumUploadDone.toLocaleString('en-IN')} / ${sumUploadTarget.toLocaleString('en-IN')}`,
        `${sumFwdDone.toLocaleString('en-IN')} / ${sumFwdTarget.toLocaleString('en-IN')}`,
        '',
        '',
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 2.3,
      textColor: SLATE_DARK,
      lineColor: BORDER_COLOR,
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.4,
      halign: 'left',
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 7.6,
    },
    alternateRowStyles: {
      fillColor: SLATE_LIGHT,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 20, fontStyle: 'bold' },
      2: { cellWidth: 32 },
      3: { cellWidth: 30, fontStyle: 'bold' },
      4: { cellWidth: 30 },
      5: { cellWidth: 26 },
      6: { cellWidth: 24, halign: 'right', textColor: BLUE, fontStyle: 'bold' },
      7: { cellWidth: 24, halign: 'right', textColor: CYAN, fontStyle: 'bold' },
      8: { cellWidth: 24, halign: 'right', textColor: AMBER, fontStyle: 'bold' },
      9: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      10: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 9) {
        const val = String(data.cell.raw || '');
        if (val === 'Completed') data.cell.styles.textColor = EMERALD;
        else if (val === 'On Duty') data.cell.styles.textColor = AMBER;
        else data.cell.styles.textColor = BLUE;
      }
      if (data.section === 'head' && [6, 7, 8].includes(data.column.index)) {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'foot' && [6, 7, 8].includes(data.column.index)) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  // Official Sign-Off Strip
  let sigY = getLastTableY(doc, tableStartY + 30) + 16;
  if (sigY > pageHeight - 24) {
    doc.addPage();
    sigY = 34;
  }

  const sigCols = [
    { title: 'CAA Nodal In-Charge', sub: OFFICE_NAME },
    { title: 'Amit Ghosh, BDO', sub: 'Ranaghat-I Development Block, Nadia' },
    { title: 'Submitted To', sub: 'District Magistrate, Nadia / IAS Nodal' },
  ];
  const sigSpan = (pageWidth - 28) / 3;
  sigCols.forEach((col, i) => {
    const sx = 14 + i * sigSpan;
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.3);
    doc.line(sx, sigY, sx + 62, sigY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_DARK);
    doc.text(col.title, sx, sigY + 4.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_MID);
    doc.text(col.sub, sx, sigY + 8.5);
  });

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(14, pageHeight - 11, pageWidth - 14, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${PORTAL_TITLE} · DEO Shift Schedule · ${OFFICE_NAME}, ${DISTRICT_NAME}`,
      14,
      pageHeight - 6.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - 14, pageHeight - 6.5, { align: 'right' });
  }

  const filename = `CAA DEO Shift Schedule-${getFilenameDateTimeStamp()}.pdf`;
  doc.save(filename);
  return filename;
}
