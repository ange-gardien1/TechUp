import { db } from './client';
import { payments, repairQuotes, repairRequests, ratings, repairUpdates, users } from './schema';
import { createNotifications } from './notification-service';
import { and, eq, inArray } from 'drizzle-orm';

export async function createRepairRequest(input: {
  customerId: number;
  deviceType: string;
  brand?: string;
  model?: string;
  issueDescription: string;
  serviceAddress?: string;
  customerPhone: string;
  latitude?: number;
  longitude?: number;
  preferredTime?: string;
  images?: string[];
  serviceFee?: number;
  status?: string;
  paymentStatus?: string;
}) {
  const [request] = await db.insert(repairRequests).values({
    customerId: input.customerId,
    deviceType: input.deviceType,
    brand: input.brand,
    model: input.model,
    issueDescription: input.issueDescription,
    serviceAddress: input.serviceAddress,
    customerPhone: input.customerPhone,
    latitude: input.latitude,
    longitude: input.longitude,
    preferredTime: input.preferredTime,
    images: input.images ?? [],
    serviceFee: input.serviceFee ?? 0,
    status: input.status ?? 'submitted',
    paymentStatus: input.paymentStatus ?? 'pending',
  }).returning();

  const managers = await db.select({ id: users.id }).from(users).where(eq(users.role, 'manager'));
  await createNotifications([
    {
      userId: input.customerId,
      title: 'Repair request submitted',
      body: 'Your repair request has been received and is awaiting review.',
      type: 'repair',
      referenceId: request.id,
    },
    ...managers.map((manager) => ({
      userId: manager.id,
      title: 'Repair request needs review',
      body: `A new ${request.deviceType} repair request is waiting for your review.`,
      type: 'job',
      referenceId: request.id,
    })),
  ]);

  return request;
}

export async function assignRepairRequest(
  repairRequestId: number,
  technicianId: number,
  serviceFee: number,
  managerId?: number,
) {
  const [request] = await db.update(repairRequests)
    .set({ technicianId, serviceFee, status: 'technician_assigned', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: managerId ?? null,
    assignedTechnicianId: technicianId,
    message: `Technician #${technicianId} assigned to the request.`,
    status: 'technician_assigned',
    isCustomerVisible: false,
  });

  await createNotifications([
    { userId: request.customerId ?? 0, title: 'Technician assigned', body: 'A technician has been assigned to your request.', type: 'repair', referenceId: request.id },
    { userId: technicianId, title: 'New job assigned', body: 'A new repair request is ready for your review.', type: 'job', referenceId: request.id },
  ]);

  return request;
}

export async function setRepairSchedule(repairRequestId: number, preferredTime: string, technicianId?: number | null, note?: string) {
  const [request] = await db.update(repairRequests)
    .set({ preferredTime, technicianId: technicianId ?? repairRequests.technicianId, status: 'scheduled', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: technicianId ?? request.technicianId,
    assignedTechnicianId: technicianId ?? request.technicianId,
    message: note ?? `Technician confirmed the service time: ${preferredTime}.`,
    status: 'technician_confirmed',
    isCustomerVisible: false,
  });

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Service schedule confirmed',
    body: note ? `The repair has been scheduled for ${preferredTime}. ${note}` : `The repair has been scheduled for ${preferredTime}.`,
    type: 'repair',
    referenceId: request.id,
  }]);

  return request;
}

export async function acceptCustomerSchedule(repairRequestId: number, technicianId: number) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'scheduled', updatedAt: new Date() })
    .where(and(
      eq(repairRequests.id, repairRequestId),
      eq(repairRequests.technicianId, technicianId),
      eq(repairRequests.status, 'technician_assigned'),
    ))
    .returning();

  if (!request) {
    throw new Error('This customer preferred time is no longer awaiting your response.');
  }

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: technicianId,
    assignedTechnicianId: technicianId,
    message: `Technician confirmed the customer's preferred time: ${request.preferredTime}.`,
    status: 'technician_confirmed',
    isCustomerVisible: false,
  });

  if (request.customerId) {
    await createNotifications([{
      userId: request.customerId,
      title: 'Service schedule confirmed',
      body: `The assigned technician accepted your preferred time: ${request.preferredTime}.`,
      type: 'repair',
      referenceId: request.id,
    }]);
  }

  return request;
}

