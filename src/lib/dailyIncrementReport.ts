import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  APPLICANT_CATEGORIES,
  DESK_ID,
  DISTRICT_NAME,
  IAS_BASELINES,
  OFFICE_NAME,
  PORTAL_TITLE,
  createEmptyOfficerCategoryBreakdown,
  deriveDmForwardingStatusFromDesk,
  formatDmyDate,
  formatExactTimestamp,
  getFilenameDateTimeStamp,
  getNextIsoDate,
  type DeskState,
  type ExcelReconciliationSummary,
  type MorningSnapshot,
  type OfficerCategoryBreakdown,
} from '../types/caa';

export interface ResolvedCategoryReport {
  suboor: OfficerCategoryBreakdown;
  saksham: OfficerCategoryBreakdown;
  combined: OfficerCategoryBreakdown;
  source: 'excel_live' | 'desk_synced' | 'baseline_derived';
}

function sumOfficerCategories(b: OfficerCategoryBreakdown): number {
  return APPLICANT_CATEGORIES.reduce((acc, c) => acc + (b[c.id]?.total ?? 0), 0);
}

function combineOfficerCategoryBreakdowns(
  suboor: OfficerCategoryBreakdown,
  saksham: OfficerCategoryBreakdown
): OfficerCategoryBreakdown {
  const combined = createEmptyOfficerCategoryBreakdown();
  for (const cat of APPLICANT_CATEGORIES) {
    const s = suboor[cat.id];
    const k = saksham[cat.id];
    const total = s.total + k.total;
    const attended = s.attended + k.attended;
    combined[cat.id] = {
      total,
      attended,
      absent: s.absent + k.absent,
      pending: Math.max(0, total - attended),
    };
  }
  return combined;
}

function buildBaselineDerivedBreakdown(
  scheduledTotal: number,
  attended: number
): OfficerCategoryBreakdown {
  const out = createEmptyOfficerCategoryBreakdown();
  const safeAttended = Math.max(0, Math.min(scheduledTotal, attended));
  const safePending = Math.max(0, scheduledTotal - safeAttended);
  out.normal = {
    total: safeAttended,
    attended: safeAttended,
    absent: 0,
    pending: 0,
  };
  out.rescheduled_normal = {
    total: safePending,
    attended: 0,
    absent: safePending,
    pending: safePending,
  };
  return out;
}

export function resolveDailyIncrementCategorySummary(
  desk: DeskState,
  excelSummary?: ExcelReconciliationSummary
): ResolvedCategoryReport {
  if (excelSummary?.hasRecords) {
    return {
      suboor: excelSummary.suboor.categoryBreakdown,
      saksham: excelSummary.saksham.categoryBreakdown,
      combined: excelSummary.combinedCategoryBreakdown,
      source: 'excel_live',
    };
  }

  if (desk.categorySummary) {
    const totalCount =
      sumOfficerCategories(desk.categorySummary.suboor) +
      sumOfficerCategories(desk.categorySummary.saksham);
    if (totalCount > 0) {
      return {
        suboor: desk.categorySummary.suboor,
        saksham: desk.categorySummary.saksham,
        combined: combineOfficerCategoryBreakdowns(
          desk.categorySummary.suboor,
          desk.categorySummary.saksham
        ),
        source: 'desk_synced',
      };
    }
  }

  const suboor = buildBaselineDerivedBreakdown(
    desk.suboorBaselineTotal,
    desk.suboorBaselineAttended
  );
  const saksham = buildBaselineDerivedBreakdown(
    desk.sakshamBaselineTotal,
    desk.sakshamBaselineAttended
  );
  return {
    suboor,
    saksham,
    combined: combineOfficerCategoryBreakdowns(suboor, saksham),
    source: 'baseline_derived',
  };
}

export interface DailyIncrementMetric {
  opening: number;
  closing: number;
  increment: number;
}

export interface OfficerIncrementSummary {
  recordedAttendance: number;
  scheduledTotal: number;
  pendingHearing: number;
  scanning: DailyIncrementMetric;
  uploading: DailyIncrementMetric;
  forwardedSib: DailyIncrementMetric;
  forwardedDm: DailyIncrementMetric;
  citizenshipGranted: DailyIncrementMetric;
  pendingScanning: number;
  pendingUploading: number;
  scanCompletionPct: number;
  pendingScanningPct: number;
  uploadCompletionPct: number;
  pendingUploadingPct: number;
}

export interface DailyIncrementCycle {
  id: string;
  fromDate: string; // YYYY-MM-DD (Morning Shift Start)
  toDate: string; // YYYY-MM-DD (Next Morning Shift Start)
  periodLabel: string;
  shortLabel: string;
  isLiveCurrent: boolean;
  openingCapturedAtIso: string;
  closingCapturedAtIso: string;
  suboor: OfficerIncrementSummary;
  saksham: OfficerIncrementSummary;
  combined: OfficerIncrementSummary;
}

function makeMetric(opening: number, closing: number): DailyIncrementMetric {
  return {
    opening,
    closing,
    increment: closing - opening,
  };
}

function makeOfficerSummary(params: {
  recordedAttendance: number;
  scheduledTotal: number;
  oScan: number;
  cScan: number;
  oUp: number;
  cUp: number;
  oSib: number;
  cSib: number;
  oDm: number;
  cDm: number;
  oGr: number;
  cGr: number;
  overridePendingHearing?: number;
  overridePendingScan?: number;
  overridePendingUpload?: number;
}): OfficerIncrementSummary {
  const {
    recordedAttendance,
    scheduledTotal,
    oScan,
    cScan,
    oUp,
    cUp,
    oSib,
    cSib,
    oDm,
    cDm,
    oGr,
    cGr,
    overridePendingHearing,
    overridePendingScan,
    overridePendingUpload,
  } = params;
  const pendingHearing =
    overridePendingHearing !== undefined
      ? overridePendingHearing
      : Math.max(0, scheduledTotal - recordedAttendance);
  const pendingScanning =
    overridePendingScan !== undefined
      ? overridePendingScan
      : Math.max(0, recordedAttendance - cScan);
  const pendingUploading =
    overridePendingUpload !== undefined
      ? overridePendingUpload
      : Math.max(0, recordedAttendance - cUp);
  const denom = Math.max(1, recordedAttendance);
  return {
    recordedAttendance,
    scheduledTotal,
    pendingHearing,
    scanning: makeMetric(oScan, cScan),
    uploading: makeMetric(oUp, cUp),
    forwardedSib: makeMetric(oSib, cSib),
    forwardedDm: makeMetric(oDm, cDm),
    citizenshipGranted: makeMetric(oGr, cGr),
    pendingScanning,
    pendingUploading,
    scanCompletionPct: Math.min(100, (cScan / denom) * 100),
    pendingScanningPct: Math.min(100, (pendingScanning / denom) * 100),
    uploadCompletionPct: Math.min(100, (cUp / denom) * 100),
    pendingUploadingPct: Math.min(100, (pendingUploading / denom) * 100),
  };
}

