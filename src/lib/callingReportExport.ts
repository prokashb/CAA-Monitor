import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  CALLING_ELIGIBLE_CATEGORIES,
  DISTRICT_NAME,
  OFFICE_NAME,
  PORTAL_TITLE,
  formatCallingCategoryLabel,
  formatCallingOutcomeLabel,
  formatExactTimestamp,
  formatReportDateDisplay,
  getFilenameDateTimeStamp,
  getTodayIsoDate,
  type CallingEligibleCategory,
  type CallingLogRecord,
  type CallingQueueItem,
} from '../types/caa';

export interface CallingCategorySummaryRow {
  category: CallingEligibleCategory;
  label: string;
  queuedCount: number;
  pendingCount: number;
  uniqueCalledCount: number;
  totalCalls: number;
  attendedCount: number;
  willAttendNextDayCount: number;
  notReceivedCount: number;
}

export interface CallerSummaryRow {
  callerName: string;
  totalCalls: number;
  attendedCount: number;
  willAttendNextDayCount: number;
  notReceivedCount: number;
  lastCallIso: string;
}

export function computeCallingReportSummaries(
  queueItems: CallingQueueItem[],
  logs: CallingLogRecord[]
): {
  categoryRows: CallingCategorySummaryRow[];
  categoryTotals: {
    queuedCount: number;
    pendingCount: number;
    uniqueCalledCount: number;
    totalCalls: number;
    attendedCount: number;
    willAttendNextDayCount: number;
    notReceivedCount: number;
  };
  callerRows: CallerSummaryRow[];
} {
  // Latest outcome per applicant (compute defensively in ascending time order)
  const latestByApplicant = new Map<string, CallingLogRecord>();
  const sortedAsc = [...logs].sort((a, b) => a.calledAtIso.localeCompare(b.calledAtIso));
  for (const log of sortedAsc) {
    const key = `${log.iasOfficer}:${log.appId.trim().toLowerCase()}`;
    latestByApplicant.set(key, log);
  }

  const categoryRows: CallingCategorySummaryRow[] = CALLING_ELIGIBLE_CATEGORIES.map((cat) => {
    const queuedInCat = queueItems.filter((q) => q.category === cat.id);
    const logsInCat = logs.filter((l) => l.category === cat.id);
    const uniqueKeys = new Set(
      logsInCat.map((l) => `${l.iasOfficer}:${l.appId.trim().toLowerCase()}`)
    );

    let attendedCount = 0;
    let willAttendNextDayCount = 0;
    let notReceivedCount = 0;
    for (const key of uniqueKeys) {
      const latest = latestByApplicant.get(key);
      if (!latest) continue;
      if (latest.callOutcome === 'attended') attendedCount += 1;
      else if (latest.callOutcome === 'will_attend_next_day') willAttendNextDayCount += 1;
      else if (latest.callOutcome === 'not_received') notReceivedCount += 1;
    }

    const pendingCount = Math.max(0, queuedInCat.length - uniqueKeys.size);

    return {
      category: cat.id,
      label: cat.label,
      queuedCount: queuedInCat.length,
      pendingCount,
      uniqueCalledCount: uniqueKeys.size,
      totalCalls: logsInCat.length,
      attendedCount,
      willAttendNextDayCount,
      notReceivedCount,
    };
  });

  const categoryTotals = categoryRows.reduce(
    (acc, r) => ({
      queuedCount: acc.queuedCount + r.queuedCount,
      pendingCount: acc.pendingCount + r.pendingCount,
      uniqueCalledCount: acc.uniqueCalledCount + r.uniqueCalledCount,
      totalCalls: acc.totalCalls + r.totalCalls,
      attendedCount: acc.attendedCount + r.attendedCount,
      willAttendNextDayCount: acc.willAttendNextDayCount + r.willAttendNextDayCount,
      notReceivedCount: acc.notReceivedCount + r.notReceivedCount,
    }),
    {
      queuedCount: 0,
      pendingCount: 0,
      uniqueCalledCount: 0,
      totalCalls: 0,
      attendedCount: 0,
      willAttendNextDayCount: 0,
      notReceivedCount: 0,
    }
  );

  const callerMap = new Map<string, CallerSummaryRow>();
  for (const log of logs) {
    const name = log.callerName.trim() || 'Unknown Caller';
    const key = name.toLowerCase();
    const cur = callerMap.get(key) ?? {
      callerName: name,
      totalCalls: 0,
      attendedCount: 0,
      willAttendNextDayCount: 0,
      notReceivedCount: 0,
      lastCallIso: log.calledAtIso,
    };
    cur.totalCalls += 1;
    if (log.callOutcome === 'attended') cur.attendedCount += 1;
    else if (log.callOutcome === 'will_attend_next_day') cur.willAttendNextDayCount += 1;
    else if (log.callOutcome === 'not_received') cur.notReceivedCount += 1;
    if (log.calledAtIso > cur.lastCallIso) cur.lastCallIso = log.calledAtIso;
    callerMap.set(key, cur);
  }

  const callerRows = Array.from(callerMap.values()).sort(
    (a, b) => b.totalCalls - a.totalCalls || a.callerName.localeCompare(b.callerName)
  );

  return { categoryRows, categoryTotals, callerRows };
}