export async function rejectCustomerSchedule(repairRequestId: number, technicianId: number) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'schedule_rejected', technicianId: null, updatedAt: new Date() })
    .where(and(
      eq(repairRequests.id, repairRequestId),
      eq(repairRequests.technicianId, technicianId),
      eq(repairRequests.status, 'technician_assigned'),
    ))
    .returning();

  if (!request) {
    throw new Error('This request is no longer assigned to you.');
  }

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: technicianId,
    assignedTechnicianId: technicianId,
    message: `Technician declined the customer's preferred time: ${request.preferredTime}.`,
    status: 'technician_declined',
    isCustomerVisible: false,
  });

  const managers = await db.select({ id: users.id }).from(users).where(eq(users.role, 'manager'));
  const managerNotifications = managers.map((manager) => ({
    userId: manager.id,
    title: 'Customer time declined',
    body: `The assigned technician cannot meet the customer's preferred time (${request.preferredTime}). Please assign another technician.`,
    type: 'job',
    referenceId: request.id,
  }));
  const notificationsToCreate = request.customerId
    ? [
        {
          userId: request.customerId,
          title: 'Finding another technician',
          body: 'The assigned technician cannot meet your preferred time. A manager will assign another technician.',
          type: 'repair',
          referenceId: request.id,
        },
        ...managerNotifications,
      ]
    : managerNotifications;

  if (notificationsToCreate.length > 0) {
    await createNotifications(notificationsToCreate);
  }

  return request;
}

export async function rejectIncompleteRequest(repairRequestId: number, reason: string) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'rejected', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Request rejected',
    body: reason || 'Your request has been rejected because the required information is missing or incomplete.',
    type: 'repair',
    referenceId: request.id,
  }]);

  return request;
}

export async function cancelRepairRequest(repairRequestId: number, customerId: number, reason?: string) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'cancelled', paymentStatus: 'cancelled', updatedAt: new Date() })
    .where(and(
      eq(repairRequests.id, repairRequestId),
      eq(repairRequests.customerId, customerId),
      inArray(repairRequests.status, [
        'submitted',
        'under_review',
        'technician_assigned',
        'schedule_rejected',
        'scheduled',
        'customer_approval',
      ]),
    ))
    .returning();

  if (!request) {
    throw new Error('This request can no longer be stopped. Once you approve the quotation, contact the manager for help.');
  }

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Request stopped',
    body: reason || 'Your repair request has been stopped and the company has been notified.',
    type: 'repair',
    referenceId: request.id,
  }]);

  return request;
}

export async function escalateRepairRequestToAdmin(repairRequestId: number, reason?: string) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'escalated', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  const admins = await db.select().from(users).where(eq(users.role, 'admin'));

  if (admins.length > 0) {
    await createNotifications(
      admins.map((admin) => ({
        userId: admin.id,
        title: 'Manager escalation',
        body: reason || 'A repair request has been escalated for admin review and decision-making.',
        type: 'admin',
        referenceId: request.id,
      })),
    );
  }

  return request;
}

export async function confirmServiceFee(repairRequestId: number) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'approved', paymentStatus: 'paid' })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Service fee paid',
    body: 'The service fee has been confirmed. The technician can now proceed.',
    type: 'payment',
    referenceId: request.id,
  }]);

  return request;
}

export async function addTechnicianRepairNote(repairRequestId: number, technicianId: number, message: string, status?: string) {
  const [request] = await db.select().from(repairRequests).where(eq(repairRequests.id, repairRequestId));
  if (!request) throw new Error('Repair request not found.');

  const [update] = await db.insert(repairUpdates).values({
    repairRequestId,
    userId: technicianId,
    message: message.trim() || 'Technician updated this repair request.',
    status: status ?? 'diagnosis_update',
    isCustomerVisible: false,
  }).returning();

  const managers = await db.select({ id: users.id }).from(users).where(eq(users.role, 'manager'));
  if (managers.length > 0) {
    await createNotifications(managers.map((manager) => ({
      userId: manager.id,
      title: 'Technician update received',
      body: `The technician added a private update to repair request #${repairRequestId}.`,
      type: 'job',
      referenceId: repairRequestId,
    })));
  }

  return update;
}

export async function createRepairQuote(
  repairRequestId: number,
  technicianId: number,
  input: {
    diagnosis: string;
    partName?: string;
    partCondition?: 'new' | 'second_hand' | 'not_required';
    partCost: number;
    laborCost: number;
    contactPhone: string;
  },
) {
  const laborCost = Number(input.laborCost);
  const partCost = Number(input.partCost);
  const total = laborCost + partCost;
  const partName = input.partName?.trim() || null;
  const partCondition = partName ? input.partCondition ?? 'new' : 'not_required';
  const noteText = [
    input.diagnosis.trim(),
    partName ? `${partCondition === 'new' ? 'New' : 'Second-hand'} part: ${partName}` : 'No replacement part required.',
    `Part cost: ${partCost.toLocaleString()} RWF`,
    `Labor: ${laborCost.toLocaleString()} RWF`,
    `Total due: ${total.toLocaleString()} RWF`,
  ].join(' | ');

  const [quote] = await db.insert(repairQuotes).values({
    repairRequestId,
    technicianId,
    amount: total,
    laborHours: 1,
    estimatedCompletion: 'Within 24 hours',
    diagnosis: input.diagnosis.trim(),
    partName,
    partCondition,
    partCost,
    laborCost,
    contactPhone: input.contactPhone,
    notes: noteText,
    status: 'pending',
  }).returning();

  const [request] = await db.update(repairRequests)
    .set({ technicianId, quoteAmount: total, status: 'customer_approval', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Repair quote ready',
    body: `A repair quote has been prepared for ${request.deviceType || 'your device'} for ${total.toLocaleString()} RWF. Please review and approve or reject it.`,
    type: 'quote',
    referenceId: request.id,
  }]);

  return { quote, request };
}