export function buildDailyIncrementCycles(
  morningSnapshots: MorningSnapshot[],
  desk: DeskState
): {
  sortedSnapshots: MorningSnapshot[];
  cycles: DailyIncrementCycle[];
  activeCycle: DailyIncrementCycle;
} {
  const sortedSnapshots: MorningSnapshot[] =
    morningSnapshots.length > 0
      ? [...morningSnapshots]
          .map((s) => ({
            ...s,
            suboorForwardedDm: Number(s.suboorForwardedDm) || 0,
            suboorCitizenshipGranted: Number(s.suboorCitizenshipGranted) || 0,
            sakshamForwardedDm: Number(s.sakshamForwardedDm) || 0,
            sakshamCitizenshipGranted: Number(s.sakshamCitizenshipGranted) || 0,
          }))
          .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate))
      : [
          {
            id: 'msnap_20261209_live',
            deskId: DESK_ID,
            snapshotDate: '2026-12-09',
            shiftLabel: 'Morning Shift Start (6:00 AM)',
            suboorScanning: desk.suboorScanning,
            suboorUploading: desk.suboorUploading,
            suboorForwardedSib: desk.suboorForwardedSib,
            suboorForwardedDm: desk.suboorForwardedDm,
            suboorCitizenshipGranted: desk.suboorCitizenshipGranted,
            sakshamScanning: desk.sakshamScanning,
            sakshamUploading: desk.sakshamUploading,
            sakshamForwardedSib: desk.sakshamForwardedSib,
            sakshamForwardedDm: desk.sakshamForwardedDm,
            sakshamCitizenshipGranted: desk.sakshamCitizenshipGranted,
            capturedBy: 'System Baseline (Current Report)',
            capturedAtIso: desk.updatedAtIso || new Date().toISOString(),
            source: 'auto_baseline',
            remarks: 'Initial Morning Shift Started Report (09-12-2026)',
          },
        ];

  const suboorAttended = Math.max(0, desk.suboorBaselineAttended);
  const sakshamAttended = Math.max(0, desk.sakshamBaselineAttended);
  const suboorTotal = Math.max(0, desk.suboorBaselineTotal);
  const sakshamTotal = Math.max(0, desk.sakshamBaselineTotal);

  type FiveTuple = [number, number, number, number, number];

  const buildCycle = (
    id: string,
    fromDate: string,
    toDate: string,
    isLiveCurrent: boolean,
    openingIso: string,
    closingIso: string,
    s: {
      subO: FiveTuple;
      subC: FiveTuple;
      sakO: FiveTuple;
      sakC: FiveTuple;
    }
  ): DailyIncrementCycle => {
    const suboor = makeOfficerSummary({
      recordedAttendance: suboorAttended,
      scheduledTotal: suboorTotal,
      oScan: s.subO[0],
      cScan: s.subC[0],
      oUp: s.subO[1],
      cUp: s.subC[1],
      oSib: s.subO[2],
      cSib: s.subC[2],
      oDm: s.subO[3],
      cDm: s.subC[3],
      oGr: s.subO[4],
      cGr: s.subC[4],
    });
    const saksham = makeOfficerSummary({
      recordedAttendance: sakshamAttended,
      scheduledTotal: sakshamTotal,
      oScan: s.sakO[0],
      cScan: s.sakC[0],
      oUp: s.sakO[1],
      cUp: s.sakC[1],
      oSib: s.sakO[2],
      cSib: s.sakC[2],
      oDm: s.sakO[3],
      cDm: s.sakC[3],
      oGr: s.sakO[4],
      cGr: s.sakC[4],
    });
    const combined = makeOfficerSummary({
      recordedAttendance: suboorAttended + sakshamAttended,
      scheduledTotal: suboorTotal + sakshamTotal,
      oScan: s.subO[0] + s.sakO[0],
      cScan: s.subC[0] + s.sakC[0],
      oUp: s.subO[1] + s.sakO[1],
      cUp: s.subC[1] + s.sakC[1],
      oSib: s.subO[2] + s.sakO[2],
      cSib: s.subC[2] + s.sakC[2],
      oDm: s.subO[3] + s.sakO[3],
      cDm: s.subC[3] + s.sakC[3],
      oGr: s.subO[4] + s.sakO[4],
      cGr: s.subC[4] + s.sakC[4],
      overridePendingHearing: suboor.pendingHearing + saksham.pendingHearing,
      overridePendingScan: suboor.pendingScanning + saksham.pendingScanning,
      overridePendingUpload: suboor.pendingUploading + saksham.pendingUploading,
    });

    return {
      id,
      fromDate,
      toDate,
      periodLabel: isLiveCurrent
        ? `${formatDmyDate(fromDate)} Morning → ${formatDmyDate(toDate)} Morning (Live)`
        : `${formatDmyDate(fromDate)} Morning → ${formatDmyDate(toDate)} Morning`,
      shortLabel: isLiveCurrent
        ? `${formatDmyDate(fromDate).slice(0, 5)} → Live`
        : `${formatDmyDate(fromDate).slice(0, 5)} → ${formatDmyDate(toDate).slice(0, 5)}`,
      isLiveCurrent,
      openingCapturedAtIso: openingIso,
      closingCapturedAtIso: closingIso,
      suboor,
      saksham,
      combined,
    };
  };

  const cycles: DailyIncrementCycle[] = [];

  for (let i = 0; i < sortedSnapshots.length - 1; i += 1) {
    const start = sortedSnapshots[i];
    const end = sortedSnapshots[i + 1];
    cycles.push(
      buildCycle(
        `cycle_${start.snapshotDate}_${end.snapshotDate}`,
        start.snapshotDate,
        end.snapshotDate,
        false,
        start.capturedAtIso,
        end.capturedAtIso,
        {
          subO: [
            start.suboorScanning,
            start.suboorUploading,
            start.suboorForwardedSib,
            start.suboorForwardedDm,
            start.suboorCitizenshipGranted,
          ],
          subC: [
            end.suboorScanning,
            end.suboorUploading,
            end.suboorForwardedSib,
            end.suboorForwardedDm,
            end.suboorCitizenshipGranted,
          ],
          sakO: [
            start.sakshamScanning,
            start.sakshamUploading,
            start.sakshamForwardedSib,
            start.sakshamForwardedDm,
            start.sakshamCitizenshipGranted,
          ],
          sakC: [
            end.sakshamScanning,
            end.sakshamUploading,
            end.sakshamForwardedSib,
            end.sakshamForwardedDm,
            end.sakshamCitizenshipGranted,
          ],
        }
      )
    );
  }

  const latest = sortedSnapshots[sortedSnapshots.length - 1];
  const nextMorningDate = getNextIsoDate(latest.snapshotDate);
  const activeCycle = buildCycle(
    `cycle_${latest.snapshotDate}_live`,
    latest.snapshotDate,
    nextMorningDate,
    true,
    latest.capturedAtIso,
    desk.updatedAtIso || new Date().toISOString(),
    {
      subO: [
        latest.suboorScanning,
        latest.suboorUploading,
        latest.suboorForwardedSib,
        latest.suboorForwardedDm,
        latest.suboorCitizenshipGranted,
      ],
      subC: [
        desk.suboorScanning,
        desk.suboorUploading,
        desk.suboorForwardedSib,
        desk.suboorForwardedDm,
        desk.suboorCitizenshipGranted,
      ],
      sakO: [
        latest.sakshamScanning,
        latest.sakshamUploading,
        latest.sakshamForwardedSib,
        latest.sakshamForwardedDm,
        latest.sakshamCitizenshipGranted,
      ],
      sakC: [
        desk.sakshamScanning,
        desk.sakshamUploading,
        desk.sakshamForwardedSib,
        desk.sakshamForwardedDm,
        desk.sakshamCitizenshipGranted,
      ],
    }
  );
  cycles.push(activeCycle);

  return {
    sortedSnapshots,
    cycles,
    activeCycle,
  };
}

export function formatSignedIncrement(val: number): string {
  if (val > 0) return `+${val.toLocaleString('en-IN')}`;
  return val.toLocaleString('en-IN');
}

