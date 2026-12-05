import type { Express } from 'express';
import { and, desc, eq, isNotNull, lt, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getMissedScheduledAt } from '../../lib/repairWorkflow';
import {
  db,
  getManagerAnalyticsSummary,
  managerExpenses,
  notifications,
  payments,
  repairRequests,
  users,
} from '../../routes/context';

const validPeriods = ['daily', 'weekly', 'monthly', 'yearly'] as const;
type Period = typeof validPeriods[number];

export function registerManagerRoutes(app: Express) {
  app.get('/manager/analytics', async (req, res) => {
    if (req.auth?.role !== 'manager') {
      return res.status(403).json({ error: 'Only a manager can load business analytics.' });
    }

    const rawPeriod = String(req.query.period ?? 'monthly');
    const period: Period = validPeriods.includes(rawPeriod as Period) ? rawPeriod as Period : 'monthly';
    try {
      return res.json(await getManagerAnalyticsSummary(period));
    } catch (error) {
      console.error('Manager analytics error', error);
      return res.status(500).json({ error: 'Unable to load manager analytics.' });
    }
  });

  app.get('/manager/expenses', async (req, res) => {
    if (req.auth?.role !== 'manager') {
      return res.status(403).json({ error: 'Only a manager can view business expenses.' });
    }

    try {
      const rows = await db.select({
        id: managerExpenses.id,
        category: managerExpenses.category,
        description: managerExpenses.description,
        amount: managerExpenses.amount,
        currency: managerExpenses.currency,
        occurredAt: managerExpenses.occurredAt,
        createdAt: managerExpenses.createdAt,
      }).from(managerExpenses).orderBy(desc(managerExpenses.occurredAt)).limit(200);
      return res.json(rows);
    } catch (error) {
      console.error('Manager expenses read error', error);
      return res.status(500).json({ error: 'Unable to load business expenses.' });
    }
  });

  app.post('/manager/expenses', async (req, res) => {
    if (req.auth?.role !== 'manager') {
      return res.status(403).json({ error: 'Only a manager can record business expenses.' });
    }

    const category = String(req.body?.category ?? '');
    const description = String(req.body?.description ?? '').trim();
    const amount = Number(req.body?.amount);
    const currency = String(req.body?.currency ?? 'RWF').trim().toUpperCase();
    const occurredAt = req.body?.occurredAt === undefined ? new Date() : new Date(req.body.occurredAt);
    if (!['repair_cost', 'operating_expense'].includes(category)) {
      return res.status(400).json({ error: 'Choose a valid expense category.' });
    }
    if (description.length < 3 || description.length > 240) {
      return res.status(400).json({ error: 'Enter an expense description between 3 and 240 characters.' });
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000_000) {
      return res.status(400).json({ error: 'Enter a valid positive expense amount.' });
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      return res.status(400).json({ error: 'Enter a valid three-letter currency code.' });
    }
    if (Number.isNaN(occurredAt.getTime())) {
      return res.status(400).json({ error: 'Enter a valid expense date.' });
    }

    try {
      const [expense] = await db.insert(managerExpenses).values({
        createdById: req.auth.userId,
        category,
        description,
        amount,
        currency,
        occurredAt,
      }).returning();
      return res.status(201).json(expense);
    } catch (error) {
      console.error('Manager expense create error', error);
      return res.status(500).json({ error: 'Unable to record the business expense.' });
    }
  });

  app.get('/manager/alerts', async (req, res) => {
    if (req.auth?.role !== 'manager') {
      return res.status(403).json({ error: 'Only a manager can view operational alerts.' });
    }

    const assignedTechnician = alias(users, 'assigned_technician');
    const [requestRows, paidPayments, managerNotifications] = await Promise.all([
      db.select({
        id: repairRequests.id,
        customerId: repairRequests.customerId,
        customerName: users.fullName,
        deviceType: repairRequests.deviceType,
        status: repairRequests.status,
        technicianId: repairRequests.technicianId,
        technicianName: assignedTechnician.fullName,
        preferredTime: repairRequests.preferredTime,
        expectedCompletionAt: repairRequests.expectedCompletionAt,
        updatedAt: repairRequests.updatedAt,
        paymentStatus: repairRequests.paymentStatus,
        quoteAmount: repairRequests.quoteAmount,
        serviceFee: repairRequests.serviceFee,
      }).from(repairRequests)
        .leftJoin(users, eq(repairRequests.customerId, users.id))
        .leftJoin(assignedTechnician, eq(repairRequests.technicianId, assignedTechnician.id)),
      db.select({
        repairRequestId: payments.repairRequestId,
        amount: payments.amount,
        currency: payments.currency,
        status: payments.status,
      }).from(payments).where(eq(payments.status, 'paid')),
      db.select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        type: notifications.type,
        referenceId: notifications.referenceId,
        isRead: notifications.isRead,
        createdAt: notifications.createdAt,
      }).from(notifications)
        .where(eq(notifications.userId, req.auth.userId))
        .orderBy(desc(notifications.createdAt))
        .limit(100),
    ]);

    const paidByRequest = new Map<number, number>();
    for (const payment of paidPayments) {
      if (payment.repairRequestId === null || (payment.currency || 'USD') !== 'RWF') continue;
      paidByRequest.set(
        payment.repairRequestId,
        (paidByRequest.get(payment.repairRequestId) ?? 0) + Number(payment.amount),
      );
    }

    const now = new Date();
    const activeStatus = (status: string | null) =>
      !['completed', 'closed', 'cancelled', 'rejected'].includes(String(status ?? '').toLowerCase());
    const overdue = requestRows.filter((request) =>
      request.expectedCompletionAt !== null
      && request.expectedCompletionAt < now
      && activeStatus(request.status),
    ).map((request) => ({
      ...request,
      overdueMilliseconds: now.getTime() - request.expectedCompletionAt!.getTime(),
      priority: now.getTime() - request.expectedCompletionAt!.getTime() >= 86_400_000 ? 'critical' : 'high',
    }));
    const missedSchedules = requestRows.flatMap((request) => {
      const scheduledAt = getMissedScheduledAt(request.status, request.preferredTime, now);
      if (!scheduledAt) return [];
      const overdueMilliseconds = now.getTime() - scheduledAt.getTime();
      return [{
        ...request,
        scheduledAt,
        overdueMilliseconds,
        priority: overdueMilliseconds >= 86_400_000 ? 'critical' : 'high',
      }];
    });
    const confirmations = requestRows.filter((request) =>
      request.status === 'technician_assigned'
      && request.technicianId !== null
      && Boolean(request.preferredTime),
    ).map((request) => ({
      ...request,
      elapsedMilliseconds: Math.max(0, now.getTime() - request.updatedAt.getTime()),
      priority: now.getTime() - request.updatedAt.getTime() >= 86_400_000 ? 'high' : 'normal',
    }));
    const unpaid = requestRows.filter((request) =>
      String(request.paymentStatus ?? '').toLowerCase() !== 'paid',
    ).map((request) => ({
      id: request.id,
      customerName: request.customerName ?? 'Unknown customer',
      amountDue: Math.max(
        0,
        Number(request.quoteAmount ?? request.serviceFee ?? 0) - (paidByRequest.get(request.id) ?? 0),
      ),
      currency: 'RWF',
      paymentStatus: request.paymentStatus ?? 'pending',
      dueAt: null,
    })).filter((request) => request.amountDue > 0);

    return res.json({
      overdue,
      missedSchedules,
      confirmations,
      unpaid,
      notifications: managerNotifications,
      unresolvedCount: overdue.length + missedSchedules.length + confirmations.length + unpaid.length
        + managerNotifications.filter((notification) => !notification.isRead).length,
    });
  });

  app.get('/manager/alerts/count', async (req, res) => {
    if (req.auth?.role !== 'manager') {
      return res.status(403).json({ error: 'Only a manager can view operational alerts.' });
    }
    try {
      const [unreadNotifications] = await db.select({
        count: sql<number>`count(*)::int`,
      })
        .from(notifications)
        .where(and(eq(notifications.userId, req.auth.userId), eq(notifications.isRead, false)));
      const [overdueRequests] = await db.select({
        count: sql<number>`count(*)::int`,
      })
        .from(repairRequests)
        .where(and(
          isNotNull(repairRequests.expectedCompletionAt),
          lt(repairRequests.expectedCompletionAt, new Date()),
          notInArray(repairRequests.status, ['completed', 'closed', 'cancelled', 'rejected']),
        ));
      const [confirmations] = await db.select({
        count: sql<number>`count(*)::int`,
      }).from(repairRequests)
        .where(and(
          eq(repairRequests.status, 'technician_assigned'),
          isNotNull(repairRequests.technicianId),
          isNotNull(repairRequests.preferredTime),
        ));
      const [unpaid] = await db.select({
        count: sql<number>`count(*)::int`,
      }).from(repairRequests)
        .where(and(
          notInArray(repairRequests.paymentStatus, ['paid']),
          sql`COALESCE(${repairRequests.quoteAmount}, ${repairRequests.serviceFee}, 0) > 0`,
        ));
      const scheduledRows = await db.select({
        status: repairRequests.status,
        preferredTime: repairRequests.preferredTime,
      }).from(repairRequests)
        .where(and(
          eq(repairRequests.status, 'scheduled'),
          isNotNull(repairRequests.preferredTime),
        ));
      const now = new Date();
      const missedSchedules = scheduledRows.filter((request) =>
        getMissedScheduledAt(request.status, request.preferredTime, now) !== null,
      ).length;
      return res.json({
        unreadNotifications: unreadNotifications.count,
        overdueRequests: overdueRequests.count,
        missedSchedules,
        confirmations: confirmations.count,
        unpaid: unpaid.count,
        unresolvedCount: unreadNotifications.count + overdueRequests.count + missedSchedules + confirmations.count + unpaid.count,
      });
    } catch (error) {
      console.error('Manager alert count error', error);
      return res.status(500).json({ error: 'Unable to load the alert count.' });
    }
  });
}