export async function approveRepairQuote(repairRequestId: number) {
  await db.update(repairQuotes)
    .set({ status: 'approved', updatedAt: new Date() })
    .where(and(eq(repairQuotes.repairRequestId, repairRequestId), eq(repairQuotes.status, 'pending')));

  const [request] = await db.update(repairRequests)
    .set({ status: 'repair_in_progress', paymentStatus: 'pending', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Quote approved',
    body: 'The repair quote was approved and work has started.',
    type: 'repair',
    referenceId: request.id,
  }]);
  if (request.technicianId) {
    await createNotifications([{
      userId: request.technicianId,
      title: 'Customer approved the quote',
      body: 'The customer approved the repair quote. You can begin the repair.',
      type: 'job',
      referenceId: request.id,
    }]);
  }

  return request;
}

export async function rejectRepairQuote(repairRequestId: number) {
  await db.update(repairQuotes)
    .set({ status: 'rejected', updatedAt: new Date() })
    .where(and(eq(repairQuotes.repairRequestId, repairRequestId), eq(repairQuotes.status, 'pending')));

  const [request] = await db.update(repairRequests)
    .set({ status: 'rejected', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Quote rejected',
    body: 'The repair quote was rejected and the request was sent back for review.',
    type: 'repair',
    referenceId: request.id,
  }]);
  if (request.technicianId) {
    await createNotifications([{
      userId: request.technicianId,
      title: 'Customer rejected the quote',
      body: 'The customer rejected the repair quote. Review the request with your manager.',
      type: 'job',
      referenceId: request.id,
    }]);
  }

  return request;
}

export async function completeRepair(repairRequestId: number, notes: string, photoUrl?: string) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'completed', completedAt: new Date(), updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: request.technicianId ?? null,
    message: notes,
    status: 'completed',
    isCustomerVisible: false,
  });

  if (photoUrl) {
    await db.insert(repairUpdates).values({
      repairRequestId,
      userId: request.technicianId ?? null,
      message: 'Repair photo uploaded',
      status: 'completed',
      isCustomerVisible: false,
    });
  }

  const notificationsToCreate = [
    ...(request.customerId ? [{
      userId: request.customerId,
      title: 'Repair completed',
      body: 'The technician has completed the repair and the manager will review the closure.',
      type: 'repair',
      referenceId: request.id,
    }] : []),
    ...((await db.select({ id: users.id }).from(users).where(eq(users.role, 'manager'))).map((manager) => ({
      userId: manager.id,
      title: 'Repair ready for closure review',
      body: `The technician completed repair request #${request.id}. Review and approve closure.`,
      type: 'job',
      referenceId: request.id,
    }))),
  ];
  if (notificationsToCreate.length > 0) {
    await createNotifications(notificationsToCreate);
  }

  return request;
}

export async function closeRepairRequest(repairRequestId: number, managerId: number, reason?: string) {
  const [request] = await db.update(repairRequests)
    .set({ status: 'closed', paymentStatus: 'paid', completedAt: new Date(), updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await db.insert(repairUpdates).values({
    repairRequestId,
    userId: managerId,
    message: reason ?? 'Manager approved the completion and closed the service request.',
    status: 'closed',
    isCustomerVisible: false,
  });

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Repair closed',
    body: 'Your repair request has been closed and marked complete. You can now rate the technician.',
    type: 'repair',
    referenceId: request.id,
  }]);

  return request;
}

export async function finalizePayment(repairRequestId: number, amount: number, paymentMethod: string) {
  const [request] = await db.update(repairRequests)
    .set({ paymentStatus: 'paid', updatedAt: new Date() })
    .where(eq(repairRequests.id, repairRequestId))
    .returning();

  await db.insert(payments).values({
    repairRequestId,
    payerId: request.customerId ?? 0,
    amount,
    currency: 'RWF',
    method: paymentMethod,
    status: 'paid',
    transactionReference: `txn-${repairRequestId}-${Date.now()}`,
    paidAt: new Date(),
  });

  await createNotifications([{
    userId: request.customerId ?? 0,
    title: 'Final payment received',
    body: `Your final payment of ${amount.toLocaleString()} RWF has been recorded.`,
    type: 'payment',
    referenceId: request.id,
    dedupeKey: `repair:${request.id}:final-payment`,
  }]);

  return request;
}

export async function submitRating(repairRequestId: number, customerId: number, technicianId: number, score: number, comment?: string) {
  return db.transaction(async (transaction) => {
    const [rating] = await transaction.insert(ratings).values({
      repairRequestId,
      customerId,
      technicianId,
      score,
      comment,
    }).returning();

    await transaction.update(repairRequests)
      .set({ status: 'closed', updatedAt: new Date() })
      .where(eq(repairRequests.id, repairRequestId));

    return rating;
  });
}
