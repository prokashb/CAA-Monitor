import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DESK_ID,
  DISTRICT_NAME,
  IAS_BASELINES,
  OFFICE_NAME,
  PIPELINE_STAGES,
  PORTAL_TITLE,
  formatReportDateDisplay,
  getFilenameDateTimeStamp,
  type DeskPipelineFields,
  type DeskState,
  type ExcelReconciliationSummary,
  type IasOfficerKey,
  type PipelineStageKey,
  type StakeholderUnit,
} from '../types/caa';
import type { DmForwardingSummary } from './firestoreStore';

export interface PipelineBoardPdfParams {
  desk: DeskState;
  officerFilter: 'combined' | IasOfficerKey;
  activeUnit: StakeholderUnit;
  excelSummary?: ExcelReconciliationSummary;
  dmSummary: DmForwardingSummary;
}

type RGB = [number, number, number];

const NAVY: RGB = [30, 58, 138];
const AMBER_BAR: RGB = [180, 83, 9];
const TEAL_DARK: RGB = [17, 94, 89];
const TEAL_BG: RGB = [240, 253, 250];
const TEAL_BORDER: RGB = [153, 246, 228];
const CYAN_BG: RGB = [236, 254, 255];
const CYAN_BORDER: RGB = [165, 243, 252];
const CYAN_DARK: RGB = [21, 94, 117];
const EMERALD_BG: RGB = [236, 253, 245];
const EMERALD_BORDER: RGB = [167, 243, 208];
const EMERALD_DARK: RGB = [6, 95, 70];
const BLUE_BG: RGB = [239, 246, 255];
const BLUE_BORDER: RGB = [191, 219, 254];
const BLUE_DARK: RGB = [30, 64, 175];
const AMBER_BG: RGB = [255, 251, 235];
const AMBER_BORDER: RGB = [253, 230, 138];
const AMBER_DARK: RGB = [146, 64, 14];
const VIOLET_BG: RGB = [245, 243, 255];
const VIOLET_BORDER: RGB = [221, 214, 254];
const VIOLET_DARK: RGB = [91, 33, 182];
const INDIGO_BG: RGB = [238, 242, 255];
const INDIGO_BORDER: RGB = [129, 140, 248];
const INDIGO_DARK: RGB = [49, 46, 129];
const SLATE_DARK: RGB = [15, 23, 42];
const SLATE_MID: RGB = [71, 85, 105];
const SLATE_MUTED: RGB = [100, 116, 139];
const SLATE_LIGHT: RGB = [248, 250, 252];
const BORDER_COLOR: RGB = [203, 213, 225];
const TRACK_BG: RGB = [226, 232, 240];

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function fmt(n: number): string {
  return Math.max(0, Math.round(n || 0)).toLocaleString('en-IN');
}

function getLastTableY(doc: jsPDF, fallback: number): number {
  const anyDoc = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return anyDoc.lastAutoTable?.finalY ?? fallback;
}

function drawFooter(
  doc: jsPDF,
  pageWidth: number,
  pageHeight: number,
  pageNum: number,
  totalPages: number,
  generatedLabel: string
) {
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.25);
  doc.line(12, pageHeight - 10, pageWidth - 12, pageHeight - 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(
    `${PORTAL_TITLE}  |  ${OFFICE_NAME}, ${DISTRICT_NAME}  |  Desk ID: ${DESK_ID}  |  Generated: ${generatedLabel}`,
    12,
    pageHeight - 5.5
  );
  doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - 12, pageHeight - 5.5, {
    align: 'right',
  });
}

function drawSectionTitle(doc: jsPDF, title: string, x: number, y: number, accent: RGB): number {
  doc.setFillColor(...accent);
  doc.rect(x, y, 2.5, 4.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_DARK);
  doc.text(title, x + 4.5, y + 3.8);
  return y + 7.2;
}

