import {
  getNextIsoDate,
  getTodayIsoDate,
  type DeoDutyType,
  type DeoRosterEntry,
  type DeoSchedule,
  type LotOfficerKey,
  type ShiftName,
} from '../types/caa';

export type DeoConflictCode =
  | 'deo_paused'
  | 'female_day_only'
  | 'bdo_morning_only'
  | 'others_rest_shifts_only'
  | 'simultaneous'
  | 'consecutive'
  | 'night_same_day'
  | 'night_next_day_skip'
  | 'scanning_day_only';

export interface DeoScheduleValidationResult {
  ok: boolean;
  code?: DeoConflictCode;
  message?: string;
  note?: string;
  conflictingSchedule?: DeoSchedule;
}

export const UPLOAD_FORWARD_TARGET_PER_SHIFT = 3;

export function getPrevIsoDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return getTodayIsoDate(new Date(y, m - 1, d - 1));
}

function normDeoName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function formatShortDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

export function isUploadForwardDuty(
  s: Pick<DeoSchedule, 'duties' | 'assignedUploading' | 'assignedForwarding'>
): boolean {
  return (
    s.duties.includes('Uploading') ||
    s.duties.includes('Forwarding') ||
    (s.assignedUploading ?? 0) > 0 ||
    (s.assignedForwarding ?? 0) > 0
  );
}

export function isScanningDuty(s: Pick<DeoSchedule, 'duties' | 'assignedScanning'>): boolean {
  return s.duties.includes('Scanning') || (s.assignedScanning ?? 0) > 0;
}

export function formatDeoEligibilityLabel(
  deo: Pick<DeoRosterEntry, 'sex' | 'office' | 'isActive'>
): string {
  if (deo.isActive === false) return 'Paused · Not Deployed';
  if (deo.sex === 'Female') return 'Day Shift Only';
  if (deo.office === 'BDO Office') return 'Morning Shift Only';
  return 'Day / Evening / Night';
}

function findDeoProfile(
  deoName: string,
  deoRoster?: DeoRosterEntry[]
): DeoRosterEntry | undefined {
  if (!deoRoster || deoRoster.length === 0) return undefined;
  const norm = normDeoName(deoName);
  if (!norm) return undefined;
  return deoRoster.find((d) => normDeoName(d.displayName) === norm);
}

/**
 * Enforces the complete DEO shift scheduling policy:
 * 1. Paused DEOs (isActive === false) are never deployed to any shift.
 * 2. Female DEOs must be deployed in the Day Shift (9:00 AM – 6:00 PM) only.
 * 3. BDO Office DEOs must be assigned in the Morning Shift (5:00 AM – 11:00 AM) only.
 * 4. Other DEOs (Male BSK / VLE) are deployed in the rest of the shifts (Day, Evening, Night).
 * 5. Scanning duty can ONLY be assigned in the Day Shift (9:00 AM – 6:00 PM).
 * 6. No DEO can have simultaneous shifts or back-to-back shifts, and no same-day pairing with Night Shift.
 * 7. ONLY Night-shift DEOs (11:00 PM D-1 – 5:00 AM D) are skipped for ALL shifts on the next day (Date D),
 *    including no consecutive Night shifts. DEOs from Morning/Day/Evening on D-1 remain eligible on D.
 */