export interface DailyLedgerTotals {
  suboor: {
    scanningIncrement: number;
    uploadingIncrement: number;
    forwardedSibIncrement: number;
    forwardedDmIncrement: number;
    citizenshipGrantedIncrement: number;
    pendingScanning: number;
    pendingUploading: number;
    scheduledTotal: number;
    recordedAttendance: number;
    pendingHearing: number;
  };
  saksham: {
    scanningIncrement: number;
    uploadingIncrement: number;
    forwardedSibIncrement: number;
    forwardedDmIncrement: number;
    citizenshipGrantedIncrement: number;
    pendingScanning: number;
    pendingUploading: number;
    scheduledTotal: number;
    recordedAttendance: number;
    pendingHearing: number;
  };
  combined: {
    scanningIncrement: number;
    uploadingIncrement: number;
    forwardedSibIncrement: number;
    forwardedDmIncrement: number;
    citizenshipGrantedIncrement: number;
    pendingScanning: number;
    pendingUploading: number;
    scheduledTotal: number;
    recordedAttendance: number;
    pendingHearing: number;
  };
}

export function computeDailyLedgerTotals(cycles: DailyIncrementCycle[]): DailyLedgerTotals {
  const latest = cycles[cycles.length - 1];
  return {
    suboor: {
      scanningIncrement: cycles.reduce((sum, c) => sum + c.suboor.scanning.increment, 0),
      uploadingIncrement: cycles.reduce((sum, c) => sum + c.suboor.uploading.increment, 0),
      forwardedSibIncrement: cycles.reduce((sum, c) => sum + c.suboor.forwardedSib.increment, 0),
      forwardedDmIncrement: cycles.reduce((sum, c) => sum + c.suboor.forwardedDm.increment, 0),
      citizenshipGrantedIncrement: cycles.reduce(
        (sum, c) => sum + c.suboor.citizenshipGranted.increment,
        0
      ),
      pendingScanning: latest ? latest.suboor.pendingScanning : 0,
      pendingUploading: latest ? latest.suboor.pendingUploading : 0,
      scheduledTotal: latest ? latest.suboor.scheduledTotal : 0,
      recordedAttendance: latest ? latest.suboor.recordedAttendance : 0,
      pendingHearing: latest ? latest.suboor.pendingHearing : 0,
    },
    saksham: {
      scanningIncrement: cycles.reduce((sum, c) => sum + c.saksham.scanning.increment, 0),
      uploadingIncrement: cycles.reduce((sum, c) => sum + c.saksham.uploading.increment, 0),
      forwardedSibIncrement: cycles.reduce((sum, c) => sum + c.saksham.forwardedSib.increment, 0),
      forwardedDmIncrement: cycles.reduce((sum, c) => sum + c.saksham.forwardedDm.increment, 0),
      citizenshipGrantedIncrement: cycles.reduce(
        (sum, c) => sum + c.saksham.citizenshipGranted.increment,
        0
      ),
      pendingScanning: latest ? latest.saksham.pendingScanning : 0,
      pendingUploading: latest ? latest.saksham.pendingUploading : 0,
      scheduledTotal: latest ? latest.saksham.scheduledTotal : 0,
      recordedAttendance: latest ? latest.saksham.recordedAttendance : 0,
      pendingHearing: latest ? latest.saksham.pendingHearing : 0,
    },
    combined: {
      scanningIncrement: cycles.reduce((sum, c) => sum + c.combined.scanning.increment, 0),
      uploadingIncrement: cycles.reduce((sum, c) => sum + c.combined.uploading.increment, 0),
      forwardedSibIncrement: cycles.reduce((sum, c) => sum + c.combined.forwardedSib.increment, 0),
      forwardedDmIncrement: cycles.reduce((sum, c) => sum + c.combined.forwardedDm.increment, 0),
      citizenshipGrantedIncrement: cycles.reduce(
        (sum, c) => sum + c.combined.citizenshipGranted.increment,
        0
      ),
      pendingScanning: latest ? latest.combined.pendingScanning : 0,
      pendingUploading: latest ? latest.combined.pendingUploading : 0,
      scheduledTotal: latest ? latest.combined.scheduledTotal : 0,
      recordedAttendance: latest ? latest.combined.recordedAttendance : 0,
      pendingHearing: latest ? latest.combined.pendingHearing : 0,
    },
  };
}

type RGB = [number, number, number];
const NAVY: RGB = [30, 58, 138];
const BLUE: RGB = [29, 78, 216];
const TEAL: RGB = [15, 118, 110];
const CYAN: RGB = [8, 145, 178];
const AMBER: RGB = [180, 83, 9];
const ROSE: RGB = [190, 18, 60];
const EMERALD: RGB = [5, 150, 105];
const INDIGO: RGB = [67, 56, 202];
const SLATE_DARK: RGB = [15, 23, 42];
const SLATE_MID: RGB = [71, 85, 105];
const SLATE_LIGHT: RGB = [248, 250, 252];
const BORDER_COLOR: RGB = [203, 213, 225];

function getLastTableY(doc: jsPDF, fallback: number): number {
  const anyDoc = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return anyDoc.lastAutoTable?.finalY ?? fallback;
}

/**
 * Generates a strict SINGLE-PAGE A4 Landscape Executive Daily Increment Report PDF
 * focused on Mohd Suboor Khan, IAS & Saksham Bhatia, IAS current-day morning increments
 * for Scanning, Uploading, SIB Forwarding, Forwarded to DM, Citizenship Granted, and Pendency.
 */