/**
 * REPORT 1: Strict Single-Page Executive Summary PDF (WITHOUT Applicant Names or Contact Numbers)
 */
export function exportAbsenteeCallingOnePagerPdf(params: {
  queueItems: CallingQueueItem[];
  logs: CallingLogRecord[];
  generatedBy: string;
  filterDescription?: string;
}) {
  const { queueItems, logs, generatedBy, filterDescription } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const todayIso = getTodayIsoDate();
  const { categoryRows, categoryTotals, callerRows } = computeCallingReportSummaries(
    queueItems,
    logs
  );

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 23, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${PORTAL_TITLE} — Absentee Calling Report (One-Page Summary)`, 14, 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${OFFICE_NAME}, ${DISTRICT_NAME} | Report Date: ${formatReportDateDisplay(todayIso)} | Generated By: ${generatedBy}`,
    14,
    15.5
  );
  doc.setFontSize(7.8);
  doc.text(
    `Scope: ${filterDescription || 'All Categories & Dates'} | Format: Executive One-Pager (No Applicant Names)`,
    14,
    20.2
  );

  // Executive KPI Strip (6 Boxes)
  const kpiY = 27.5;
  const kpiGap = 3;
  const usableW = pageWidth - 28;
  const kpiCount = 6;
  const boxW = (usableW - kpiGap * (kpiCount - 1)) / kpiCount;
  const kpis: { label: string; value: string; accent: [number, number, number] }[] = [
    {
      label: 'Eligible Pool',
      value: categoryTotals.queuedCount.toLocaleString('en-IN'),
      accent: [15, 23, 42],
    },
    {
      label: 'Pending Calls',
      value: categoryTotals.pendingCount.toLocaleString('en-IN'),
      accent: [71, 85, 105],
    },
    {
      label: 'Total Calls Made',
      value: categoryTotals.totalCalls.toLocaleString('en-IN'),
      accent: [30, 58, 138],
    },
    {
      label: 'Marked Attended',
      value: categoryTotals.attendedCount.toLocaleString('en-IN'),
      accent: [4, 120, 87],
    },
    {
      label: 'Will Attend Next Day',
      value: categoryTotals.willAttendNextDayCount.toLocaleString('en-IN'),
      accent: [180, 83, 9],
    },
    {
      label: 'Not Received',
      value: categoryTotals.notReceivedCount.toLocaleString('en-IN'),
      accent: [185, 28, 28],
    },
  ];

  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, kpiY, boxW, 15.5, 1.5, 1.5, 'FD');
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text(k.label.toUpperCase(), x + 3, kpiY + 5);
    doc.setTextColor(k.accent[0], k.accent[1], k.accent[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.text(k.value, x + 3, kpiY + 12.5);
  });

  let cursorY = kpiY + 21.5;

  // Section 1: Category-Wise Calling Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('1. Category-Wise Calling Summary (Absentee & Deficiency Categories)', 14, cursorY);

  autoTable(doc, {
    startY: cursorY + 2.5,
    head: [
      [
        'Applicant Category',
        'Calling Pool',
        'Pending Call',
        'Unique Called',
        'Total Calls',
        'Marked Attended',
        'Will Attend Next Day',
        'Not Received',
      ],
    ],
    body: [
      ...categoryRows.map((r) => [
        r.label,
        r.queuedCount.toLocaleString('en-IN'),
        r.pendingCount.toLocaleString('en-IN'),
        r.uniqueCalledCount.toLocaleString('en-IN'),
        r.totalCalls.toLocaleString('en-IN'),
        r.attendedCount.toLocaleString('en-IN'),
        r.willAttendNextDayCount.toLocaleString('en-IN'),
        r.notReceivedCount.toLocaleString('en-IN'),
      ]),
      [
        'All Categories Total',
        categoryTotals.queuedCount.toLocaleString('en-IN'),
        categoryTotals.pendingCount.toLocaleString('en-IN'),
        categoryTotals.uniqueCalledCount.toLocaleString('en-IN'),
        categoryTotals.totalCalls.toLocaleString('en-IN'),
        categoryTotals.attendedCount.toLocaleString('en-IN'),
        categoryTotals.willAttendNextDayCount.toLocaleString('en-IN'),
        categoryTotals.notReceivedCount.toLocaleString('en-IN'),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 138], fontSize: 8.2, halign: 'center', cellPadding: 2.2 },
    bodyStyles: { fontSize: 8.2, cellPadding: 2.2 },
    columnStyles: {
      0: { halign: 'left', cellWidth: 78 },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === categoryRows.length) {
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.fillColor = [241, 245, 249];
      }
    },
    margin: { left: 14, right: 14 },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY + 34) + 7;

  // Section 2: Caller-Wise Productivity Summary (Capped cleanly so strictly 1 page)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text('2. Caller-Wise Productivity Summary', 14, cursorY);

  const MAX_ONE_PAGER_CALLERS = 12;
  const visibleCallers = callerRows.slice(0, MAX_ONE_PAGER_CALLERS);
  const overflowCallers = callerRows.slice(MAX_ONE_PAGER_CALLERS);

  const callerBody: string[][] =
    visibleCallers.length > 0
      ? visibleCallers.map((c, idx) => [
          String(idx + 1),
          c.callerName,
          c.totalCalls.toLocaleString('en-IN'),
          c.attendedCount.toLocaleString('en-IN'),
          c.willAttendNextDayCount.toLocaleString('en-IN'),
          c.notReceivedCount.toLocaleString('en-IN'),
          formatExactTimestamp(c.lastCallIso),
        ])
      : [['—', 'No calls logged yet under the selected scope.', '0', '0', '0', '0', '—']];

  if (overflowCallers.length > 0) {
    const rest = overflowCallers.reduce(
      (acc, c) => ({
        totalCalls: acc.totalCalls + c.totalCalls,
        attendedCount: acc.attendedCount + c.attendedCount,
        willAttendNextDayCount: acc.willAttendNextDayCount + c.willAttendNextDayCount,
        notReceivedCount: acc.notReceivedCount + c.notReceivedCount,
      }),
      { totalCalls: 0, attendedCount: 0, willAttendNextDayCount: 0, notReceivedCount: 0 }
    );
    callerBody.push([
      '+',
      `Other Callers (${overflowCallers.length} additional callers combined)`,
      rest.totalCalls.toLocaleString('en-IN'),
      rest.attendedCount.toLocaleString('en-IN'),
      rest.willAttendNextDayCount.toLocaleString('en-IN'),
      rest.notReceivedCount.toLocaleString('en-IN'),
      '—',
    ]);
  }

  autoTable(doc, {
    startY: cursorY + 2.5,
    head: [
      [
        'Sl',
        'Caller Name',
        'Total Calls',
        'Marked Attended',
        'Will Attend Next Day',
        'Not Received',
        'Last Call Timestamp',
      ],
    ],
    body: callerBody,
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8, cellPadding: 2 },
    bodyStyles: { fontSize: 7.8, cellPadding: 1.9 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { halign: 'left' },
      2: { halign: 'right', cellWidth: 28 },
      3: { halign: 'right', cellWidth: 32 },
      4: { halign: 'right', cellWidth: 38 },
      5: { halign: 'right', cellWidth: 28 },
      6: { halign: 'right', cellWidth: 48 },
    },
    margin: { left: 14, right: 14, bottom: 14 },
  });

  // Footer
  doc.setDrawColor(203, 213, 225);
  doc.line(14, pageHeight - 11, pageWidth - 14, pageHeight - 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `One-Page Absentee Calling Summary (Applicant Names Excluded) · ${OFFICE_NAME}, ${DISTRICT_NAME}`,
    14,
    pageHeight - 6.5
  );
  doc.text('Page 1 of 1', pageWidth - 14, pageHeight - 6.5, { align: 'right' });

  doc.save(`CAA_Absentee_Calling_OnePager_Summary_${getFilenameDateTimeStamp()}.pdf`);
}