export function validateDeoShiftAssignment(params: {
  deoName: string;
  scheduleDate: string;
  shift: ShiftName;
  duties?: DeoDutyType[];
  assignedScanning?: number;
  existingSchedules: DeoSchedule[];
  deoRoster?: DeoRosterEntry[];
  excludeScheduleId?: string | null;
}): DeoScheduleValidationResult {
  const {
    deoName,
    scheduleDate,
    shift,
    duties,
    assignedScanning,
    existingSchedules,
    deoRoster,
    excludeScheduleId,
  } = params;

  const trimmedName = deoName.trim();
  const profile = findDeoProfile(trimmedName, deoRoster);

  // 1. Paused DEOs cannot be deployed to any shift
  if (profile && profile.isActive === false) {
    return {
      ok: false,
      code: 'deo_paused',
      message: `${trimmedName} is currently Paused in DEO Details and cannot be deployed. Switch status to Active to assign a shift.`,
    };
  }

  // 2. Female DEOs must be deployed in Day Shift only
  if (profile && profile.sex === 'Female' && shift !== 'Day') {
    return {
      ok: false,
      code: 'female_day_only',
      message: `${trimmedName} (Female · ${profile.office}) must be deployed in the Day Shift (9:00 AM – 6:00 PM) only.`,
    };
  }

  // 3. BDO Office DEOs (Male) must be assigned in Morning Shift only
  if (profile && profile.sex !== 'Female' && profile.office === 'BDO Office' && shift !== 'Morning') {
    return {
      ok: false,
      code: 'bdo_morning_only',
      message: `${trimmedName} (BDO Office) must be assigned to the Morning Shift (5:00 AM – 11:00 AM) only.`,
    };
  }

  // 4. Others (Male BSK / VLE) are deployed in the rest of the shifts (Day, Evening, Night)
  if (
    profile &&
    profile.sex !== 'Female' &&
    profile.office !== 'BDO Office' &&
    shift === 'Morning'
  ) {
    return {
      ok: false,
      code: 'others_rest_shifts_only',
      message: `Morning Shift is reserved exclusively for BDO Office DEOs. ${trimmedName} (${profile.office}) can be deployed in Day, Evening, or Night shifts (or update Office to "BDO Office" in DEO Details).`,
    };
  }

  // 5. Scanning is strictly Day Shift only
  const hasScanning =
    (Array.isArray(duties) && duties.includes('Scanning')) ||
    (typeof assignedScanning === 'number' && assignedScanning > 0);
  if (shift !== 'Day' && hasScanning) {
    return {
      ok: false,
      code: 'scanning_day_only',
      message: `Scanning duty can only be assigned in the Day Shift (9:00 AM – 6:00 PM). For ${shift} Shift, assign Uploading & Forwarding only.`,
    };
  }

  const norm = normDeoName(trimmedName);
  if (!norm || !/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate)) {
    return { ok: true };
  }

  const deoSchedules = existingSchedules.filter(
    (s) => s.id !== excludeScheduleId && normDeoName(s.deoName) === norm
  );

  if (deoSchedules.length === 0) {
    return { ok: true };
  }

  const prevDate = getPrevIsoDate(scheduleDate);
  const nextDate = getNextIsoDate(scheduleDate);
  const dateLabel = formatShortDate(scheduleDate);
  const prevLabel = formatShortDate(prevDate);
  const nextLabel = formatShortDate(nextDate);

  const sameDayDuties = deoSchedules.filter((s) => s.scheduleDate === scheduleDate);
  const prevDayDuties = deoSchedules.filter((s) => s.scheduleDate === prevDate);
  const nextDayDuties = deoSchedules.filter((s) => s.scheduleDate === nextDate);

  // 6. Exact simultaneous shift on the same date
  const sameShift = sameDayDuties.find((s) => s.shift === shift);
  if (sameShift) {
    return {
      ok: false,
      code: 'simultaneous',
      conflictingSchedule: sameShift,
      message: `${trimmedName} is already scheduled for ${shift} Shift on ${dateLabel}. Simultaneous shifts are not permitted.`,
    };
  }

  // 7. No simultaneous / same-day pairing with Night Shift
  if (shift === 'Night' && sameDayDuties.length > 0) {
    const firstSameDay = sameDayDuties[0];
    return {
      ok: false,
      code: 'night_same_day',
      conflictingSchedule: firstSameDay,
      message: `${trimmedName} is already assigned to ${firstSameDay.shift} Shift on ${dateLabel}. A DEO cannot be assigned a simultaneous/same-day shift with Night Shift.`,
    };
  }
  const sameDayNight = sameDayDuties.find((s) => s.shift === 'Night');
  if (sameDayNight && shift !== 'Night') {
    return {
      ok: false,
      code: 'night_same_day',
      conflictingSchedule: sameDayNight,
      message: `${trimmedName} is assigned to Night Shift on ${dateLabel} and cannot hold another shift on the same date.`,
    };
  }

  // 8. Skip ONLY previous-day Night Shift DEOs for ALL shifts on the next day (Date D)
  const prevNight = prevDayDuties.find((s) => s.shift === 'Night');
  if (prevNight) {
    return {
      ok: false,
      code: 'night_next_day_skip',
      conflictingSchedule: prevNight,
      message: `${trimmedName} worked Night Shift on ${prevLabel} and must be skipped for ${dateLabel} (next-day rest). Eligible again from ${nextLabel}.`,
    };
  }

  // 9. Reverse Night Shift check: if assigning Night on D, ensure no shift already exists on D+1
  if (shift === 'Night' && nextDayDuties.length > 0) {
    const nextDuty = nextDayDuties[0];
    return {
      ok: false,
      code: 'night_next_day_skip',
      conflictingSchedule: nextDuty,
      message: `${trimmedName} is already scheduled for ${nextDuty.shift} Shift on ${nextLabel}. Night-shift DEOs on ${dateLabel} must be skipped on ${nextLabel}.`,
    };
  }

  // 10. Back-to-back consecutive shift conflicts on the same day
  const adjacentMap: Record<ShiftName, ShiftName[]> = {
    Morning: ['Day'],
    Day: ['Morning', 'Evening'],
    Evening: ['Day', 'Night'],
    Night: ['Evening'],
  };
  const adjacentConflict = sameDayDuties.find((s) => adjacentMap[shift].includes(s.shift));
  if (adjacentConflict) {
    return {
      ok: false,
      code: 'consecutive',
      conflictingSchedule: adjacentConflict,
      message: `${trimmedName} is already scheduled for ${adjacentConflict.shift} Shift on ${dateLabel}. Consecutive ${adjacentConflict.shift} and ${shift} shifts are not permitted.`,
    };
  }

  return { ok: true };
}