export function exportDailyIncrementPdf(params: {
  morningSnapshots: MorningSnapshot[];
  desk: DeskState;
  excelSummary?: ExcelReconciliationSummary;
  selectedCycleId?: string;
  generatedBy: string;
}): string {
  const { morningSnapshots, desk, excelSummary, selectedCycleId, generatedBy } = params;
  const { cycles, activeCycle } = buildDailyIncrementCycles(morningSnapshots, desk);
  const focusCycle =
    (selectedCycleId ? cycles.find((c) => c.id === selectedCycleId) : null) ?? activeCycle;
  const categoryReport = resolveDailyIncrementCategorySummary(desk, excelSummary);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 11;
  const contentW = pageWidth - marginX * 2;
  const nowLabel = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // 1. Compact Institutional Header Banner (20mm)
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 19.8, 'F');
  doc.setFillColor(...AMBER);
  doc.rect(0, 19.8, pageWidth, 1.1, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('DAILY MORNING-TO-MORNING INCREMENT REPORT', marginX, 8.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(219, 234, 254);
  doc.text(
    `${PORTAL_TITLE}  |  ${OFFICE_NAME}, ${DISTRICT_NAME}  |  Desk ID: ${DESK_ID}`,
    marginX,
    13.6
  );
  doc.text(
    `Reporting Cycle: ${formatDmyDate(focusCycle.fromDate)} Morning (6:00 AM) to ${formatDmyDate(focusCycle.toDate)} Morning${focusCycle.isLiveCurrent ? ' (Live Current Day)' : ' (Completed 24h)'}`,
    marginX,
    17.8
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`Prepared By: ${generatedBy}`, pageWidth - marginX, 8.6, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(219, 234, 254);
  doc.text(`Generated: ${nowLabel}`, pageWidth - marginX, 13.6, { align: 'right' });
  doc.text(
    `DM: ${focusCycle.combined.forwardedDm.closing.toLocaleString('en-IN')} (${formatSignedIncrement(focusCycle.combined.forwardedDm.increment)}) | Granted: ${focusCycle.combined.citizenshipGranted.closing.toLocaleString('en-IN')} | Not Granted: ${deriveDmForwardingStatusFromDesk(desk).forwardedDmNotGranted.toLocaleString('en-IN')} | Pending Fwd DM: ${deriveDmForwardingStatusFromDesk(desk).pendingForwardToDm.toLocaleString('en-IN')}`,
    pageWidth - marginX,
    17.8,
    { align: 'right' }
  );

  // 2. Side-by-Side Executive Focus Cards: Mohd Suboor Khan, IAS & Saksham Bhatia, IAS (36mm height)
  const cardY = 23.0;
  const cardGap = 5.5;
  const cardW = (contentW - cardGap) / 2;
  const cardH = 36;

  const officerCards: {
    name: string;
    accent: RGB;
    bgTint: RGB;
    summary: OfficerIncrementSummary;
  }[] = [
    {
      name: IAS_BASELINES.suboor.fullName,
      accent: BLUE,
      bgTint: [239, 246, 255],
      summary: focusCycle.suboor,
    },
    {
      name: IAS_BASELINES.saksham.fullName,
      accent: TEAL,
      bgTint: [240, 253, 250],
      summary: focusCycle.saksham,
    },
  ];

  officerCards.forEach((card, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    const s = card.summary;

    // Card frame
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cardY, cardW, cardH, 2, 2, 'FD');

    // Card top strip
    doc.setFillColor(...card.bgTint);
    doc.rect(x + 0.2, cardY + 0.2, cardW - 0.4, 8.2, 'F');
    doc.setDrawColor(...BORDER_COLOR);
    doc.line(x, cardY + 8.4, x + cardW, cardY + 8.4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...card.accent);
    doc.text(card.name, x + 3.2, cardY + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE_DARK);
    doc.text(
      `Hearing: ${s.scheduledTotal.toLocaleString('en-IN')} | Attend: ${s.recordedAttendance.toLocaleString('en-IN')} | Pend. Hrg: ${s.pendingHearing.toLocaleString('en-IN')}`,
      x + cardW - 3.2,
      cardY + 5.6,
      { align: 'right' }
    );

    // 4 Primary Metric Columns inside each officer card
    const colW = cardW / 4;
    const cols: {
      title: string;
      main: string;
      sub: string;
      color: RGB;
    }[] = [
      {
        title: 'SCANNING INC.',
        main: formatSignedIncrement(s.scanning.increment),
        sub: `${s.scanning.opening.toLocaleString('en-IN')} -> ${s.scanning.closing.toLocaleString('en-IN')}`,
        color: BLUE,
      },
      {
        title: 'UPLOADING INC.',
        main: formatSignedIncrement(s.uploading.increment),
        sub: `${s.uploading.opening.toLocaleString('en-IN')} -> ${s.uploading.closing.toLocaleString('en-IN')}`,
        color: CYAN,
      },
      {
        title: 'PENDING SCANNING',
        main: s.pendingScanning.toLocaleString('en-IN'),
        sub: `${s.scanCompletionPct.toFixed(1)}% scanned`,
        color: AMBER,
      },
      {
        title: 'PENDING UPLOADING',
        main: s.pendingUploading.toLocaleString('en-IN'),
        sub: `${s.uploadCompletionPct.toFixed(1)}% uploaded`,
        color: ROSE,
      },
    ];

    cols.forEach((col, cIdx) => {
      const cx = x + cIdx * colW;
      if (cIdx > 0) {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(cx, cardY + 9.4, cx, cardY + 26.8);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.7);
      doc.setTextColor(...SLATE_MID);
      doc.text(col.title, cx + 2.6, cardY + 12.6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.8);
      doc.setTextColor(...col.color);
      doc.text(col.main, cx + 2.6, cardY + 20.0);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.7);
      doc.setTextColor(...SLATE_MID);
      doc.text(col.sub, cx + 2.6, cardY + 25.0);
    });

    // Bottom Strip: Forwarded to SIB, Forwarded to DM & Citizenship Granted
    const footerStripY = cardY + 27.2;
    doc.setFillColor(...SLATE_LIGHT);
    doc.rect(x + 0.2, footerStripY, cardW - 0.4, cardH - 27.4, 'F');
    doc.setDrawColor(...BORDER_COLOR);
    doc.line(x, footerStripY, x + cardW, footerStripY);

    const subColW = cardW / 3;
    const postStageCols: {
      label: string;
      val: string;
      color: RGB;
    }[] = [
      {
        label: 'SIB FWD:',
        val: `${s.forwardedSib.closing.toLocaleString('en-IN')} (${formatSignedIncrement(s.forwardedSib.increment)})`,
        color: AMBER,
      },
      {
        label: 'FWD TO DM:',
        val: `${s.forwardedDm.closing.toLocaleString('en-IN')} (${formatSignedIncrement(s.forwardedDm.increment)})`,
        color: INDIGO,
      },
      {
        label: 'GRANTED:',
        val: `${s.citizenshipGranted.closing.toLocaleString('en-IN')} (${formatSignedIncrement(s.citizenshipGranted.increment)})`,
        color: EMERALD,
      },
    ];

    postStageCols.forEach((p, pIdx) => {
      const px = x + pIdx * subColW;
      if (pIdx > 0) {
        doc.setDrawColor(226, 232, 240);
        doc.line(px, footerStripY + 1.4, px, cardY + cardH - 1.4);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.7);
      doc.setTextColor(...SLATE_MID);
      doc.text(p.label, px + 2.6, footerStripY + 5.6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...p.color);
      doc.text(p.val, px + subColW - 2.6, footerStripY + 5.6, { align: 'right' });
    });
  });

  // 3. Main Officer Comparison Table (Total Hearing, Pending Hearing, Scanning, Uploading, SIB, Forwarded to DM, Citizenship Granted & Pendency)
  const t1Y = cardY + cardH + 3.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.setTextColor(...SLATE_DARK);
  doc.text(
    `1. Officer-Wise Hearing Baseline, Daily Increment, Forwarded to DM & Granted (${formatDmyDate(focusCycle.fromDate)} Morning -> ${formatDmyDate(focusCycle.toDate)} Morning)`,
    marginX,
    t1Y
  );

  const buildMainRow = (label: string, s: OfficerIncrementSummary) => [
    label,
    s.scheduledTotal.toLocaleString('en-IN'),
    s.recordedAttendance.toLocaleString('en-IN'),
    s.pendingHearing.toLocaleString('en-IN'),
    `${s.scanning.opening.toLocaleString('en-IN')}->${s.scanning.closing.toLocaleString('en-IN')}`,
    formatSignedIncrement(s.scanning.increment),
    s.pendingScanning.toLocaleString('en-IN'),
    `${s.uploading.opening.toLocaleString('en-IN')}->${s.uploading.closing.toLocaleString('en-IN')}`,
    formatSignedIncrement(s.uploading.increment),
    formatSignedIncrement(s.forwardedSib.increment),
    `${s.forwardedDm.opening.toLocaleString('en-IN')}->${s.forwardedDm.closing.toLocaleString('en-IN')}`,
    formatSignedIncrement(s.forwardedDm.increment),
    `${s.citizenshipGranted.opening.toLocaleString('en-IN')}->${s.citizenshipGranted.closing.toLocaleString('en-IN')}`,
    formatSignedIncrement(s.citizenshipGranted.increment),
    s.pendingUploading.toLocaleString('en-IN'),
    `${s.uploadCompletionPct.toFixed(1)}%`,
  ];

  const mainRows = [
    buildMainRow(IAS_BASELINES.suboor.fullName, focusCycle.suboor),
    buildMainRow(IAS_BASELINES.saksham.fullName, focusCycle.saksham),
    buildMainRow('Combined Desk Total', focusCycle.combined),
  ];

  autoTable(doc, {
    startY: t1Y + 1.8,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'IAS Hearing Officer',
        'Total Hrg',
        'Attend.',
        'Pend. Hrg',
        'Scan (AM->Now)',
        'Scan +',
        'Pend. Scan',
        'Up (AM->Now)',
        'Up +',
        'SIB +',
        'DM (AM->Now)',
        'DM +',
        'Grant (AM->Now)',
        'Grant +',
        'Pend. Up',
        'Up %',
      ],
    ],
    body: mainRows,
    styles: { fontSize: 6.1, cellPadding: 1.25, textColor: SLATE_DARK },
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 5.7 },
    columnStyles: {
      0: { cellWidth: 33, fontStyle: 'bold' },
      1: { halign: 'right', fontStyle: 'bold' },
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right', textColor: [100, 116, 139] },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold', textColor: BLUE },
      6: { halign: 'right', fontStyle: 'bold', textColor: AMBER },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold', textColor: CYAN },
      9: { halign: 'right', fontStyle: 'bold', textColor: AMBER },
      10: { halign: 'right' },
      11: { halign: 'right', fontStyle: 'bold', textColor: INDIGO },
      12: { halign: 'right' },
      13: { halign: 'right', fontStyle: 'bold', textColor: EMERALD },
      14: { halign: 'right', fontStyle: 'bold', textColor: ROSE },
      15: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === 2) {
        hookData.cell.styles.fillColor = [239, 246, 255];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // 4. Compact Day-by-Day Morning-to-Morning Increment Ledger (Capped to latest 4 cycles + Total row to guarantee strict Single-Page fit alongside Section 3)
  const t2Y = getLastTableY(doc, t1Y + 24) + 3.8;
  const recentCycles = cycles.slice(-4);
  const ledgerTotals = computeDailyLedgerTotals(recentCycles);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.setTextColor(...SLATE_DARK);
  doc.text(
    `2. Day-by-Day Morning-to-Morning Increment Ledger (Showing ${recentCycles.length} of ${cycles.length} Recorded Day Cycle${cycles.length === 1 ? '' : 's'})`,
    marginX,
    t2Y
  );

  const historyRows = [
    ...recentCycles.map((c) => [
      `${formatDmyDate(c.fromDate).slice(0, 5)} -> ${formatDmyDate(c.toDate).slice(0, 5)}${c.isLiveCurrent ? ' (Live)' : ''}`,
      formatSignedIncrement(c.suboor.scanning.increment),
      formatSignedIncrement(c.suboor.uploading.increment),
      formatSignedIncrement(c.suboor.forwardedDm.increment),
      formatSignedIncrement(c.suboor.citizenshipGranted.increment),
      c.suboor.pendingScanning.toLocaleString('en-IN'),
      c.suboor.pendingUploading.toLocaleString('en-IN'),
      formatSignedIncrement(c.saksham.scanning.increment),
      formatSignedIncrement(c.saksham.uploading.increment),
      formatSignedIncrement(c.saksham.forwardedDm.increment),
      formatSignedIncrement(c.saksham.citizenshipGranted.increment),
      c.saksham.pendingScanning.toLocaleString('en-IN'),
      c.saksham.pendingUploading.toLocaleString('en-IN'),
      formatSignedIncrement(c.combined.scanning.increment),
      formatSignedIncrement(c.combined.uploading.increment),
      formatSignedIncrement(c.combined.forwardedDm.increment),
      formatSignedIncrement(c.combined.citizenshipGranted.increment),
      c.combined.pendingScanning.toLocaleString('en-IN'),
      c.combined.pendingUploading.toLocaleString('en-IN'),
    ]),
    [
      'Total (Inc. / Pend.)',
      formatSignedIncrement(ledgerTotals.suboor.scanningIncrement),
      formatSignedIncrement(ledgerTotals.suboor.uploadingIncrement),
      formatSignedIncrement(ledgerTotals.suboor.forwardedDmIncrement),
      formatSignedIncrement(ledgerTotals.suboor.citizenshipGrantedIncrement),
      ledgerTotals.suboor.pendingScanning.toLocaleString('en-IN'),
      ledgerTotals.suboor.pendingUploading.toLocaleString('en-IN'),
      formatSignedIncrement(ledgerTotals.saksham.scanningIncrement),
      formatSignedIncrement(ledgerTotals.saksham.uploadingIncrement),
      formatSignedIncrement(ledgerTotals.saksham.forwardedDmIncrement),
      formatSignedIncrement(ledgerTotals.saksham.citizenshipGrantedIncrement),
      ledgerTotals.saksham.pendingScanning.toLocaleString('en-IN'),
      ledgerTotals.saksham.pendingUploading.toLocaleString('en-IN'),
      formatSignedIncrement(ledgerTotals.combined.scanningIncrement),
      formatSignedIncrement(ledgerTotals.combined.uploadingIncrement),
      formatSignedIncrement(ledgerTotals.combined.forwardedDmIncrement),
      formatSignedIncrement(ledgerTotals.combined.citizenshipGrantedIncrement),
      ledgerTotals.combined.pendingScanning.toLocaleString('en-IN'),
      ledgerTotals.combined.pendingUploading.toLocaleString('en-IN'),
    ],
  ];

  const totalRowIndex = historyRows.length - 1;

  autoTable(doc, {
    startY: t2Y + 1.8,
    margin: { left: marginX, right: marginX },
    head: [
      [
        {
          content: 'Morning Period',
          rowSpan: 2,
          styles: { valign: 'middle', halign: 'left', fillColor: [15, 23, 42] },
        },
        {
          content: IAS_BASELINES.suboor.fullName,
          colSpan: 6,
          styles: { halign: 'center', fillColor: BLUE },
        },
        {
          content: IAS_BASELINES.saksham.fullName,
          colSpan: 6,
          styles: { halign: 'center', fillColor: TEAL },
        },
        {
          content: 'Combined Desk Total',
          colSpan: 6,
          styles: { halign: 'center', fillColor: [30, 41, 59] },
        },
      ],
      [
        'Scan+',
        'Up+',
        'DM+',
        'Gr+',
        'P.Scn',
        'P.Up',
        'Scan+',
        'Up+',
        'DM+',
        'Gr+',
        'P.Scn',
        'P.Up',
        'Scan+',
        'Up+',
        'DM+',
        'Gr+',
        'P.Scn',
        'P.Up',
      ],
    ],
    body: historyRows,
    styles: { fontSize: 5.8, cellPadding: 1.1, textColor: SLATE_DARK },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 5.4,
      halign: 'right',
    },
    alternateRowStyles: { fillColor: SLATE_LIGHT },
    columnStyles: {
      0: { cellWidth: 33, halign: 'left' },
      1: { halign: 'right', textColor: BLUE },
      2: { halign: 'right', textColor: CYAN },
      3: { halign: 'right', textColor: INDIGO },
      4: { halign: 'right', textColor: EMERALD },
      5: { halign: 'right', textColor: AMBER },
      6: { halign: 'right', textColor: ROSE },
      7: { halign: 'right', textColor: BLUE },
      8: { halign: 'right', textColor: CYAN },
      9: { halign: 'right', textColor: INDIGO },
      10: { halign: 'right', textColor: EMERALD },
      11: { halign: 'right', textColor: AMBER },
      12: { halign: 'right', textColor: ROSE },
      13: { halign: 'right', fontStyle: 'bold', textColor: BLUE },
      14: { halign: 'right', fontStyle: 'bold', textColor: CYAN },
      15: { halign: 'right', fontStyle: 'bold', textColor: INDIGO },
      16: { halign: 'right', fontStyle: 'bold', textColor: EMERALD },
      17: { halign: 'right', fontStyle: 'bold', textColor: AMBER },
      18: { halign: 'right', fontStyle: 'bold', textColor: ROSE },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body') {
        if (hookData.row.index === totalRowIndex) {
          hookData.cell.styles.fillColor = [226, 232, 240];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (recentCycles[hookData.row.index]?.isLiveCurrent) {
          hookData.cell.styles.fillColor = [239, 246, 255];
        }
      }
    },
  });

  // 5. Section 3: Applicant Category Breakdown (Uploaded Excel Categorical Data)
  const t3Y = getLastTableY(doc, t2Y + 34) + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...SLATE_DARK);
  doc.text(
    '3. Applicant Category Breakdown (Normal, Rescheduled Normal, Deficiency Before & After Verification)',
    marginX,
    t3Y
  );

  const buildCatRow = (label: string, b: OfficerCategoryBreakdown) => {
    const n = b.normal;
    const rn = b.rescheduled_normal;
    const dbv = b.deficiency_before_verification;
    const dav = b.deficiency_after_verification;
    const grandTotal = n.total + rn.total + dbv.total + dav.total;
    const grandPresent = n.attended + rn.attended + dbv.attended + dav.attended;
    const grandAbsent = Math.max(0, grandTotal - grandPresent);
    return [
      label,
      n.total.toLocaleString('en-IN'),
      n.attended.toLocaleString('en-IN'),
      rn.total.toLocaleString('en-IN'),
      rn.pending.toLocaleString('en-IN'),
      dbv.total.toLocaleString('en-IN'),
      dbv.attended.toLocaleString('en-IN'),
      dbv.pending.toLocaleString('en-IN'),
      dav.total.toLocaleString('en-IN'),
      dav.attended.toLocaleString('en-IN'),
      dav.pending.toLocaleString('en-IN'),
      grandTotal.toLocaleString('en-IN'),
      grandPresent.toLocaleString('en-IN'),
      grandAbsent.toLocaleString('en-IN'),
    ];
  };

  autoTable(doc, {
    startY: t3Y + 2,
    margin: { left: marginX, right: marginX },
    head: [
      [
        {
          content: 'IAS Hearing Officer',
          rowSpan: 2,
          styles: { valign: 'middle', halign: 'left', fillColor: [15, 23, 42] },
        },
        {
          content: 'Normal Applicant',
          colSpan: 2,
          styles: { halign: 'center', fillColor: [5, 150, 105] },
        },
        {
          content: 'Rescheduled Normal',
          colSpan: 2,
          styles: { halign: 'center', fillColor: AMBER },
        },
        {
          content: 'Deficiency Before Verif.',
          colSpan: 3,
          styles: { halign: 'center', fillColor: ROSE },
        },
        {
          content: 'Deficiency After Verif.',
          colSpan: 3,
          styles: { halign: 'center', fillColor: [109, 40, 217] },
        },
        {
          content: 'All Categories Total',
          colSpan: 3,
          styles: { halign: 'center', fillColor: NAVY },
        },
      ],
      [
        'Total',
        'Present',
        'Total',
        'Absent/Pend.',
        'Total',
        'Present',
        'Pending',
        'Total',
        'Present',
        'Pending',
        'Total',
        'Present',
        'Absent',
      ],
    ],
    body: [
      buildCatRow(IAS_BASELINES.suboor.fullName, categoryReport.suboor),
      buildCatRow(IAS_BASELINES.saksham.fullName, categoryReport.saksham),
      buildCatRow('Combined Desk Total', categoryReport.combined),
    ],
    styles: { fontSize: 6.5, cellPadding: 1.3, textColor: SLATE_DARK },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 5.9,
      halign: 'right',
    },
    columnStyles: {
      0: { cellWidth: 39, halign: 'left', fontStyle: 'bold' },
      1: { halign: 'right' },
      2: { halign: 'right', fontStyle: 'bold', textColor: [5, 150, 105] },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold', textColor: AMBER },
      5: { halign: 'right' },
      6: { halign: 'right', textColor: [5, 150, 105] },
      7: { halign: 'right', fontStyle: 'bold', textColor: ROSE },
      8: { halign: 'right' },
      9: { halign: 'right', textColor: [5, 150, 105] },
      10: { halign: 'right', fontStyle: 'bold', textColor: [109, 40, 217] },
      11: { halign: 'right', fontStyle: 'bold', textColor: NAVY },
      12: { halign: 'right', fontStyle: 'bold', textColor: [5, 150, 105] },
      13: { halign: 'right', fontStyle: 'bold', textColor: ROSE },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === 2) {
        hookData.cell.styles.fillColor = [239, 246, 255];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // 6. Single-Page Footer Note
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.2);
  doc.line(marginX, pageHeight - 9.5, pageWidth - marginX, pageHeight - 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MID);
  doc.text(
    `Rules: Absent Normal -> Rescheduled Normal; Present Rescheduled Normal -> Normal Applicant | Pending Scan = Attended - Scanned | Pending Upload = Attended - Uploaded`,
    marginX,
    pageHeight - 5.5
  );
  doc.text(
    `${OFFICE_NAME}, ${DISTRICT_NAME}  |  Single-Page Executive Report`,
    pageWidth - marginX,
    pageHeight - 5.5,
    { align: 'right' }
  );

  const filename = `CAA Daily Increment Report-${getFilenameDateTimeStamp()}.pdf`;
  doc.save(filename);
  return filename;
}