/**
 * REPORT 1 (Excel): Summary Only — WITHOUT Applicant Names
 */
export function exportAbsenteeCallingOnePagerXlsx(params: {
  queueItems: CallingQueueItem[];
  logs: CallingLogRecord[];
}) {
  const { queueItems, logs } = params;
  const { categoryRows, categoryTotals, callerRows } = computeCallingReportSummaries(
    queueItems,
    logs
  );

  const wb = XLSX.utils.book_new();

  const catSheetRows = [
    ...categoryRows.map((r) => ({
      Category: r.label,
      'Calling Pool': r.queuedCount,
      'Pending Call': r.pendingCount,
      'Unique Applicants Called': r.uniqueCalledCount,
      'Total Calls Made': r.totalCalls,
      'Marked Attended': r.attendedCount,
      'Will Attend Next Day': r.willAttendNextDayCount,
      'Not Received': r.notReceivedCount,
    })),
    {
      Category: 'All Categories Total',
      'Calling Pool': categoryTotals.queuedCount,
      'Pending Call': categoryTotals.pendingCount,
      'Unique Applicants Called': categoryTotals.uniqueCalledCount,
      'Total Calls Made': categoryTotals.totalCalls,
      'Marked Attended': categoryTotals.attendedCount,
      'Will Attend Next Day': categoryTotals.willAttendNextDayCount,
      'Not Received': categoryTotals.notReceivedCount,
    },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catSheetRows), 'Category_Summary');

  const callerSheetRows = callerRows.map((c, idx) => ({
    'Sl No': idx + 1,
    'Caller Name': c.callerName,
    'Total Calls': c.totalCalls,
    'Marked Attended': c.attendedCount,
    'Will Attend Next Day': c.willAttendNextDayCount,
    'Not Received': c.notReceivedCount,
    'Last Call Timestamp': formatExactTimestamp(c.lastCallIso),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      callerSheetRows.length > 0
        ? callerSheetRows
        : [{ 'Sl No': '', 'Caller Name': 'No calls logged yet', 'Total Calls': 0 }]
    ),
    'Caller_Summary'
  );

  XLSX.writeFile(wb, `CAA_Absentee_Calling_Summary_NoNames_${getFilenameDateTimeStamp()}.xlsx`);
}