export interface AutoScheduleCandidate {
  scheduleDate: string;
  deoName: string;
  shift: ShiftName;
  roleLabel: 'Upload & Forwarding' | 'Scanning (Day Only)';
  duties: DeoDutyType[];
  iasOfficer: LotOfficerKey;
  assignedScanning: number;
  assignedUploading: number;
  assignedForwarding: number;
  reason: string;
}

export interface ShiftCoverageSummary {
  Morning: { uploadFwd: number; targetUploadFwd: number };
  Day: { uploadFwd: number; targetUploadFwd: number; scanning: number };
  Evening: { uploadFwd: number; targetUploadFwd: number };
  Night: { uploadFwd: number; targetUploadFwd: number };
}

export function computeShiftCoverageForDate(
  schedules: DeoSchedule[],
  scheduleDate: string,
  uploadFwdPerShift = UPLOAD_FORWARD_TARGET_PER_SHIFT
): ShiftCoverageSummary {
  const dayList = schedules.filter((s) => s.scheduleDate === scheduleDate);
  const countUpFwd = (sh: ShiftName) =>
    dayList.filter((s) => s.shift === sh && isUploadForwardDuty(s)).length;
  const dayScanning = dayList.filter((s) => s.shift === 'Day' && isScanningDuty(s)).length;

  return {
    Morning: { uploadFwd: countUpFwd('Morning'), targetUploadFwd: uploadFwdPerShift },
    Day: { uploadFwd: countUpFwd('Day'), targetUploadFwd: uploadFwdPerShift, scanning: dayScanning },
    Evening: { uploadFwd: countUpFwd('Evening'), targetUploadFwd: uploadFwdPerShift },
    Night: { uploadFwd: countUpFwd('Night'), targetUploadFwd: uploadFwdPerShift },
  };
}

/**
 * Generates a conflict-free daily shift roster for a target date respecting all deployment policies:
 * 1. Skips Paused DEOs (isActive === false) completely.
 * 2. Skips ONLY DEOs who worked Night Shift on the previous date (D-1) for all of Date D.
 * 3. Deploys BDO Office DEOs (Male) exclusively into Morning Shift (Upload & Forwarding, up to 3).
 * 4. Deploys Female DEOs exclusively into Day Shift (first filling Day Upload & Forwarding up to 3,
 *    then Day Shift Scanning).
 * 5. Deploys Other DEOs (Male BSK / VLE) into the rest of the shifts: remaining Day Up/Fwd (up to 3),
 *    Evening Up/Fwd (up to 3), Night Up/Fwd (up to 3), and remaining eligible DEOs into Day Scanning.
 */