export function exportDailyIncrementExcel(params: {
  morningSnapshots: MorningSnapshot[];
  desk: DeskState;
  excelSummary?: ExcelReconciliationSummary;
}): string {
  const { morningSnapshots, desk, excelSummary } = params;
  const { sortedSnapshots, cycles, activeCycle } = buildDailyIncrementCycles(morningSnapshots, desk);
  const categoryReport = resolveDailyIncrementCategorySummary(desk, excelSummary);

  // Sheet 1: Current Day Officer-Wise Focus Sheet
  const currentDayRows = [
    {
      'IAS Officer': IAS_BASELINES.suboor.fullName,
      'Reporting Window': activeCycle.periodLabel,
      'Total Hearing': activeCycle.suboor.scheduledTotal,
      'Recorded Attendance': activeCycle.suboor.recordedAttendance,
      'Pending Hearing': activeCycle.suboor.pendingHearing,
      'Morning Start Scanning': activeCycle.suboor.scanning.opening,
      'Current Scanning': activeCycle.suboor.scanning.closing,
      'Daily Scanning Increment': activeCycle.suboor.scanning.increment,
      'Pending Scanning (vs Attendance)': activeCycle.suboor.pendingScanning,
      'Scan % of Attendance': `${activeCycle.suboor.scanCompletionPct.toFixed(1)}%`,
      'Morning Start Uploading': activeCycle.suboor.uploading.opening,
      'Current Uploading': activeCycle.suboor.uploading.closing,
      'Daily Uploading Increment': activeCycle.suboor.uploading.increment,
      'Daily SIB Forwarding Increment': activeCycle.suboor.forwardedSib.increment,
      'Morning Start Forwarded to DM': activeCycle.suboor.forwardedDm.opening,
      'Current Forwarded to DM': activeCycle.suboor.forwardedDm.closing,
      'Daily Forwarded to DM Increment': activeCycle.suboor.forwardedDm.increment,
      'Morning Start Citizenship Granted': activeCycle.suboor.citizenshipGranted.opening,
      'Current Citizenship Granted': activeCycle.suboor.citizenshipGranted.closing,
      'Daily Citizenship Granted Increment': activeCycle.suboor.citizenshipGranted.increment,
      'Fwd to DM (Not Granted)': deriveDmForwardingStatusFromDesk(desk).suboorNotGranted,
      'Pending to Forward to DM (Excl. Fwd & Granted)': deriveDmForwardingStatusFromDesk(desk).suboorPendingDm,
      'Pending Uploading (vs Attendance)': activeCycle.suboor.pendingUploading,
      'Upload % of Attendance': `${activeCycle.suboor.uploadCompletionPct.toFixed(1)}%`,
    },
    {
      'IAS Officer': IAS_BASELINES.saksham.fullName,
      'Reporting Window': activeCycle.periodLabel,
      'Total Hearing': activeCycle.saksham.scheduledTotal,
      'Recorded Attendance': activeCycle.saksham.recordedAttendance,
      'Pending Hearing': activeCycle.saksham.pendingHearing,
      'Morning Start Scanning': activeCycle.saksham.scanning.opening,
      'Current Scanning': activeCycle.saksham.scanning.closing,
      'Daily Scanning Increment': activeCycle.saksham.scanning.increment,
      'Pending Scanning (vs Attendance)': activeCycle.saksham.pendingScanning,
      'Scan % of Attendance': `${activeCycle.saksham.scanCompletionPct.toFixed(1)}%`,
      'Morning Start Uploading': activeCycle.saksham.uploading.opening,
      'Current Uploading': activeCycle.saksham.uploading.closing,
      'Daily Uploading Increment': activeCycle.saksham.uploading.increment,
      'Daily SIB Forwarding Increment': activeCycle.saksham.forwardedSib.increment,
      'Morning Start Forwarded to DM': activeCycle.saksham.forwardedDm.opening,
      'Current Forwarded to DM': activeCycle.saksham.forwardedDm.closing,
      'Daily Forwarded to DM Increment': activeCycle.saksham.forwardedDm.increment,
      'Morning Start Citizenship Granted': activeCycle.saksham.citizenshipGranted.opening,
      'Current Citizenship Granted': activeCycle.saksham.citizenshipGranted.closing,
      'Daily Citizenship Granted Increment': activeCycle.saksham.citizenshipGranted.increment,
      'Fwd to DM (Not Granted)': deriveDmForwardingStatusFromDesk(desk).sakshamNotGranted,
      'Pending to Forward to DM (Excl. Fwd & Granted)': deriveDmForwardingStatusFromDesk(desk).sakshamPendingDm,
      'Pending Uploading (vs Attendance)': activeCycle.saksham.pendingUploading,
      'Upload % of Attendance': `${activeCycle.saksham.uploadCompletionPct.toFixed(1)}%`,
    },
    {
      'IAS Officer': 'Combined Desk Total',
      'Reporting Window': activeCycle.periodLabel,
      'Total Hearing': activeCycle.combined.scheduledTotal,
      'Recorded Attendance': activeCycle.combined.recordedAttendance,
      'Pending Hearing': activeCycle.combined.pendingHearing,
      'Morning Start Scanning': activeCycle.combined.scanning.opening,
      'Current Scanning': activeCycle.combined.scanning.closing,
      'Daily Scanning Increment': activeCycle.combined.scanning.increment,
      'Pending Scanning (vs Attendance)': activeCycle.combined.pendingScanning,
      'Scan % of Attendance': `${activeCycle.combined.scanCompletionPct.toFixed(1)}%`,
      'Morning Start Uploading': activeCycle.combined.uploading.opening,
      'Current Uploading': activeCycle.combined.uploading.closing,
      'Daily Uploading Increment': activeCycle.combined.uploading.increment,
      'Daily SIB Forwarding Increment': activeCycle.combined.forwardedSib.increment,
      'Morning Start Forwarded to DM': activeCycle.combined.forwardedDm.opening,
      'Current Forwarded to DM': activeCycle.combined.forwardedDm.closing,
      'Daily Forwarded to DM Increment': activeCycle.combined.forwardedDm.increment,
      'Morning Start Citizenship Granted': activeCycle.combined.citizenshipGranted.opening,
      'Current Citizenship Granted': activeCycle.combined.citizenshipGranted.closing,
      'Daily Citizenship Granted Increment': activeCycle.combined.citizenshipGranted.increment,
      'Fwd to DM (Not Granted)': deriveDmForwardingStatusFromDesk(desk).forwardedDmNotGranted,
      'Pending to Forward to DM (Excl. Fwd & Granted)': deriveDmForwardingStatusFromDesk(desk).pendingForwardToDm,
      'Pending Uploading (vs Attendance)': activeCycle.combined.pendingUploading,
      'Upload % of Attendance': `${activeCycle.combined.uploadCompletionPct.toFixed(1)}%`,
    },
  ];

  // Sheet 2: Full Morning-to-Morning Day-by-Day Increment Ledger + Total Row
  const allLedgerTotals = computeDailyLedgerTotals(cycles);
  const cycleRows: Record<string, string | number>[] = cycles.map((c, idx) => ({
    'Serial Number': idx + 1,
    'From Morning Session': `${formatDmyDate(c.fromDate)} Morning`,
    'To Next Morning Session': `${formatDmyDate(c.toDate)} Morning`,
    Status: c.isLiveCurrent ? 'Current Day (Live)' : 'Completed (24 Hours)',
    [`${IAS_BASELINES.suboor.fullName} - Total Hearing`]: c.suboor.scheduledTotal,
    [`${IAS_BASELINES.suboor.fullName} - Recorded Attendance`]: c.suboor.recordedAttendance,
    [`${IAS_BASELINES.suboor.fullName} - Pending Hearing`]: c.suboor.pendingHearing,
    [`${IAS_BASELINES.suboor.fullName} - Scanning Increment`]: c.suboor.scanning.increment,
    [`${IAS_BASELINES.suboor.fullName} - Pending Scanning`]: c.suboor.pendingScanning,
    [`${IAS_BASELINES.suboor.fullName} - Uploading Increment`]: c.suboor.uploading.increment,
    [`${IAS_BASELINES.suboor.fullName} - SIB Forwarding Increment`]: c.suboor.forwardedSib.increment,
    [`${IAS_BASELINES.suboor.fullName} - Forwarded to DM Increment`]: c.suboor.forwardedDm.increment,
    [`${IAS_BASELINES.suboor.fullName} - Citizenship Granted Increment`]:
      c.suboor.citizenshipGranted.increment,
    [`${IAS_BASELINES.suboor.fullName} - Pending Uploading`]: c.suboor.pendingUploading,
    [`${IAS_BASELINES.saksham.fullName} - Total Hearing`]: c.saksham.scheduledTotal,
    [`${IAS_BASELINES.saksham.fullName} - Recorded Attendance`]: c.saksham.recordedAttendance,
    [`${IAS_BASELINES.saksham.fullName} - Pending Hearing`]: c.saksham.pendingHearing,
    [`${IAS_BASELINES.saksham.fullName} - Scanning Increment`]: c.saksham.scanning.increment,
    [`${IAS_BASELINES.saksham.fullName} - Pending Scanning`]: c.saksham.pendingScanning,
    [`${IAS_BASELINES.saksham.fullName} - Uploading Increment`]: c.saksham.uploading.increment,
    [`${IAS_BASELINES.saksham.fullName} - SIB Forwarding Increment`]: c.saksham.forwardedSib.increment,
    [`${IAS_BASELINES.saksham.fullName} - Forwarded to DM Increment`]:
      c.saksham.forwardedDm.increment,
    [`${IAS_BASELINES.saksham.fullName} - Citizenship Granted Increment`]:
      c.saksham.citizenshipGranted.increment,
    [`${IAS_BASELINES.saksham.fullName} - Pending Uploading`]: c.saksham.pendingUploading,
    'Combined Desk Total - Total Hearing': c.combined.scheduledTotal,
    'Combined Desk Total - Recorded Attendance': c.combined.recordedAttendance,
    'Combined Desk Total - Pending Hearing': c.combined.pendingHearing,
    'Combined Desk Total - Scanning Increment': c.combined.scanning.increment,
    'Combined Desk Total - Pending Scanning': c.combined.pendingScanning,
    'Combined Desk Total - Uploading Increment': c.combined.uploading.increment,
    'Combined Desk Total - SIB Forwarding Increment': c.combined.forwardedSib.increment,
    'Combined Desk Total - Forwarded to DM Increment': c.combined.forwardedDm.increment,
    'Combined Desk Total - Citizenship Granted Increment':
      c.combined.citizenshipGranted.increment,
    'Combined Desk Total - Pending Uploading': c.combined.pendingUploading,
  }));

  cycleRows.push({
    'Serial Number': 'Total',
    'From Morning Session': cycles[0] ? `${formatDmyDate(cycles[0].fromDate)} Morning` : '',
    'To Next Morning Session': cycles[cycles.length - 1]
      ? `${formatDmyDate(cycles[cycles.length - 1].toDate)} Morning`
      : '',
    Status: 'Cumulative Increment / Current Pending',
    [`${IAS_BASELINES.suboor.fullName} - Total Hearing`]: allLedgerTotals.suboor.scheduledTotal,
    [`${IAS_BASELINES.suboor.fullName} - Recorded Attendance`]:
      allLedgerTotals.suboor.recordedAttendance,
    [`${IAS_BASELINES.suboor.fullName} - Pending Hearing`]: allLedgerTotals.suboor.pendingHearing,
    [`${IAS_BASELINES.suboor.fullName} - Scanning Increment`]:
      allLedgerTotals.suboor.scanningIncrement,
    [`${IAS_BASELINES.suboor.fullName} - Pending Scanning`]: allLedgerTotals.suboor.pendingScanning,
    [`${IAS_BASELINES.suboor.fullName} - Uploading Increment`]:
      allLedgerTotals.suboor.uploadingIncrement,
    [`${IAS_BASELINES.suboor.fullName} - SIB Forwarding Increment`]:
      allLedgerTotals.suboor.forwardedSibIncrement,
    [`${IAS_BASELINES.suboor.fullName} - Forwarded to DM Increment`]:
      allLedgerTotals.suboor.forwardedDmIncrement,
    [`${IAS_BASELINES.suboor.fullName} - Citizenship Granted Increment`]:
      allLedgerTotals.suboor.citizenshipGrantedIncrement,
    [`${IAS_BASELINES.suboor.fullName} - Pending Uploading`]:
      allLedgerTotals.suboor.pendingUploading,
    [`${IAS_BASELINES.saksham.fullName} - Total Hearing`]: allLedgerTotals.saksham.scheduledTotal,
    [`${IAS_BASELINES.saksham.fullName} - Recorded Attendance`]:
      allLedgerTotals.saksham.recordedAttendance,
    [`${IAS_BASELINES.saksham.fullName} - Pending Hearing`]: allLedgerTotals.saksham.pendingHearing,
    [`${IAS_BASELINES.saksham.fullName} - Scanning Increment`]:
      allLedgerTotals.saksham.scanningIncrement,
    [`${IAS_BASELINES.saksham.fullName} - Pending Scanning`]:
      allLedgerTotals.saksham.pendingScanning,
    [`${IAS_BASELINES.saksham.fullName} - Uploading Increment`]:
      allLedgerTotals.saksham.uploadingIncrement,
    [`${IAS_BASELINES.saksham.fullName} - SIB Forwarding Increment`]:
      allLedgerTotals.saksham.forwardedSibIncrement,
    [`${IAS_BASELINES.saksham.fullName} - Forwarded to DM Increment`]:
      allLedgerTotals.saksham.forwardedDmIncrement,
    [`${IAS_BASELINES.saksham.fullName} - Citizenship Granted Increment`]:
      allLedgerTotals.saksham.citizenshipGrantedIncrement,
    [`${IAS_BASELINES.saksham.fullName} - Pending Uploading`]:
      allLedgerTotals.saksham.pendingUploading,
    'Combined Desk Total - Total Hearing': allLedgerTotals.combined.scheduledTotal,
    'Combined Desk Total - Recorded Attendance': allLedgerTotals.combined.recordedAttendance,
    'Combined Desk Total - Pending Hearing': allLedgerTotals.combined.pendingHearing,
    'Combined Desk Total - Scanning Increment': allLedgerTotals.combined.scanningIncrement,
    'Combined Desk Total - Pending Scanning': allLedgerTotals.combined.pendingScanning,
    'Combined Desk Total - Uploading Increment': allLedgerTotals.combined.uploadingIncrement,
    'Combined Desk Total - SIB Forwarding Increment': allLedgerTotals.combined.forwardedSibIncrement,
    'Combined Desk Total - Forwarded to DM Increment':
      allLedgerTotals.combined.forwardedDmIncrement,
    'Combined Desk Total - Citizenship Granted Increment':
      allLedgerTotals.combined.citizenshipGrantedIncrement,
    'Combined Desk Total - Pending Uploading': allLedgerTotals.combined.pendingUploading,
  });

  // Sheet 3: Morning Shift Checkpoints
  const snapshotRows = sortedSnapshots.map((s, idx) => ({
    'Sl No': idx + 1,
    'Morning Date': formatDmyDate(s.snapshotDate),
    'Shift Reference': s.shiftLabel,
    'Suboor Scanning': s.suboorScanning,
    'Suboor Uploading': s.suboorUploading,
    'Suboor Forwarded SIB': s.suboorForwardedSib,
    'Suboor Forwarded DM': s.suboorForwardedDm,
    'Suboor Citizenship Granted': s.suboorCitizenshipGranted,
    'Saksham Scanning': s.sakshamScanning,
    'Saksham Uploading': s.sakshamUploading,
    'Saksham Forwarded SIB': s.sakshamForwardedSib,
    'Saksham Forwarded DM': s.sakshamForwardedDm,
    'Saksham Citizenship Granted': s.sakshamCitizenshipGranted,
    'Captured By': s.capturedBy,
    'Captured Timestamp': formatExactTimestamp(s.capturedAtIso),
    Remarks: s.remarks || '',
  }));

  const wb = XLSX.utils.book_new();
  const wsCurrent = XLSX.utils.json_to_sheet(currentDayRows);
  wsCurrent['!cols'] = [
    { wch: 26 },
    { wch: 36 },
    { wch: 16 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 22 },
    { wch: 26 },
    { wch: 18 },
    { wch: 22 },
    { wch: 18 },
    { wch: 22 },
    { wch: 24 },
    { wch: 24 },
    { wch: 22 },
    { wch: 26 },
    { wch: 26 },
    { wch: 24 },
    { wch: 28 },
    { wch: 26 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCurrent, 'Current_Day_Summary');

  const wsCycles = XLSX.utils.json_to_sheet(cycleRows);
  XLSX.utils.book_append_sheet(wb, wsCycles, 'Daily_History');

  const wsSnaps = XLSX.utils.json_to_sheet(snapshotRows);
  XLSX.utils.book_append_sheet(wb, wsSnaps, 'Morning_Checkpoints');

  // Sheet 4: Applicant Category Breakdown (Uploaded Excel Categorical Data)
  const categorySheetRows: Record<string, string | number>[] = [];
  const officerSets: { label: string; data: OfficerCategoryBreakdown }[] = [
    { label: IAS_BASELINES.suboor.fullName, data: categoryReport.suboor },
    { label: IAS_BASELINES.saksham.fullName, data: categoryReport.saksham },
    { label: 'Combined Desk Total', data: categoryReport.combined },
  ];
  for (const off of officerSets) {
    let sumTotal = 0;
    let sumAttended = 0;
    let sumAbsent = 0;
    let sumPending = 0;
    for (const cat of APPLICANT_CATEGORIES) {
      const c = off.data[cat.id];
      sumTotal += c.total;
      sumAttended += c.attended;
      sumAbsent += c.absent;
      sumPending += c.pending;
      categorySheetRows.push({
        'IAS Officer': off.label,
        'Applicant Category': cat.label,
        Total: c.total,
        'Present (Attended)': c.attended,
        Absent: c.absent,
        'Pending / Absent': c.pending,
      });
    }
    categorySheetRows.push({
      'IAS Officer': off.label,
      'Applicant Category': 'All Categories Total',
      Total: sumTotal,
      'Present (Attended)': sumAttended,
      Absent: sumAbsent,
      'Pending / Absent': sumPending,
    });
  }
  const wsCategories = XLSX.utils.json_to_sheet(categorySheetRows);
  wsCategories['!cols'] = [
    { wch: 26 },
    { wch: 30 },
    { wch: 12 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCategories, 'Category_Breakdown');

  const filename = `CAA Daily Increment Report-${getFilenameDateTimeStamp()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}