export function exportPipelineBoardPdf({
  desk,
  officerFilter,
  activeUnit,
  excelSummary,
  dmSummary,
}: PipelineBoardPdfParams): string {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentW = pageWidth - marginX * 2;

  const now = new Date();
  const generatedLabel = now.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const activeOfficerLabel =
    officerFilter === 'suboor'
      ? IAS_BASELINES.suboor.fullName
      : officerFilter === 'saksham'
      ? IAS_BASELINES.saksham.fullName
      : 'Combined (Both IAS Officers)';

  const denominator =
    officerFilter === 'suboor'
      ? desk.suboorBaselineAttended
      : officerFilter === 'saksham'
      ? desk.sakshamBaselineAttended
      : desk.suboorBaselineAttended + desk.sakshamBaselineAttended;

  const scheduledTotal =
    officerFilter === 'suboor'
      ? desk.suboorBaselineTotal
      : officerFilter === 'saksham'
      ? desk.sakshamBaselineTotal
      : desk.suboorBaselineTotal + desk.sakshamBaselineTotal;

  const getStageValue = (stageKey: PipelineStageKey): number => {
    const meta = PIPELINE_STAGES.find((s) => s.key === stageKey)!;
    if (officerFilter === 'suboor') return desk[meta.suboorField];
    if (officerFilter === 'saksham') return desk[meta.sakshamField];
    return desk[meta.suboorField] + desk[meta.sakshamField];
  };

  // =========================================================================
  // PAGE 1 — Header, Baseline Strip, 7-Stage Cards Grid, Gate & DM Queue
  // =========================================================================

  // Banner
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(...AMBER_BAR);
  doc.rect(0, 24, pageWidth, 1.3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('7-STAGE PIPELINE STATUS REPORT', marginX, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(219, 234, 254);
  doc.text(
    `${PORTAL_TITLE}  |  ${OFFICE_NAME}, ${DISTRICT_NAME}  |  Desk ID: ${DESK_ID}`,
    marginX,
    15.8
  );
  doc.text(
    `View: ${activeOfficerLabel}  |  Report Date: ${formatReportDateDisplay(desk.reportDate)}  |  Shift: ${desk.activeShift}`,
    marginX,
    21
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`Printed By Unit: ${activeUnit}`, pageWidth - marginX, 10.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(219, 234, 254);
  doc.text(`Generated: ${generatedLabel}`, pageWidth - marginX, 15.8, { align: 'right' });
  doc.text(
    `Last Updated By: ${desk.lastUpdatedBy || 'Portal Admin'}`,
    pageWidth - marginX,
    21,
    { align: 'right' }
  );

  // Baseline Strip (strictly scoped to selected officer when not combined)
  let y = 29;
  if (officerFilter === 'combined') {
    const stripGap = 3.5;
    const stripW = (contentW - stripGap * 2) / 3;
    const stripItems = [
      {
        label: 'Combined (Both IAS Officers)',
        val: `${fmt(desk.suboorBaselineAttended + desk.sakshamBaselineAttended)} Attended`,
        sub: `of ${fmt(desk.suboorBaselineTotal + desk.sakshamBaselineTotal)} Total Hearings`,
        active: true,
      },
      {
        label: IAS_BASELINES.suboor.fullName,
        val: `${fmt(desk.suboorBaselineAttended)} Attended`,
        sub: `of ${fmt(desk.suboorBaselineTotal)} Total Hearings`,
        active: false,
      },
      {
        label: IAS_BASELINES.saksham.fullName,
        val: `${fmt(desk.sakshamBaselineAttended)} Attended`,
        sub: `of ${fmt(desk.sakshamBaselineTotal)} Total Hearings`,
        active: false,
      },
    ];
    stripItems.forEach((item, i) => {
      const x = marginX + i * (stripW + stripGap);
      doc.setFillColor(...(item.active ? BLUE_BG : SLATE_LIGHT));
      doc.setDrawColor(...(item.active ? NAVY : BORDER_COLOR));
      doc.setLineWidth(item.active ? 0.55 : 0.25);
      doc.roundedRect(x, y, stripW, 12.5, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', item.active ? 'bold' : 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...(item.active ? NAVY : SLATE_MID));
      doc.text(item.label + (item.active ? '  [ACTIVE VIEW]' : ''), x + 3, y + 4.4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      doc.setTextColor(...SLATE_DARK);
      doc.text(item.val, x + 3, y + 9.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(item.sub, x + stripW - 3, y + 9.4, { align: 'right' });
    });
  } else {
    const stripGap = 3.5;
    const stripW = (contentW - stripGap * 2) / 3;
    const attendancePct =
      scheduledTotal > 0 ? ((denominator / scheduledTotal) * 100).toFixed(1) : '0.0';
    const absentTotal = Math.max(0, scheduledTotal - denominator);
    const singleStripItems = [
      {
        label: `${activeOfficerLabel} - Total Scheduled Hearings`,
        val: `${fmt(scheduledTotal)} Hearings`,
        sub: 'Assigned Hearing Baseline',
        bg: SLATE_LIGHT,
        border: BORDER_COLOR,
        labelCol: SLATE_MID,
      },
      {
        label: `${activeOfficerLabel} - Attended Hearings`,
        val: `${fmt(denominator)} Attended`,
        sub: `${attendancePct}% attendance rate`,
        bg: BLUE_BG,
        border: NAVY,
        labelCol: NAVY,
      },
      {
        label: `${activeOfficerLabel} - Absent / Not Attended`,
        val: `${fmt(absentTotal)} Files`,
        sub: 'Scheduled minus Attended',
        bg: AMBER_BG,
        border: AMBER_BORDER,
        labelCol: AMBER_DARK,
      },
    ];
    singleStripItems.forEach((item, i) => {
      const x = marginX + i * (stripW + stripGap);
      doc.setFillColor(...item.bg);
      doc.setDrawColor(...item.border);
      doc.setLineWidth(i === 1 ? 0.55 : 0.28);
      doc.roundedRect(x, y, stripW, 12.5, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...item.labelCol);
      doc.text(item.label, x + 3, y + 4.4);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      doc.setTextColor(...SLATE_DARK);
      doc.text(item.val, x + 3, y + 9.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(item.sub, x + stripW - 3, y + 9.4, { align: 'right' });
    });
  }

  // 7-Stage Progression Cards Grid (4 cols x 2 rows)
  y = drawSectionTitle(
    doc,
    `7-Stage Progression Overview - ${activeOfficerLabel}`,
    marginX,
    y + 16,
    NAVY
  );

  const cardCols = 4;
  const cardGapX = 4;
  const cardGapY = 4;
  const cardW = (contentW - cardGapX * (cardCols - 1)) / cardCols;
  const cardH = 33.5;

  const sibReportVal =
    officerFilter === 'suboor'
      ? desk.suboorSibReport
      : officerFilter === 'saksham'
      ? desk.sakshamSibReport
      : desk.suboorSibReport + desk.sakshamSibReport;

  const spDcpReportVal =
    officerFilter === 'suboor'
      ? desk.suboorSpDcpReport
      : officerFilter === 'saksham'
      ? desk.sakshamSpDcpReport
      : desk.suboorSpDcpReport + desk.sakshamSpDcpReport;

  PIPELINE_STAGES.forEach((stage, idx) => {
    const col = idx % cardCols;
    const row = Math.floor(idx / cardCols);
    const x = marginX + col * (cardW + cardGapX);
    const cy = y + row * (cardH + cardGapY);

    const val = getStageValue(stage.key);
    const prevVal = idx === 0 ? denominator : getStageValue(PIPELINE_STAGES[idx - 1].key);
    const backlog = Math.max(0, prevVal - val);
    const pct = Math.min(100, (val / Math.max(1, denominator)) * 100);
    const rgb = hexToRgb(stage.colorHex);

    // Card frame
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.28);
    doc.roundedRect(x, cy, cardW, cardH, 1.8, 1.8, 'FD');

    // Top color bar
    doc.setFillColor(...rgb);
    doc.rect(x, cy, cardW, 1.5, 'F');

    // Stage order & unit
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...rgb);
    doc.text(`Stage 0${stage.order}`, x + 3.2, cy + 5.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(stage.ownerUnit, x + cardW - 3.2, cy + 5.6, { align: 'right' });

    // Stage label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE_DARK);
    doc.text(stage.label, x + 3.2, cy + 10.6, { maxWidth: cardW - 6.4 });

    // Value & %
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fmt(val), x + 3.2, cy + 17.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...rgb);
    doc.text(`${pct.toFixed(1)}% of attended`, x + cardW - 3.2, cy + 17.2, { align: 'right' });

    // Progress bar
    const barX = x + 3.2;
    const barY = cy + 19.6;
    const barW = cardW - 6.4;
    doc.setFillColor(...TRACK_BG);
    doc.roundedRect(barX, barY, barW, 2.2, 1, 1, 'F');
    if (pct > 0) {
      doc.setFillColor(...rgb);
      doc.roundedRect(barX, barY, Math.max(1.2, (barW * pct) / 100), 2.2, 1, 1, 'F');
    }

    // Sub-note band
    if (stage.key === 'sib_investigated') {
      doc.setFillColor(...TEAL_BG);
      doc.setDrawColor(...TEAL_BORDER);
      doc.setLineWidth(0.2);
      doc.roundedRect(barX, cy + 23.1, barW, 4.7, 0.8, 0.8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(...TEAL_DARK);
      doc.text(`04A. SIB: ${fmt(sibReportVal)}`, barX + 1.8, cy + 26.3);
      doc.text(`04B. SP/DCP: ${fmt(spDcpReportVal)}`, barX + barW - 1.8, cy + 26.3, {
        align: 'right',
      });
    } else if (stage.key === 'forwarded_dm' && dmSummary.totalArchived > 0) {
      doc.setFillColor(...EMERALD_BG);
      doc.setDrawColor(...EMERALD_BORDER);
      doc.setLineWidth(0.2);
      doc.roundedRect(barX, cy + 23.1, barW, 4.7, 0.8, 0.8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(...EMERALD_DARK);
      doc.text(`Not Granted: ${fmt(dmSummary.forwardedDmNotGranted)}`, barX + 1.8, cy + 26.3);
      doc.setTextColor(...INDIGO_DARK);
      doc.text(`Pending Fwd: ${fmt(dmSummary.pendingForwardToDm)}`, barX + barW - 1.8, cy + 26.3, {
        align: 'right',
      });
    } else if (stage.key === 'citizenship_granted' && dmSummary.totalArchived > 0) {
      doc.setFillColor(...AMBER_BG);
      doc.setDrawColor(...AMBER_BORDER);
      doc.setLineWidth(0.2);
      doc.roundedRect(barX, cy + 23.1, barW, 4.7, 0.8, 0.8, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...AMBER_DARK);
      doc.text(
        `Included in Fwd to DM (${fmt(dmSummary.alreadyForwardedAll)} total)`,
        barX + 1.8,
        cy + 26.3
      );
    }

    // Pending from prior stage footer
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('Pending from prior stage', x + 3.2, cy + 31.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(...AMBER_DARK);
    doc.text(`${fmt(backlog)} files`, x + cardW - 3.2, cy + 31.2, { align: 'right' });
  });

  // 8th slot: Summary Card
  const sumX = marginX + 3 * (cardW + cardGapX);
  const sumY = y + (cardH + cardGapY);
  doc.setFillColor(...SLATE_LIGHT);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.roundedRect(sumX, sumY, cardW, cardH, 1.8, 1.8, 'FD');
  doc.setFillColor(...NAVY);
  doc.rect(sumX, sumY, cardW, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...NAVY);
  doc.text('ATTENDED BASELINE SUMMARY', sumX + 3.2, sumY + 5.8);

  const absentGap = Math.max(0, scheduledTotal - denominator);
  const summaryRows = [
    ['Total Hearings', fmt(scheduledTotal), SLATE_DARK],
    ['Attended (Base)', fmt(denominator), BLUE_DARK],
    ['Absent / Not Attended', fmt(absentGap), AMBER_DARK],
    ['04A. SIB Reports', fmt(sibReportVal), TEAL_DARK],
    ['04B. SP/DCP Reports', fmt(spDcpReportVal), CYAN_DARK],
    ['Citizenship Granted', fmt(getStageValue('citizenship_granted')), EMERALD_DARK],
  ] as const;

  summaryRows.forEach(([lbl, v, col], idx) => {
    const ry = sumY + 11.2 + idx * 3.85;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...SLATE_MID);
    doc.text(lbl, sumX + 3.2, ry);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...col);
    doc.text(v, sumX + cardW - 3.2, ry, { align: 'right' });
  });

  y += cardH * 2 + cardGapY + 5;

  // Stage 04 Verification Gate Section (if Excel summary exists)
  const sibSum =
    excelSummary && excelSummary.hasRecords
      ? officerFilter === 'suboor'
        ? excelSummary.suboor.sibSummary
        : officerFilter === 'saksham'
        ? excelSummary.saksham.sibSummary
        : excelSummary.combinedSibSummary
      : null;

  if (sibSum) {
    y = drawSectionTitle(
      doc,
      'Stage 04 Verification Gate -> Next Stage (Derived from Uploaded Excel)',
      marginX,
      y,
      TEAL_DARK
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      'Old cases (SIB received <= Sep 2026) forward to Stage 5 Screening with SIB Report alone. New cases forward only when BOTH SIB & SP/DCP Reports are received.',
      marginX,
      y + 0.5
    );
    y += 3.2;

    const gateCards: {
      title: string;
      val: string;
      sub: string;
      bg: RGB;
      border: RGB;
      labelCol: RGB;
      valCol: RGB;
    }[] = [
      {
        title: '04A. SIB Report',
        val: fmt(sibSum.sibReportCount),
        sub: 'Excel + DB mapped',
        bg: TEAL_BG,
        border: TEAL_BORDER,
        labelCol: TEAL_DARK,
        valCol: SLATE_DARK,
      },
      {
        title: '04B. SP/DCP Report',
        val: fmt(sibSum.spDcpReportCount),
        sub: 'Excel + DB mapped',
        bg: CYAN_BG,
        border: CYAN_BORDER,
        labelCol: CYAN_DARK,
        valCol: SLATE_DARK,
      },
      {
        title: 'Old Cases (<= Sep 2026)',
        val: fmt(sibSum.oldCasesSep2026Count),
        sub: 'SIB only -> Screening',
        bg: EMERALD_BG,
        border: EMERALD_BORDER,
        labelCol: EMERALD_DARK,
        valCol: EMERALD_DARK,
      },
      {
        title: 'New: Both Received',
        val: fmt(sibSum.otherCasesBothCompleteCount),
        sub: 'SIB + SP/DCP -> Screening',
        bg: BLUE_BG,
        border: BLUE_BORDER,
        labelCol: BLUE_DARK,
        valCol: BLUE_DARK,
      },
      {
        title: 'Held: Missing SP/DCP',
        val: fmt(sibSum.pendingSpDcpCount),
        sub: `Pending SIB: ${fmt(sibSum.pendingSibCount)}`,
        bg: AMBER_BG,
        border: AMBER_BORDER,
        labelCol: AMBER_DARK,
        valCol: AMBER_DARK,
      },
      {
        title: 'Next Stage Cleared',
        val: fmt(sibSum.readyForNextStageCount),
        sub: `In Screening/DM: ${fmt(sibSum.alreadyAdvancedCount)}`,
        bg: VIOLET_BG,
        border: VIOLET_BORDER,
        labelCol: VIOLET_DARK,
        valCol: VIOLET_DARK,
      },
    ];

    const gGap = 3;
    const gW = (contentW - gGap * 5) / 6;
    const gH = 19.5;
    gateCards.forEach((gc, idx) => {
      const gx = marginX + idx * (gW + gGap);
      doc.setFillColor(...gc.bg);
      doc.setDrawColor(...gc.border);
      doc.setLineWidth(0.28);
      doc.roundedRect(gx, y, gW, gH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...gc.labelCol);
      doc.text(gc.title, gx + 2.5, y + 4.8, { maxWidth: gW - 5 });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...gc.valCol);
      doc.text(gc.val, gx + 2.5, y + 11.8);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.1);
      doc.setTextColor(...gc.labelCol);
      doc.text(gc.sub, gx + 2.5, y + 16.5, { maxWidth: gW - 5 });
    });

    y += gH + 5;
  }

  // DM Forwarding Status & Pending Queue (if archived Excel records exist)
  if (dmSummary.totalArchived > 0) {
    y = drawSectionTitle(
      doc,
      'DM Forwarding Status & Pending Queue (Excluding Already Forwarded & Granted)',
      marginX,
      y,
      INDIGO_DARK
    );

    const dmGap = 3.5;
    const dmW = (contentW - dmGap * 3) / 4;
    const dmH = 20;
    const dmCards: {
      title: string;
      val: string;
      sub: string;
      bg: RGB;
      border: RGB;
      borderWidth: number;
      labelCol: RGB;
      valCol: RGB;
    }[] = [
      {
        title: 'Citizenship Granted',
        val: fmt(dmSummary.citizenshipGranted),
        sub: 'Already forwarded to DM & granted',
        bg: AMBER_BG,
        border: AMBER_BORDER,
        borderWidth: 0.28,
        labelCol: AMBER_DARK,
        valCol: AMBER_DARK,
      },
      {
        title: 'Forwarded to DM - Not Granted',
        val: fmt(dmSummary.forwardedDmNotGranted),
        sub: 'Already forwarded - awaiting grant',
        bg: EMERALD_BG,
        border: EMERALD_BORDER,
        borderWidth: 0.28,
        labelCol: EMERALD_DARK,
        valCol: EMERALD_DARK,
      },
      {
        title: 'Total Already Forwarded to DM',
        val: fmt(dmSummary.alreadyForwardedAll),
        sub: `Granted (${fmt(dmSummary.citizenshipGranted)}) + Not Granted (${fmt(dmSummary.forwardedDmNotGranted)})`,
        bg: SLATE_LIGHT,
        border: BORDER_COLOR,
        borderWidth: 0.28,
        labelCol: SLATE_DARK,
        valCol: SLATE_DARK,
      },
      {
        title: 'Pending to Forward to DM',
        val: fmt(dmSummary.pendingForwardToDm),
        sub: `Old: ${fmt(dmSummary.pendingForwardOld)} | New Both: ${fmt(dmSummary.pendingForwardNewBoth)}${
          dmSummary.pendingForwardOtherScreening > 0
            ? ` | Other: ${fmt(dmSummary.pendingForwardOtherScreening)}`
            : ''
        }`,
        bg: INDIGO_BG,
        border: INDIGO_BORDER,
        borderWidth: 0.65,
        labelCol: INDIGO_DARK,
        valCol: INDIGO_DARK,
      },
    ];

    dmCards.forEach((dc, idx) => {
      const dx = marginX + idx * (dmW + dmGap);
      doc.setFillColor(...dc.bg);
      doc.setDrawColor(...dc.border);
      doc.setLineWidth(dc.borderWidth);
      doc.roundedRect(dx, y, dmW, dmH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...dc.labelCol);
      doc.text(dc.title, dx + 3, y + 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.8);
      doc.setTextColor(...dc.valCol);
      doc.text(dc.val, dx + 3, y + 12.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...dc.labelCol);
      doc.text(dc.sub, dx + 3, y + 17.2, { maxWidth: dmW - 6 });
    });

    y += dmH + 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...SLATE_MID);
    doc.text(
      `Reconciliation: Total Archived (${fmt(dmSummary.totalArchived)}) = Already Fwd DM (${fmt(
        dmSummary.alreadyForwardedAll
      )}) + Pending to Fwd DM (${fmt(dmSummary.pendingForwardToDm)})${
        dmSummary.onHoldCount > 0 ? ` + On Hold (${fmt(dmSummary.onHoldCount)})` : ''
      } + Earlier Stages / Awaiting Reports (${fmt(dmSummary.earlierStagesNotReady)})`,
      marginX,
      y + 1
    );
  }

  // =========================================================================
  // PAGE 2 — 7-Stage Pipeline Matrix (Strictly scoped to selected officer)
  // =========================================================================
  doc.addPage('a4', 'landscape');

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 16, 'F');
  doc.setFillColor(...AMBER_BAR);
  doc.rect(0, 16, pageWidth, 1.1, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    officerFilter === 'combined'
      ? 'OFFICER-WISE 7-STAGE PIPELINE MATRIX'
      : `7-STAGE PIPELINE MATRIX - ${activeOfficerLabel.toUpperCase()}`,
    marginX,
    10
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(219, 234, 254);
  doc.text(
    `${OFFICE_NAME}, ${DISTRICT_NAME}  |  Report Date: ${formatReportDateDisplay(desk.reportDate)}  |  Shift: ${desk.activeShift}`,
    pageWidth - marginX,
    10,
    { align: 'right' }
  );

  let p2y = 23;
  p2y = drawSectionTitle(
    doc,
    officerFilter === 'combined'
      ? 'Officer-Wise 7-Stage Pipeline Matrix (Including Stage 04A SIB Report & Stage 04B SP/DCP Report)'
      : `${activeOfficerLabel} - 7-Stage Pipeline Matrix (Including Stage 04A SIB Report & Stage 04B SP/DCP Report)`,
    marginX,
    p2y,
    NAVY
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(
    officerFilter === 'combined'
      ? "Live figures synchronized across Ranaghat-I BDO Office, IAS Nodal, and DEO desks. Percentages are calculated against each officer's Attended Hearing baseline."
      : `Exclusive officer-wise report for ${activeOfficerLabel}. Percentages are calculated against ${activeOfficerLabel}'s Attended Hearing baseline (${fmt(denominator)}).`,
    marginX,
    p2y + 0.5
  );
  p2y += 4;

  type MatrixRow = {
    cells: string[];
    isSubRow?: boolean;
  };

  const matrixRows: MatrixRow[] = [];
  const isSingleOfficer = officerFilter !== 'combined';

  if (isSingleOfficer) {
    const officerFieldKey = officerFilter === 'suboor' ? 'suboorField' : 'sakshamField';
    const sibFieldKey: keyof DeskPipelineFields =
      officerFilter === 'suboor' ? 'suboorSibReport' : 'sakshamSibReport';
    const spDcpFieldKey: keyof DeskPipelineFields =
      officerFilter === 'suboor' ? 'suboorSpDcpReport' : 'sakshamSpDcpReport';
    const excelSibSum =
      officerFilter === 'suboor'
        ? excelSummary?.suboor.sibSummary
        : excelSummary?.saksham.sibSummary;

    PIPELINE_STAGES.forEach((stage, idx) => {
      const val = desk[stage[officerFieldKey]];
      const prevVal =
        idx === 0 ? denominator : desk[PIPELINE_STAGES[idx - 1][officerFieldKey]];
      const backlog = Math.max(0, prevVal - val);
      const pct = ((val / Math.max(1, denominator)) * 100).toFixed(1);

      matrixRows.push({
        cells: [
          `0${stage.order}. ${stage.label}`,
          stage.ownerUnit,
          fmt(val),
          `${pct}%`,
          `${fmt(backlog)} files`,
        ],
      });

      if (stage.key === 'sib_investigated') {
        const subCats: {
          code: string;
          label: string;
          unit: string;
          field: keyof DeskPipelineFields;
          excelCount: number;
        }[] = [
          {
            code: '04A.',
            label: 'SIB Report (Old Cases <= Sep 2026 & New)',
            unit: 'SIB Office',
            field: sibFieldKey,
            excelCount: excelSibSum?.sibReportCount ?? 0,
          },
          {
            code: '04B.',
            label: 'SP/DCP Report (Required for > Sep 2026 Cases)',
            unit: 'SP / DCP Office',
            field: spDcpFieldKey,
            excelCount: excelSibSum?.spDcpReportCount ?? 0,
          },
        ];

        for (const sc of subCats) {
          const scVal = desk[sc.field];
          const scPct = ((scVal / Math.max(1, denominator)) * 100).toFixed(1);
          matrixRows.push({
            isSubRow: true,
            cells: [
              `     ${sc.code} ${sc.label}`,
              sc.unit,
              `${fmt(scVal)}${excelSummary?.hasRecords && sc.excelCount > 0 ? ` (XL ${fmt(sc.excelCount)})` : ''}`,
              `${scPct}%`,
              '-',
            ],
          });
        }
      }
    });

    const singleBody = [
      ['Baseline: Total Scheduled Hearings', 'IAS Nodal', fmt(scheduledTotal), '-', '-'],
      [
        'Baseline: Attended Hearings (100%)',
        'IAS Nodal',
        fmt(denominator),
        '100.0%',
        `${fmt(Math.max(0, scheduledTotal - denominator))} absent`,
      ],
      ...matrixRows.map((r) => r.cells),
    ];

    autoTable(doc, {
      startY: p2y,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'Pipeline Stage',
          'Lead Unit',
          activeOfficerLabel,
          '% of Attended',
          'Pending from Prior Stage',
        ],
      ],
      body: singleBody,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.6,
        cellPadding: { top: 3.6, bottom: 3.6, left: 4.5, right: 4.5 },
        lineColor: BORDER_COLOR,
        lineWidth: 0.22,
        textColor: SLATE_DARK,
        valign: 'middle',
      },
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.6,
      },
      columnStyles: {
        0: { cellWidth: 112, halign: 'left' },
        1: { cellWidth: 40, halign: 'left' },
        2: { cellWidth: 46, halign: 'right', fontStyle: 'bold' },
        3: { cellWidth: 30, halign: 'right' },
        4: { cellWidth: 45, halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'head' && data.column.index >= 2) {
          data.cell.styles.halign = 'right';
          return;
        }
        if (data.section === 'body') {
          if (data.row.index === 0 || data.row.index === 1) {
            data.cell.styles.fillColor = SLATE_LIGHT;
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = data.row.index === 1 ? NAVY : SLATE_MID;
            return;
          }
          const meta = matrixRows[data.row.index - 2];
          if (!meta) return;
          if (meta.isSubRow) {
            data.cell.styles.fillColor = TEAL_BG;
            data.cell.styles.textColor = TEAL_DARK;
            data.cell.styles.fontSize = 7.8;
          } else {
            if (data.column.index === 0) data.cell.styles.fontStyle = 'bold';
            if (data.column.index === 2) data.cell.styles.textColor = NAVY;
            if (data.column.index === 4) data.cell.styles.textColor = AMBER_DARK;
          }
        }
      },
    });
  } else {
    for (const stage of PIPELINE_STAGES) {
      const subVal = desk[stage.suboorField];
      const sakVal = desk[stage.sakshamField];
      const comb = subVal + sakVal;
      const subPct = ((subVal / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1);
      const sakPct = ((sakVal / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1);

      matrixRows.push({
        cells: [
          `0${stage.order}. ${stage.label}`,
          stage.ownerUnit,
          fmt(subVal),
          `${subPct}%`,
          fmt(sakVal),
          `${sakPct}%`,
          fmt(comb),
        ],
      });

      if (stage.key === 'sib_investigated') {
        const subCats: {
          code: string;
          label: string;
          unit: string;
          subField: keyof DeskPipelineFields;
          sakField: keyof DeskPipelineFields;
          excelSub: number;
          excelSak: number;
        }[] = [
          {
            code: '04A.',
            label: 'SIB Report (Old Cases <= Sep 2026 & New)',
            unit: 'SIB Office',
            subField: 'suboorSibReport',
            sakField: 'sakshamSibReport',
            excelSub: excelSummary?.suboor.sibSummary.sibReportCount ?? 0,
            excelSak: excelSummary?.saksham.sibSummary.sibReportCount ?? 0,
          },
          {
            code: '04B.',
            label: 'SP/DCP Report (Required for > Sep 2026 Cases)',
            unit: 'SP / DCP Office',
            subField: 'suboorSpDcpReport',
            sakField: 'sakshamSpDcpReport',
            excelSub: excelSummary?.suboor.sibSummary.spDcpReportCount ?? 0,
            excelSak: excelSummary?.saksham.sibSummary.spDcpReportCount ?? 0,
          },
        ];

        for (const sc of subCats) {
          const scSub = desk[sc.subField];
          const scSak = desk[sc.sakField];
          const scComb = scSub + scSak;
          const xlTot = sc.excelSub + sc.excelSak;
          const scSubPct = ((scSub / Math.max(1, desk.suboorBaselineAttended)) * 100).toFixed(1);
          const scSakPct = ((scSak / Math.max(1, desk.sakshamBaselineAttended)) * 100).toFixed(1);

          matrixRows.push({
            isSubRow: true,
            cells: [
              `     ${sc.code} ${sc.label}`,
              sc.unit,
              `${fmt(scSub)}${excelSummary?.hasRecords && sc.excelSub > 0 ? ` (XL ${fmt(sc.excelSub)})` : ''}`,
              `${scSubPct}%`,
              `${fmt(scSak)}${excelSummary?.hasRecords && sc.excelSak > 0 ? ` (XL ${fmt(sc.excelSak)})` : ''}`,
              `${scSakPct}%`,
              `${fmt(scComb)}${excelSummary?.hasRecords && xlTot > 0 ? ` (XL ${fmt(xlTot)})` : ''}`,
            ],
          });
        }
      }
    }

    const fullBody = [
      [
        'Baseline: Total Scheduled Hearings',
        'IAS Nodal',
        fmt(desk.suboorBaselineTotal),
        '-',
        fmt(desk.sakshamBaselineTotal),
        '-',
        fmt(desk.suboorBaselineTotal + desk.sakshamBaselineTotal),
      ],
      [
        'Baseline: Attended Hearings (100%)',
        'IAS Nodal',
        fmt(desk.suboorBaselineAttended),
        '100.0%',
        fmt(desk.sakshamBaselineAttended),
        '100.0%',
        fmt(desk.suboorBaselineAttended + desk.sakshamBaselineAttended),
      ],
      ...matrixRows.map((r) => r.cells),
    ];

    autoTable(doc, {
      startY: p2y,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'Pipeline Stage',
          'Lead Unit',
          IAS_BASELINES.suboor.fullName,
          'Suboor %',
          IAS_BASELINES.saksham.fullName,
          'Saksham %',
          'Combined Total',
        ],
      ],
      body: fullBody,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.4,
        cellPadding: { top: 3.4, bottom: 3.4, left: 4, right: 4 },
        lineColor: BORDER_COLOR,
        lineWidth: 0.22,
        textColor: SLATE_DARK,
        valign: 'middle',
      },
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.4,
      },
      columnStyles: {
        0: { cellWidth: 96, halign: 'left' },
        1: { cellWidth: 34, halign: 'left' },
        2: { cellWidth: 34, halign: 'right' },
        3: { cellWidth: 22, halign: 'right' },
        4: { cellWidth: 34, halign: 'right' },
        5: { cellWidth: 22, halign: 'right' },
        6: { cellWidth: 31, halign: 'right', fontStyle: 'bold' },
      },
      didParseCell: (data) => {
        if (data.section === 'head') {
          if (data.column.index >= 2) {
            data.cell.styles.halign = 'right';
          }
          return;
        }
        if (data.section === 'body') {
          if (data.row.index === 0 || data.row.index === 1) {
            data.cell.styles.fillColor = SLATE_LIGHT;
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = data.row.index === 1 ? NAVY : SLATE_MID;
            return;
          }
          const meta = matrixRows[data.row.index - 2];
          if (!meta) return;
          if (meta.isSubRow) {
            data.cell.styles.fillColor = TEAL_BG;
            data.cell.styles.textColor = TEAL_DARK;
            data.cell.styles.fontSize = 7.6;
            if (data.column.index === 6) {
              data.cell.styles.fontStyle = 'bold';
            }
          } else {
            if (data.column.index === 0) {
              data.cell.styles.fontStyle = 'bold';
            }
            if (data.column.index === 6) {
              data.cell.styles.textColor = NAVY;
            }
          }
        }
      },
    });
  }

  // Optional Verification & DM Notes Box below the matrix
  const afterTableY = getLastTableY(doc, p2y + 90) + 8;
  if (afterTableY + 28 < pageHeight - 12) {
    doc.setFillColor(...SLATE_LIGHT);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.28);
    doc.roundedRect(marginX, afterTableY, contentW, 24, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...NAVY);
    doc.text('STAGE PROGRESSION & DM FORWARDING NOTES', marginX + 4, afterTableY + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...SLATE_MID);
    const notes = [
      '1. Stage 04 Verification Gate: Old cases (SIB Report received on or before September 2026) proceed to Stage 05 Screening with SIB Report alone. New cases (> September 2026) require BOTH SIB Report (04A) and SP/DCP Report (04B).',
      '2. Citizenship Granted & DM Forwarding: All Citizenship Granted cases are already included within total Forwarded to DM cases. Pending to Forward to DM excludes both already-forwarded and granted cases.',
      `3. Snapshot Source: Printed from the 7-Stage Pipeline page (${activeOfficerLabel} view). Last live desk update by ${
        desk.lastUpdatedBy || 'Portal Admin'
      } (${desk.lastUpdatedUnit}).`,
    ];
    notes.forEach((line, i) => {
      doc.text(line, marginX + 4, afterTableY + 10.6 + i * 4.4, { maxWidth: contentW - 8 });
    });

    // Signature lines at bottom right of page 2
    const sigY = pageHeight - 24;
    doc.setDrawColor(...SLATE_MUTED);
    doc.setLineWidth(0.25);
    doc.line(marginX + 6, sigY, marginX + 68, sigY);
    doc.line(pageWidth - marginX - 68, sigY, pageWidth - marginX - 6, sigY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_DARK);
    doc.text('Prepared By / Monitoring Officer', marginX + 37, sigY + 4, { align: 'center' });
    doc.text('Block Development Officer / Nodal Officer', pageWidth - marginX - 37, sigY + 4, {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(`${OFFICE_NAME}, ${DISTRICT_NAME}`, pageWidth - marginX - 37, sigY + 7.6, {
      align: 'center',
    });
  }

  // Footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawFooter(doc, pageWidth, pageHeight, p, totalPages, generatedLabel);
  }

  const officerTag =
    officerFilter === 'suboor' ? 'Suboor' : officerFilter === 'saksham' ? 'Saksham' : 'Combined';
  const filename = `CAA_7_Stage_Pipeline_${officerTag}_${getFilenameDateTimeStamp()}.pdf`;
  doc.save(filename);
  return filename;
}