export function generateAutoSchedulePlan(params: {
  scheduleDate: string;
  roster: DeoRosterEntry[];
  existingSchedules: DeoSchedule[];
  uploadFwdPerShift?: number;
  assignedScanning: number;
  assignedUploading: number;
  assignedForwarding: number;
  iasOfficer: LotOfficerKey;
}): {
  plan: AutoScheduleCandidate[];
  skipped: { deoName: string; reason: string; isPostNight?: boolean; isPaused?: boolean }[];
  projectedCoverage: ShiftCoverageSummary;
} {
  const {
    scheduleDate,
    roster,
    existingSchedules,
    uploadFwdPerShift = UPLOAD_FORWARD_TARGET_PER_SHIFT,
    assignedScanning,
    assignedUploading,
    assignedForwarding,
    iasOfficer,
  } = params;

  const prevDate = getPrevIsoDate(scheduleDate);
  const prevLabel = formatShortDate(prevDate);
  const dateLabel = formatShortDate(scheduleDate);

  const workingSchedules: DeoSchedule[] = [...existingSchedules];
  const plan: AutoScheduleCandidate[] = [];
  const skipped: { deoName: string; reason: string; isPostNight?: boolean; isPaused?: boolean }[] =
    [];

  const prevNightNames = new Set(
    existingSchedules
      .filter((s) => s.scheduleDate === prevDate && s.shift === 'Night')
      .map((s) => normDeoName(s.deoName))
  );
  const alreadyScheduledToday = new Set(
    existingSchedules
      .filter((s) => s.scheduleDate === scheduleDate)
      .map((s) => normDeoName(s.deoName))
  );

  // Fair rotation metrics: fewer total duties and fewer recent Night duties get priority
  const totalDutyCount = (name: string) => {
    const n = normDeoName(name);
    return existingSchedules.filter((s) => normDeoName(s.deoName) === n).length;
  };
  const totalNightCount = (name: string) => {
    const n = normDeoName(name);
    return existingSchedules.filter((s) => normDeoName(s.deoName) === n && s.shift === 'Night')
      .length;
  };

  // Deduplicate roster entries by normalized display name
  const seenNames = new Set<string>();
  const uniqueRoster: DeoRosterEntry[] = [];
  for (const entry of roster) {
    const trimmed = entry.displayName.trim();
    const norm = normDeoName(trimmed);
    if (trimmed.length < 2 || seenNames.has(norm)) continue;
    seenNames.add(norm);
    uniqueRoster.push({ ...entry, displayName: trimmed });
  }

  const bdoMorningPool: DeoRosterEntry[] = [];
  const femaleDayPool: DeoRosterEntry[] = [];
  const othersPool: DeoRosterEntry[] = [];

  for (const entry of uniqueRoster) {
    const norm = normDeoName(entry.displayName);
    if (entry.isActive === false) {
      skipped.push({
        deoName: entry.displayName,
        reason: 'Paused — not deployed',
        isPaused: true,
      });
      continue;
    }
    if (alreadyScheduledToday.has(norm)) {
      const existing = existingSchedules.find(
        (s) => s.scheduleDate === scheduleDate && normDeoName(s.deoName) === norm
      );
      skipped.push({
        deoName: entry.displayName,
        reason: `Already assigned ${existing?.shift ?? ''} Shift on ${dateLabel}`,
      });
      continue;
    }
    if (prevNightNames.has(norm)) {
      skipped.push({
        deoName: entry.displayName,
        reason: `Skipped — worked Night Shift on ${prevLabel} (next-day rest)`,
        isPostNight: true,
      });
      continue;
    }

    if (entry.sex === 'Female') {
      femaleDayPool.push(entry);
    } else if (entry.office === 'BDO Office') {
      bdoMorningPool.push(entry);
    } else {
      othersPool.push(entry);
    }
  }

  const sortFair = (a: DeoRosterEntry, b: DeoRosterEntry) =>
    totalDutyCount(a.displayName) - totalDutyCount(b.displayName) ||
    a.displayName.localeCompare(b.displayName);

  bdoMorningPool.sort(sortFair);
  femaleDayPool.sort(sortFair);
  othersPool.sort(sortFair);

  const upFwdCountByShift: Record<ShiftName, number> = {
    Morning: existingSchedules.filter(
      (s) => s.scheduleDate === scheduleDate && s.shift === 'Morning' && isUploadForwardDuty(s)
    ).length,
    Day: existingSchedules.filter(
      (s) => s.scheduleDate === scheduleDate && s.shift === 'Day' && isUploadForwardDuty(s)
    ).length,
    Evening: existingSchedules.filter(
      (s) => s.scheduleDate === scheduleDate && s.shift === 'Evening' && isUploadForwardDuty(s)
    ).length,
    Night: existingSchedules.filter(
      (s) => s.scheduleDate === scheduleDate && s.shift === 'Night' && isUploadForwardDuty(s)
    ).length,
  };

  const upTarget = Math.max(1, assignedUploading || 100);
  const fwdTarget = Math.max(1, assignedForwarding || upTarget);
  const scanTarget = Math.max(1, assignedScanning || 100);

  const commitCandidate = (candidate: AutoScheduleCandidate) => {
    plan.push(candidate);
    workingSchedules.push({
      id: `preview_${plan.length}`,
      deskId: '',
      scheduleDate: candidate.scheduleDate,
      deoName: candidate.deoName,
      shift: candidate.shift,
      duties: candidate.duties,
      iasOfficer: candidate.iasOfficer,
      assignedFiles:
        candidate.assignedScanning + candidate.assignedUploading + candidate.assignedForwarding,
      completedFiles: 0,
      assignedScanning: candidate.assignedScanning,
      assignedUploading: candidate.assignedUploading,
      assignedForwarding: candidate.assignedForwarding,
      scannedFiles: 0,
      uploadedFiles: 0,
      forwardedFiles: 0,
      status: 'scheduled',
      workstation: '',
      remarks: candidate.reason,
      createdByName: '',
      createdAtIso: '',
      updatedAtIso: '',
    });
  };

  const pickEligibleFromCohort = (
    cohort: DeoRosterEntry[],
    targetShift: ShiftName,
    duties: DeoDutyType[],
    scanAmt: number,
    preferFewestNights = false
  ): DeoRosterEntry | null => {
    const indices = cohort.map((_, i) => i);
    if (preferFewestNights) {
      indices.sort(
        (iA, iB) =>
          totalNightCount(cohort[iA].displayName) - totalNightCount(cohort[iB].displayName) ||
          totalDutyCount(cohort[iA].displayName) - totalDutyCount(cohort[iB].displayName)
      );
    }
    for (const idx of indices) {
      const candidate = cohort[idx];
      const check = validateDeoShiftAssignment({
        deoName: candidate.displayName,
        scheduleDate,
        shift: targetShift,
        duties,
        assignedScanning: scanAmt,
        existingSchedules: workingSchedules,
        deoRoster: uniqueRoster,
      });
      if (check.ok) {
        cohort.splice(idx, 1);
        return candidate;
      }
    }
    return null;
  };

  // Step 1: Morning Shift (Upload & Forwarding, up to 3) — STRICTLY BDO Office DEOs
  while (upFwdCountByShift.Morning < uploadFwdPerShift && bdoMorningPool.length > 0) {
    const picked = pickEligibleFromCohort(
      bdoMorningPool,
      'Morning',
      ['Uploading', 'Forwarding'],
      0,
      false
    );
    if (!picked) break;
    upFwdCountByShift.Morning += 1;
    commitCandidate({
      scheduleDate,
      deoName: picked.displayName,
      shift: 'Morning',
      roleLabel: 'Upload & Forwarding',
      duties: ['Uploading', 'Forwarding'],
      iasOfficer,
      assignedScanning: 0,
      assignedUploading: upTarget,
      assignedForwarding: fwdTarget,
      reason: `Morning Shift (BDO Office) · Upload & Forwarding (${upFwdCountByShift.Morning}/${uploadFwdPerShift})`,
    });
  }
  // Any remaining BDO Office DEOs beyond the Morning target of 3
  for (const surplus of bdoMorningPool) {
    skipped.push({
      deoName: surplus.displayName,
      reason: `Morning Shift target (${uploadFwdPerShift}/${uploadFwdPerShift}) already filled (BDO Office DEOs deploy in Morning only)`,
    });
  }

  // Step 2: Female DEOs — STRICTLY Day Shift ONLY (fill Day Up/Fwd up to 3 first, then Day Scanning)
  while (upFwdCountByShift.Day < uploadFwdPerShift && femaleDayPool.length > 0) {
    const picked = pickEligibleFromCohort(
      femaleDayPool,
      'Day',
      ['Uploading', 'Forwarding'],
      0,
      false
    );
    if (!picked) break;
    upFwdCountByShift.Day += 1;
    commitCandidate({
      scheduleDate,
      deoName: picked.displayName,
      shift: 'Day',
      roleLabel: 'Upload & Forwarding',
      duties: ['Uploading', 'Forwarding'],
      iasOfficer,
      assignedScanning: 0,
      assignedUploading: upTarget,
      assignedForwarding: fwdTarget,
      reason: `Day Shift (Female · ${picked.office}) · Upload & Forwarding (${upFwdCountByShift.Day}/${uploadFwdPerShift})`,
    });
  }
  while (femaleDayPool.length > 0) {
    const picked = pickEligibleFromCohort(femaleDayPool, 'Day', ['Scanning'], scanTarget, false);
    if (!picked) {
      const leftover = femaleDayPool.shift()!;
      skipped.push({
        deoName: leftover.displayName,
        reason: `No conflict-free Day Shift slot available on ${dateLabel}`,
      });
      continue;
    }
    commitCandidate({
      scheduleDate,
      deoName: picked.displayName,
      shift: 'Day',
      roleLabel: 'Scanning (Day Only)',
      duties: ['Scanning'],
      iasOfficer,
      assignedScanning: scanTarget,
      assignedUploading: 0,
      assignedForwarding: 0,
      reason: `Day Shift (Female · ${picked.office}) · Scanning Only`,
    });
  }

  // Step 3: Others (Male BSK / VLE) — Rest of the shifts: Day (remaining Up/Fwd), Evening (3 Up/Fwd), Night (3 Up/Fwd)
  const restShiftOrder: ShiftName[] = ['Day', 'Evening', 'Night'];
  for (let slot = 0; slot < uploadFwdPerShift; slot++) {
    for (const sh of restShiftOrder) {
      if (upFwdCountByShift[sh] >= uploadFwdPerShift) continue;
      const picked = pickEligibleFromCohort(
        othersPool,
        sh,
        ['Uploading', 'Forwarding'],
        0,
        sh === 'Night'
      );
      if (!picked) continue;
      upFwdCountByShift[sh] += 1;
      commitCandidate({
        scheduleDate,
        deoName: picked.displayName,
        shift: sh,
        roleLabel: 'Upload & Forwarding',
        duties: ['Uploading', 'Forwarding'],
        iasOfficer,
        assignedScanning: 0,
        assignedUploading: upTarget,
        assignedForwarding: fwdTarget,
        reason: `${sh} Shift (${picked.office}) · Upload & Forwarding (${upFwdCountByShift[sh]}/${uploadFwdPerShift})`,
      });
    }
  }

  // Step 4: Assign ALL remaining eligible Male BSK / VLE DEOs exclusively to Day Shift — Scanning
  while (othersPool.length > 0) {
    const picked = pickEligibleFromCohort(othersPool, 'Day', ['Scanning'], scanTarget, false);
    if (!picked) {
      const leftover = othersPool.shift()!;
      skipped.push({
        deoName: leftover.displayName,
        reason: `No conflict-free Day Shift slot available on ${dateLabel}`,
      });
      continue;
    }
    commitCandidate({
      scheduleDate,
      deoName: picked.displayName,
      shift: 'Day',
      roleLabel: 'Scanning (Day Only)',
      duties: ['Scanning'],
      iasOfficer,
      assignedScanning: scanTarget,
      assignedUploading: 0,
      assignedForwarding: 0,
      reason: `Day Shift (${picked.office}) · Scanning Only`,
    });
  }

  // Sort plan cleanly in shift order: Morning -> Day (Up/Fwd then Scanning) -> Evening -> Night
  const rankShift: Record<ShiftName, number> = { Morning: 0, Day: 1, Evening: 2, Night: 3 };
  plan.sort(
    (a, b) =>
      rankShift[a.shift] - rankShift[b.shift] ||
      (a.roleLabel === b.roleLabel
        ? a.deoName.localeCompare(b.deoName)
        : a.roleLabel === 'Upload & Forwarding'
        ? -1
        : 1)
  );

  return {
    plan,
    skipped,
    projectedCoverage: computeShiftCoverageForDate(workingSchedules, scheduleDate, uploadFwdPerShift),
  };
}