/**
 * REPORT 2: Detailed Called Beneficiary Log PDF (ALL Called Beneficiary Names + Contact, Outcome, Remarks, Caller)
 */
export function exportAbsenteeCallingDetailedBeneficiaryPdf(params: {
  queueItems: CallingQueueItem[];
  logs: CallingLogRecord[];
  generatedBy: string;
  filterDescription?: string;
}) {
  const { queueItems, logs, generatedBy, filterDescription } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const todayIso = getTodayIsoDate();
  const { categoryTotals } = computeCallingReportSummaries(queueItems, logs);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${PORTAL_TITLE} — Detailed Called Beneficiary Log`, 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${OFFICE_NAME}, ${DISTRICT_NAME} | Report Date: ${formatReportDateDisplay(todayIso)} | Generated By: ${generatedBy}`,
    14,
    16
  );
  doc.setFontSize(7.8);
  doc.text(
    `Scope: ${filterDescription || 'All Categories & Dates'} | Total Call Entries: ${logs.length.toLocaleString('en-IN')} | Unique Called: ${categoryTotals.uniqueCalledCount.toLocaleString('en-IN')} | Attended: ${categoryTotals.attendedCount.toLocaleString('en-IN')} | Next Day: ${categoryTotals.willAttendNextDayCount.toLocaleString('en-IN')} | Not Received: ${categoryTotals.notReceivedCount.toLocaleString('en-IN')}`,
    14,
    21
  );

  autoTable(doc, {
    startY: 29,
    head: [
      [
        'Sl',
        'Call Date & Time',
        'Caller Name',
        'Applicant Category',
        'Called Beneficiary Name',
        'Contact No',
        'Call Status',
        'Calling Remarks',
        'DB Sync',
      ],
    ],
    body:
      logs.length > 0
        ? logs.map((l, idx) => [
            String(idx + 1),
            formatExactTimestamp(l.calledAtIso),
            l.callerName,
            formatCallingCategoryLabel(l.category),
            l.applicantName,
            l.mobileNo || '—',
            formatCallingOutcomeLabel(l.callOutcome),
            l.remarks || '—',
            l.syncedToRegistry ? 'Synced' : 'Pending',
          ])
        : [['—', 'No called beneficiary records logged yet.', '', '', '', '', '', '', '']],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 138], fontSize: 8, cellPadding: 2 },
    bodyStyles: { fontSize: 7.5, cellPadding: 1.8 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 34 },
      2: { cellWidth: 28 },
      3: { cellWidth: 40 },
      4: { cellWidth: 40, fontStyle: 'bold' },
      5: { cellWidth: 25 },
      6: { cellWidth: 32 },
      7: { cellWidth: 43 },
      8: { cellWidth: 17, halign: 'center' },
    },
    margin: { left: 14, right: 14, bottom: 15 },
    didDrawPage: () => {
      const pageNum = doc.getNumberOfPages();
      doc.setDrawColor(203, 213, 225);
      doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Detailed Called Beneficiary Log · ${OFFICE_NAME}, ${DISTRICT_NAME}`,
        14,
        pageHeight - 6
      );
      doc.text(`Page ${pageNum}`, pageWidth - 14, pageHeight - 6, { align: 'right' });
    },
  });

  doc.save(`CAA_Absentee_Calling_Detailed_Beneficiaries_${getFilenameDateTimeStamp()}.pdf`);
}

/**
 * REPORT 2 (Excel): All Called Beneficiary Names + Detailed Log + Summaries
 */
export function exportAbsenteeCallingDetailedBeneficiaryXlsx(params: {
  queueItems: CallingQueueItem[];
  logs: CallingLogRecord[];
}) {
  const { queueItems, logs } = params;
  const { categoryRows, categoryTotals, callerRows } = computeCallingReportSummaries(
    queueItems,
    logs
  );

  const wb = XLSX.utils.book_new();

  const logSheetRows = logs.map((l, idx) => ({
    'Sl No': idx + 1,
    'Call Date': l.callDate,
    Timestamp: formatExactTimestamp(l.calledAtIso),
    'Caller Name': l.callerName,
    Category: formatCallingCategoryLabel(l.category),
    'Called Beneficiary Name': l.applicantName,
    'Contact No': l.mobileNo || '',
    'Call Status': formatCallingOutcomeLabel(l.callOutcome),
    'Calling Remarks': l.remarks || '',
    'Database Sync': l.syncedToRegistry ? 'Synced' : 'Pending Sync',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      logSheetRows.length > 0
        ? logSheetRows
        : [{ 'Sl No': '', 'Called Beneficiary Name': 'No calling records logged yet' }]
    ),
    'Called_Beneficiary_Log'
  );

  const catSheetRows = [
    ...categoryRows.map((r) => ({
      Category: r.label,
      'Calling Pool': r.queuedCount,
      'Pending Call': r.pendingCount,
      'Unique Applicants Called': r.uniqueCalledCount,
      'Total Calls Made': r.totalCalls,
      'Marked Attended': r.attendedCount,
      'Will Attend Next Day': r.willAttendNextDayCount,
      'Not Received': r.notReceivedCount,
    })),
    {
      Category: 'All Categories Total',
      'Calling Pool': categoryTotals.queuedCount,
      'Pending Call': categoryTotals.pendingCount,
      'Unique Applicants Called': categoryTotals.uniqueCalledCount,
      'Total Calls Made': categoryTotals.totalCalls,
      'Marked Attended': categoryTotals.attendedCount,
      'Will Attend Next Day': categoryTotals.willAttendNextDayCount,
      'Not Received': categoryTotals.notReceivedCount,
    },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catSheetRows), 'Category_Summary');

  const callerSheetRows = callerRows.map((c, idx) => ({
    'Sl No': idx + 1,
    'Caller Name': c.callerName,
    'Total Calls': c.totalCalls,
    'Marked Attended': c.attendedCount,
    'Will Attend Next Day': c.willAttendNextDayCount,
    'Not Received': c.notReceivedCount,
    'Last Call Timestamp': formatExactTimestamp(c.lastCallIso),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      callerSheetRows.length > 0
        ? callerSheetRows
        : [{ 'Sl No': '', 'Caller Name': 'No calls logged yet', 'Total Calls': 0 }]
    ),
    'Caller_Summary'
  );

  XLSX.writeFile(wb, `CAA_Absentee_Calling_Detailed_Beneficiaries_${getFilenameDateTimeStamp()}.xlsx`);
}
