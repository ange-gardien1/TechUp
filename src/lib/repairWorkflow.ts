export const repairStatusFlow = [
  { label: 'Submitted', key: 'submitted' },
  { label: 'Review', key: 'under_review' },
  { label: 'Assigned', key: 'technician_assigned' },
  { label: 'Scheduled', key: 'scheduled' },
  { label: 'Approval', key: 'customer_approval' },
  { label: 'Repair', key: 'repair_in_progress' },
  { label: 'Done', key: 'completed' },
  { label: 'Closed', key: 'closed' },
] as const;

const repairStatusIndexMap: Record<string, number> = {
  submitted: 0,
  pending: 0,
  under_review: 1,
  schedule_rejected: 1,
  review: 1,
  technician_assigned: 2,
  assigned: 2,
  scheduled: 3,
  customer_approval: 4,
  approved: 4,
  repair_in_progress: 5,
  in_progress: 5,
  completed: 6,
  closed: 7,
  rejected: 7,
  cancelled: 7,
};

const inactiveTechnicianStatuses = new Set(['closed', 'cancelled', 'rejected']);

export function getMissedScheduledAt(
  status: string | null | undefined,
  preferredTime: string | null | undefined,
  now: Date,
): Date | null {
  if (String(status ?? '').trim().toLowerCase() !== 'scheduled' || !preferredTime) return null;

  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(preferredTime);
  if (!match) return null;
  const [, datePart, hourPart, minutePart] = match;
  const hour = Number(hourPart);
  const minute = Number(minutePart);
  const dateValidation = new Date(`${datePart}T00:00:00.000Z`);
  if (
    Number.isNaN(dateValidation.getTime())
    || dateValidation.toISOString().slice(0, 10) !== datePart
    || hour > 23
    || minute > 59
  ) return null;

  // SchedulePicker stores Rwanda wall-clock times without a timezone suffix.
  const scheduledAt = new Date(`${preferredTime}:00+02:00`);
  return scheduledAt < now ? scheduledAt : null;
}

export function summarizeTechnicianRatings(
  ratings: readonly { technicianId: number; score: number }[],
): Map<number, { average: number; count: number }> {
  const totals = new Map<number, { total: number; count: number }>();
  for (const rating of ratings) {
    const summary = totals.get(rating.technicianId) ?? { total: 0, count: 0 };
    summary.total += rating.score;
    summary.count += 1;
    totals.set(rating.technicianId, summary);
  }
  return new Map(
    [...totals].map(([technicianId, summary]) => [
      technicianId,
      { average: summary.total / summary.count, count: summary.count },
    ]),
  );
}

export function isActiveTechnicianJob(status: string | null | undefined): boolean {
  return !inactiveTechnicianStatuses.has(String(status ?? '').trim().toLowerCase());
}

export function getRepairStatusIndex(status: string | null | undefined): number {
  const normalized = String(status ?? 'submitted').toLowerCase().replace(/\s+/g, '_');
  return repairStatusIndexMap[normalized] ?? 0;
}

export function formatRepairStatus(status: string | null | undefined): string {
  if (status === 'schedule_rejected') {
    return 'Technician being reassigned';
  }
  return String(status ?? 'submitted').replace(/_/g, ' ');
}
