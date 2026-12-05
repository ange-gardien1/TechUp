import { count, desc, eq, sql } from 'drizzle-orm';
import { db } from './client';
import { getMissedScheduledAt, isActiveTechnicianJob, summarizeTechnicianRatings } from '../lib/repairWorkflow';
import {
  customerProfiles,
  cmsPages,
  chats,
  disputes,
  managerExpenses,
  notifications,
  orderItems,
  orders,
  payments,
  platformSettings,
  products,
  ratings,
  repairPhotos,
  repairQuotes,
  repairRequests,
  repairUpdates,
  serviceCategories,
  technicianProfiles,
  users,
} from './schema';

let databaseInitialization: Promise<void> | null = null;

export function initializeDevelopmentDatabase(): Promise<void> {
  if (process.env.NODE_ENV !== 'development' || process.env.ALLOW_DEVELOPMENT_SEED !== 'true') {
    return Promise.reject(new Error(
      'Development database initialization requires NODE_ENV=development and ALLOW_DEVELOPMENT_SEED=true.',
    ));
  }

  if (!databaseInitialization) {
    databaseInitialization = initializeDatabaseOnce().catch((error: unknown) => {
      databaseInitialization = null;
      throw error;
    });
  }

  return databaseInitialization;
}

async function initializeDatabaseOnce() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      phone TEXT,
      role TEXT NOT NULL DEFAULT 'customer',
      status TEXT NOT NULL DEFAULT 'active',
      profile_image_url TEXT,
      is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS customer_profiles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      address TEXT,
      city TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      emergency_contact_name TEXT,
      emergency_contact_phone TEXT,
      preferred_language TEXT DEFAULT 'en',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS technician_profiles (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      bio TEXT,
      specializations TEXT,
      years_experience INTEGER DEFAULT 0,
      availability_status TEXT DEFAULT 'available',
      current_latitude DOUBLE PRECISION,
      current_longitude DOUBLE PRECISION,
      rating DOUBLE PRECISION DEFAULT 0,
      completed_jobs INTEGER DEFAULT 0,
      earnings DOUBLE PRECISION DEFAULT 0,
      vehicle_type TEXT,
      license_number TEXT,
      is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS service_categories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      icon TEXT,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS repair_requests (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      technician_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      category_id INTEGER REFERENCES service_categories(id),
      device_type TEXT NOT NULL,
      brand TEXT,
      model TEXT,
      issue_description TEXT NOT NULL,
      service_address TEXT,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      preferred_time TEXT,
      images JSONB DEFAULT '[]'::jsonb,
      service_fee DOUBLE PRECISION DEFAULT 0,
      quote_amount DOUBLE PRECISION,
      status TEXT NOT NULL DEFAULT 'submitted',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      is_gps_shared BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      completed_at TIMESTAMPTZ
    );
  `);
  await db.execute(sql`
    ALTER TABLE repair_requests
    ADD COLUMN IF NOT EXISTS customer_phone TEXT;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS repair_quotes (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE NOT NULL,
      technician_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      amount DOUBLE PRECISION NOT NULL,
      labor_hours INTEGER DEFAULT 1,
      estimated_completion TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);
  await db.execute(sql`
    ALTER TABLE repair_quotes
      ADD COLUMN IF NOT EXISTS diagnosis TEXT,
      ADD COLUMN IF NOT EXISTS part_name TEXT,
      ADD COLUMN IF NOT EXISTS part_condition TEXT,
      ADD COLUMN IF NOT EXISTS part_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS labor_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS contact_phone TEXT;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS repair_photos (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE NOT NULL,
      technician_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      photo_url TEXT NOT NULL,
      caption TEXT,
      uploaded_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS repair_updates (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      status TEXT,
      is_customer_visible BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);
  await db.execute(sql`
    ALTER TABLE repair_updates
    ADD COLUMN IF NOT EXISTS is_customer_visible BOOLEAN NOT NULL DEFAULT FALSE;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      sku TEXT UNIQUE,
      category TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      image_url TEXT,
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER REFERENCES users(id) ON DELETE SET NULL NOT NULL,
      order_number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
      shipping_fee DOUBLE PRECISION DEFAULT 0,
      total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'pending',
      shipping_address TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY,
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE NOT NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price DOUBLE PRECISION NOT NULL,
      total_price DOUBLE PRECISION NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE SET NULL,
      payer_id INTEGER REFERENCES users(id) ON DELETE SET NULL NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      method TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      transaction_reference TEXT UNIQUE,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS chats (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE,
      participant_one_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      participant_two_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      chat_id INTEGER REFERENCES chats(id) ON DELETE CASCADE NOT NULL,
      sender_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      message TEXT NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'text',
      attachment_url TEXT,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      reference_id INTEGER,
      dedupe_key TEXT,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);
  await db.execute(sql`
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
  `);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_unique
    ON notifications (dedupe_key);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS notification_email_deliveries (
      id SERIAL PRIMARY KEY,
      notification_id INTEGER REFERENCES notifications(id) ON DELETE CASCADE NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      locked_at TIMESTAMPTZ,
      last_error TEXT,
      provider_message_id TEXT,
      sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS notification_email_deliveries_queue_idx
    ON notification_email_deliveries (status, next_attempt_at);
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ratings (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE NOT NULL,
      customer_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      technician_id INTEGER REFERENCES users(id) ON DELETE CASCADE NOT NULL,
      score INTEGER NOT NULL,
      comment TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS disputes (
      id SERIAL PRIMARY KEY,
      repair_request_id INTEGER REFERENCES repair_requests(id) ON DELETE CASCADE,
      reported_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolved_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolution_note TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      resolved_at TIMESTAMPTZ
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS reports (
      id SERIAL PRIMARY KEY,
      report_type TEXT NOT NULL,
      summary JSONB DEFAULT '{}'::jsonb,
      generated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS platform_settings (
      id SERIAL PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS cms_pages (
      id SERIAL PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      is_published BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUsers.length === 0) {
    const insertedUsers = await db.insert(users).values([
      { fullName: 'Alicia Chen', email: 'alicia@teckup.app', role: 'customer', status: 'active' },
      { fullName: 'Mika Patel', email: 'mika@teckup.app', role: 'technician', status: 'active' },
      { fullName: 'Jordan Brooks', email: 'jordan@teckup.app', role: 'manager', status: 'active' },
      { fullName: 'Sam Rivera', email: 'sam@teckup.app', role: 'admin', status: 'active' },
    ]).returning({ id: users.id });

    const [customerUser, technicianUser, managerUser, adminUser] = insertedUsers;

    await db.insert(customerProfiles).values({
      userId: customerUser.id,
      address: '123 Market Street',
      city: 'Lagos',
      latitude: 6.5244,
      longitude: 3.3792,
      preferredLanguage: 'en',
    });

    await db.insert(technicianProfiles).values({
      userId: technicianUser.id,
      bio: 'Certified mobile and laptop technician',
      specializations: 'Smartphones,Laptops',
      yearsExperience: 7,
      rating: 4.9,
      completedJobs: 184,
      earnings: 14250,
      isVerified: true,
    });

    await db.insert(serviceCategories).values([
      { name: 'Smartphone Repair', description: 'Screen, battery, charging issues', icon: 'smartphone' },
      { name: 'Laptop Repair', description: 'Keyboard, motherboard, diagnostics', icon: 'laptop' },
      { name: 'Gadget Sales', description: 'Phones, accessories and gadgets', icon: 'device' },
    ]);

    await db.insert(products).values([
      { name: 'Smartphone Battery Pack', description: 'High-capacity replacement battery', sku: 'BAT-1001', category: 'Spare Parts', price: 49.99, stockQuantity: 22, isFeatured: true },
      { name: 'Laptop Cooling Fan', description: 'Quiet replacement fan', sku: 'FAN-2001', category: 'Spare Parts', price: 79.5, stockQuantity: 10, isFeatured: true },
      { name: 'Wireless Earbuds Pro', description: 'Noise-cancelling earbuds', sku: 'EAR-3001', category: 'Gadgets', price: 129.99, stockQuantity: 18 },
    ]);

    const repairRequest = await db.insert(repairRequests).values({
      customerId: customerUser.id,
      technicianId: technicianUser.id,
      categoryId: 1,
      deviceType: 'Smartphone',
      brand: 'iPhone',
      model: '14 Pro',
      issueDescription: 'Battery drains quickly and screen flickers',
      serviceAddress: '123 Market Street, Lagos',
      serviceFee: 25,
      quoteAmount: 89.99,
      status: 'assigned',
      paymentStatus: 'paid',
      isGpsShared: true,
    }).returning({ id: repairRequests.id });

    await db.insert(repairQuotes).values({
      repairRequestId: repairRequest[0].id,
      technicianId: technicianUser.id,
      amount: 89.99,
      laborHours: 2,
      estimatedCompletion: 'Today by 6 PM',
      notes: 'Battery replacement and screen test',
      status: 'approved',
    });

    await db.insert(repairPhotos).values({
      repairRequestId: repairRequest[0].id,
      technicianId: technicianUser.id,
      photoUrl: 'https://example.com/device.jpg',
      caption: 'Initial device condition',
    });

    await db.insert(repairUpdates).values({
      repairRequestId: repairRequest[0].id,
      userId: technicianUser.id,
      message: 'Technician started diagnostic checks',
      status: 'in-progress',
      isCustomerVisible: false,
    });

    await db.insert(orders).values({
      customerId: customerUser.id,
      orderNumber: 'ORD-1001',
      status: 'completed',
      subtotal: 129.99,
      shippingFee: 5,
      totalAmount: 134.99,
      paymentStatus: 'paid',
      shippingAddress: '123 Market Street, Lagos',
    });

    await db.insert(orderItems).values({
      orderId: 1,
      productId: 3,
      quantity: 1,
      unitPrice: 129.99,
      totalPrice: 129.99,
    });

    await db.insert(payments).values({
      orderId: 1,
      repairRequestId: repairRequest[0].id,
      payerId: customerUser.id,
      amount: 134.99,
      method: 'card',
      status: 'paid',
      transactionReference: 'txn-1001',
    });

    await db.insert(notifications).values([
      { userId: customerUser.id, title: 'Repair assigned', body: 'A technician has been assigned to your repair request.', type: 'repair' },
      { userId: technicianUser.id, title: 'New job', body: 'A new repair request is waiting for your response.', type: 'job' },
    ]);

    await db.insert(ratings).values({
      repairRequestId: repairRequest[0].id,
      customerId: customerUser.id,
      technicianId: technicianUser.id,
      score: 5,
      comment: 'Excellent service and clear communication.',
    });

    await db.insert(platformSettings).values([
      { key: 'service_fee_default', value: '25' },
      { key: 'commission_rate', value: '0.1' },
    ]);

    await db.insert(cmsPages).values({
      slug: 'about',
      title: 'About TeckUP',
      content: 'TeckUP connects customers to certified mobile technicians for convenient device repairs.',
      isPublished: true,
    });

    await db.insert(disputes).values({
      repairRequestId: repairRequest[0].id,
      reportedById: customerUser.id,
      title: 'Quote dispute',
      description: 'Customer requested a lower repair total.',
      status: 'open',
    });

    await db.insert(chats).values({
      repairRequestId: repairRequest[0].id,
      participantOneId: customerUser.id,
      participantTwoId: technicianUser.id,
    });
  }
}

export async function getDashboardSummary() {
  const [userCountResult, repairCountResult, productCountResult, orderCountResult, paymentCountResult] = await Promise.all([
    db.select({ count: count(users.id) }).from(users),
    db.select({ count: count(repairRequests.id) }).from(repairRequests),
    db.select({ count: count(products.id) }).from(products),
    db.select({ count: count(orders.id) }).from(orders),
    db.select({ count: count(payments.id) }).from(payments),
  ]);

  return {
    userCount: Number(userCountResult[0]?.count ?? 0),
    repairCount: Number(repairCountResult[0]?.count ?? 0),
    productCount: Number(productCountResult[0]?.count ?? 0),
    orderCount: Number(orderCountResult[0]?.count ?? 0),
    paymentCount: Number(paymentCountResult[0]?.count ?? 0),
  };
}

export async function getAdminDashboardSummary(
  onQueryTiming?: (name: string, elapsedMs: number) => void,
) {
  async function timedQuery<T>(name: string, query: () => PromiseLike<T>) {
    const startedAt = process.hrtime.bigint();
    try {
      const result = await query();
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      onQueryTiming?.(name, elapsedMs);
      if (elapsedMs >= 1_000) console.warn(`Slow admin dashboard query "${name}" took ${elapsedMs.toFixed(1)}ms.`);
      return result;
    } catch (error) {
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      onQueryTiming?.(name, elapsedMs);
      console.error(`Admin dashboard query "${name}" failed after ${elapsedMs.toFixed(1)}ms.`, error);
      throw error;
    }
  }

  const [userCountResult, repairRows, productCountResult, paymentTotalResult, roleCountsResult, disputeCountResult, technicians] = await Promise.all([
    timedQuery('user_count', () => db.select({ count: count(users.id) }).from(users)),
    timedQuery('admin_repair_requests', () => db.select({
      id: repairRequests.id,
      customerId: repairRequests.customerId,
      technicianId: repairRequests.technicianId,
      customerPhone: repairRequests.customerPhone,
      deviceType: repairRequests.deviceType,
      brand: repairRequests.brand,
      model: repairRequests.model,
      issueDescription: repairRequests.issueDescription,
      serviceAddress: repairRequests.serviceAddress,
      preferredTime: repairRequests.preferredTime,
      status: repairRequests.status,
      serviceFee: repairRequests.serviceFee,
      quoteAmount: repairRequests.quoteAmount,
      paymentStatus: repairRequests.paymentStatus,
      createdAt: repairRequests.createdAt,
      updatedAt: repairRequests.updatedAt,
      completedAt: repairRequests.completedAt,
      customerName: users.fullName,
    })
      .from(repairRequests)
      .leftJoin(users, eq(repairRequests.customerId, users.id))
      .orderBy(desc(repairRequests.createdAt))),
    timedQuery('product_count', () => db.select({ count: count(products.id) }).from(products)),
    timedQuery('payment_total', () => db.select({ total: sql<number>`COALESCE(SUM(${payments.amount}), 0)` }).from(payments)),
    timedQuery('user_role_counts', () => db.select({ role: users.role, count: count(users.id) }).from(users).groupBy(users.role)),
    timedQuery('pending_dispute_count', () => db.select({ count: count(disputes.id) }).from(disputes)),
    timedQuery('technician_list', () => db.select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
    }).from(users).where(eq(users.role, 'technician'))),
  ]);

  const totalRevenue = Number(paymentTotalResult[0]?.total ?? 0);
  const openRequests = repairRows.filter((request) =>
    !['completed', 'closed', 'cancelled', 'rejected'].includes(String(request.status ?? '').toLowerCase()),
  ).length;
  const completedRequests = repairRows.filter((request) =>
    ['completed', 'closed'].includes(String(request.status ?? '').toLowerCase()),
  ).length;
  const technicianCount = roleCountsResult.find((item) => item.role === 'technician')?.count ?? 0;
  const customerCount = roleCountsResult.find((item) => item.role === 'customer')?.count ?? 0;
  const managerCount = roleCountsResult.find((item) => item.role === 'manager')?.count ?? 0;
  const adminCount = roleCountsResult.find((item) => item.role === 'admin')?.count ?? 0;
  const mappedRequests = repairRows.map((request) => ({
    id: request.id,
    customer: request.customerName ?? 'Unknown customer',
    customerPhone: request.customerPhone,
    deviceType: request.deviceType,
    brand: request.brand,
    model: request.model,
    issue: request.issueDescription,
    serviceAddress: request.serviceAddress,
    preferredTime: request.preferredTime,
    status: request.status ?? 'submitted',
    paymentStatus: request.paymentStatus ?? 'pending',
    technicianId: request.technicianId,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    completedAt: request.completedAt,
    amount: Number(request.serviceFee ?? 0),
    quoteAmount: request.quoteAmount === null ? null : Number(request.quoteAmount),
  }));

  return {
    userCount: Number(userCountResult[0]?.count ?? 0),
    customerCount: Number(customerCount),
    technicianCount: Number(technicianCount),
    managerCount: Number(managerCount),
    adminCount: Number(adminCount),
    repairCount: repairRows.length,
    productCount: Number(productCountResult[0]?.count ?? 0),
    openRequests,
    completedRequests,
    totalRevenue,
    pendingDisputes: Number(disputeCountResult[0]?.count ?? 0),
    technicians: technicians.map((tech) => ({ id: tech.id, fullName: tech.fullName, email: tech.email })),
    requests: mappedRequests,
    reviewQueue: mappedRequests.filter((request) =>
      ['submitted', 'under_review', 'schedule_rejected'].includes(request.status.toLowerCase()),
    ),
  };
}

export async function getManagerDashboardSummary() {
  const [requests, technicians, diagnosisUpdates] = await Promise.all([
    db.select({
      id: repairRequests.id,
      customerId: repairRequests.customerId,
      technicianId: repairRequests.technicianId,
      customerName: users.fullName,
      customerPhone: repairRequests.customerPhone,
      deviceType: repairRequests.deviceType,
      brand: repairRequests.brand,
      model: repairRequests.model,
      issueDescription: repairRequests.issueDescription,
      serviceAddress: repairRequests.serviceAddress,
      status: repairRequests.status,
      preferredTime: repairRequests.preferredTime,
      expectedCompletionAt: repairRequests.expectedCompletionAt,
      serviceFee: repairRequests.serviceFee,
      paymentStatus: repairRequests.paymentStatus,
      hasPhoto: sql<boolean>`CASE
        WHEN jsonb_typeof(${repairRequests.images}) = 'array'
        THEN jsonb_array_length(${repairRequests.images}) > 0
        ELSE FALSE
      END`,
      quoteAmount: repairRequests.quoteAmount,
      createdAt: repairRequests.createdAt,
      updatedAt: repairRequests.updatedAt,
      completedAt: repairRequests.completedAt,
    })
      .from(repairRequests)
      .leftJoin(users, eq(repairRequests.customerId, users.id))
      .orderBy(desc(repairRequests.createdAt)),
    db.select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
    })
      .from(users)
      .where(eq(users.role, 'technician')),
    db.selectDistinctOn([repairUpdates.repairRequestId], {
      repairRequestId: repairUpdates.repairRequestId,
      message: repairUpdates.message,
    })
      .from(repairUpdates)
      .where(eq(repairUpdates.status, 'diagnosis_update'))
      .orderBy(repairUpdates.repairRequestId, desc(repairUpdates.createdAt), desc(repairUpdates.id)),
  ]);
  const diagnosisByRequest = new Map<number, string>();
  for (const update of diagnosisUpdates) {
    if (!diagnosisByRequest.has(update.repairRequestId)) {
      diagnosisByRequest.set(update.repairRequestId, update.message);
    }
  }
  const technicianNames = new Map(technicians.map((technician) => [technician.id, technician.fullName]));

  return {
    technicianCount: technicians.length,
    openRequests: requests.filter(
      (request) => !['completed', 'closed', 'cancelled', 'rejected'].includes(String(request.status ?? '').toLowerCase()),
    ).length,
    scheduledRequests: requests.filter((request) => request.status === 'scheduled').length,
    quoteRequests: requests.filter((request) => request.status === 'customer_approval').length,
    technicians,
    requests: requests.map((request) => ({
      id: request.id,
      customer: request.customerName ?? 'Unknown customer',
      customerId: request.customerId,
      customerPhone: request.customerPhone,
      hasPhoto: request.hasPhoto,
      technicianId: request.technicianId,
      technicianName: request.technicianId ? technicianNames.get(request.technicianId) ?? null : null,
      device: request.deviceType,
      brand: request.brand,
      model: request.model,
      issue: request.issueDescription,
      serviceAddress: request.serviceAddress,
      status: request.status ?? 'submitted',
      preferredTime: request.preferredTime,
      expectedCompletionAt: request.expectedCompletionAt,
      paymentStatus: request.paymentStatus ?? 'pending',
      diagnosisNote: diagnosisByRequest.get(request.id) ?? null,
      serviceFee: Number(request.serviceFee ?? 0),
      amount: ['repair_in_progress', 'completed', 'closed'].includes(String(request.status ?? '').toLowerCase())
        ? Number(request.quoteAmount ?? 0)
        : Number(request.serviceFee ?? 0),
      quoteAmount: request.quoteAmount === null ? null : Number(request.quoteAmount),
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      completedAt: request.completedAt,
    })),
  };
}

export type ManagerAnalyticsPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export async function getManagerAnalyticsSummary(period: ManagerAnalyticsPeriod) {
  const [userRows, technicianRows, requestRows, updateRows, ratingRows, paymentRows, expenseRows] = await Promise.all([
    db.select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      status: users.status,
      createdAt: users.createdAt,
    }).from(users).orderBy(desc(users.createdAt)),
    db.select({
      userId: technicianProfiles.userId,
      availabilityStatus: technicianProfiles.availabilityStatus,
    }).from(technicianProfiles),
    db.select({
      id: repairRequests.id,
      technicianId: repairRequests.technicianId,
      status: repairRequests.status,
      preferredTime: repairRequests.preferredTime,
      createdAt: repairRequests.createdAt,
      completedAt: repairRequests.completedAt,
      expectedCompletionAt: repairRequests.expectedCompletionAt,
      paymentStatus: repairRequests.paymentStatus,
      quoteAmount: repairRequests.quoteAmount,
      serviceFee: repairRequests.serviceFee,
    }).from(repairRequests),
    db.select({
      assignedTechnicianId: repairUpdates.assignedTechnicianId,
      status: repairUpdates.status,
      createdAt: repairUpdates.createdAt,
    }).from(repairUpdates).where(sql`${repairUpdates.assignedTechnicianId} IS NOT NULL`),
    db.select({
      technicianId: ratings.technicianId,
      score: ratings.score,
    }).from(ratings),
    db.select({
      id: payments.id,
      repairRequestId: payments.repairRequestId,
      orderId: payments.orderId,
      amount: payments.amount,
      currency: payments.currency,
      method: payments.method,
      status: payments.status,
      paidAt: payments.paidAt,
      createdAt: payments.createdAt,
      payerId: payments.payerId,
    }).from(payments).orderBy(desc(payments.createdAt)),
    db.select({
      id: managerExpenses.id,
      category: managerExpenses.category,
      description: managerExpenses.description,
      amount: managerExpenses.amount,
      currency: managerExpenses.currency,
      occurredAt: managerExpenses.occurredAt,
      createdAt: managerExpenses.createdAt,
    }).from(managerExpenses).orderBy(desc(managerExpenses.occurredAt)),
  ]);

  const rangeStart = new Date();
  rangeStart.setUTCHours(0, 0, 0, 0);
  if (period === 'weekly') {
    rangeStart.setUTCDate(rangeStart.getUTCDate() - ((rangeStart.getUTCDay() + 6) % 7));
  } else if (period === 'monthly') {
    rangeStart.setUTCDate(1);
  } else if (period === 'yearly') {
    rangeStart.setUTCMonth(0, 1);
  }
  const rangeEnd = new Date();
  if (period === 'daily') rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 1);
  else if (period === 'weekly') rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 7);
  else if (period === 'monthly') rangeEnd.setUTCMonth(rangeEnd.getUTCMonth() + 1, 1);
  else rangeEnd.setUTCFullYear(rangeEnd.getUTCFullYear() + 1, 0, 1);

  const isWithinRange = (value: Date | null) =>
    value !== null && value >= rangeStart && value < rangeEnd;
  const isTerminal = (status: string) => ['completed', 'closed', 'cancelled', 'rejected'].includes(status);
  const now = new Date();
  const technicianProfileByUserId = new Map(technicianRows.map((profile) => [profile.userId, profile]));
  const technicians = userRows.filter((person) => person.role === 'technician');
  const customers = userRows.filter((person) => person.role === 'customer');
  const customersAndTechnicians = userRows.filter((person) => ['customer', 'technician'].includes(person.role));
  const requestStatusCounts = new Map<string, number>();
  const totalRequests = requestRows.length;
  let completedRequests = 0;
  let cancelledRequests = 0;
  let inProgressRequests = 0;
  let pendingRequests = 0;

  for (const request of requestRows) {
    const status = String(request.status ?? 'submitted').toLowerCase();
    requestStatusCounts.set(status, (requestStatusCounts.get(status) ?? 0) + 1);
    if (['completed', 'closed'].includes(status)) completedRequests += 1;
    if (['cancelled', 'rejected'].includes(status)) cancelledRequests += 1;
    if (status === 'repair_in_progress') inProgressRequests += 1;
    if (!isTerminal(status) && status !== 'repair_in_progress') pendingRequests += 1;
  }

  const monthlyKeys = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - index), 1));
    return date.toISOString().slice(0, 7);
  });
  const monthlyRequests = monthlyKeys.map((month) => ({
    month,
    received: requestRows.filter((request) => request.createdAt.toISOString().slice(0, 7) === month).length,
    completed: requestRows.filter((request) => request.completedAt?.toISOString().slice(0, 7) === month).length,
  }));
  const weekStartFor = (value: Date) => {
    const start = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return start.toISOString().slice(0, 10);
  };
  const currentWeekStart = new Date(`${weekStartFor(now)}T00:00:00.000Z`);
  const weeklyKeys = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(currentWeekStart);
    date.setUTCDate(date.getUTCDate() - (11 - index) * 7);
    return date.toISOString().slice(0, 10);
  });
  const weeklyRequests = weeklyKeys.map((week) => ({
    week,
    received: requestRows.filter((request) => weekStartFor(request.createdAt) === week).length,
    completed: requestRows.filter((request) => request.completedAt && weekStartFor(request.completedAt) === week).length,
  }));
  const userGrowth = monthlyKeys.map((month) => ({
    month,
    customers: customers.filter((person) => person.createdAt.toISOString().slice(0, 7) === month).length,
    technicians: technicians.filter((person) => person.createdAt.toISOString().slice(0, 7) === month).length,
  }));
  const responseEvents = new Map<number, { assigned: number; responded: number; confirmed: number }>();
  const customerRatings = summarizeTechnicianRatings(ratingRows);
  for (const update of updateRows) {
    const technicianId = update.assignedTechnicianId;
    if (technicianId === null) continue;
    const counts = responseEvents.get(technicianId) ?? { assigned: 0, responded: 0, confirmed: 0 };
    if (update.status === 'technician_assigned') counts.assigned += 1;
    if (update.status === 'technician_confirmed' || update.status === 'technician_declined') counts.responded += 1;
    if (update.status === 'technician_confirmed') counts.confirmed += 1;
    responseEvents.set(technicianId, counts);
  }
  const technicianPerformance = technicians.map((technician) => {
    const assigned = requestRows.filter((request) => request.technicianId === technician.id);
    const completed = assigned.filter((request) => ['completed', 'closed'].includes(String(request.status).toLowerCase()));
    const profile = technicianProfileByUserId.get(technician.id);
    const response = responseEvents.get(technician.id) ?? { assigned: 0, responded: 0, confirmed: 0 };
    const customerRating = customerRatings.get(technician.id);
    const completionDurations = completed.flatMap((request) =>
      request.completedAt
        ? [Math.max(0, request.completedAt.getTime() - request.createdAt.getTime())]
        : [],
    );
    const averageCompletionHours = completionDurations.length
      ? completionDurations.reduce((total, duration) => total + duration, 0) / completionDurations.length / 3_600_000
      : null;

    return {
      id: technician.id,
      fullName: technician.fullName,
      email: technician.email,
      active: technician.status === 'active' && profile?.availabilityStatus === 'available',
      assigned: assigned.length,
      completed: completed.length,
      pending: assigned.filter((request) => !isTerminal(String(request.status).toLowerCase())).length,
      overdue: assigned.filter((request) => {
        const status = String(request.status).toLowerCase();
        const deadlinePassed = request.expectedCompletionAt !== null
          && request.expectedCompletionAt < now
          && !isTerminal(status);
        return deadlinePassed || getMissedScheduledAt(status, request.preferredTime, now) !== null;
      }).length,
      cancelled: assigned.filter((request) => ['cancelled', 'rejected'].includes(String(request.status).toLowerCase())).length,
      averageCompletionHours,
      averageCustomerRating: customerRating?.average ?? null,
      customerRatingCount: customerRating?.count ?? 0,
      responseRate: response.assigned > 0 ? (response.responded / response.assigned) * 100 : null,
      confirmationRate: response.responded > 0 ? (response.confirmed / response.responded) * 100 : null,
      trackedAssignments: response.assigned,
    };
  });

  const paidPayments = paymentRows.filter((payment) => String(payment.status).toLowerCase() === 'paid');
  const periodPayments = paidPayments.filter((payment) => isWithinRange(payment.paidAt ?? payment.createdAt));
  const periodExpenses = expenseRows.filter((expense) => isWithinRange(expense.occurredAt));
  const financialCurrencies = new Set([
    ...paidPayments.map((payment) => payment.currency || 'USD'),
    ...expenseRows.map((expense) => expense.currency || 'RWF'),
    'RWF',
  ]);
  const financesByCurrency = [...financialCurrencies].sort().map((currency) => {
    const received = periodPayments
      .filter((payment) => (payment.currency || 'USD') === currency)
      .reduce((sum, payment) => sum + Number(payment.amount), 0);
    const expenses = periodExpenses.filter((expense) => expense.currency === currency);
    const repairCosts = expenses
      .filter((expense) => expense.category === 'repair_cost')
      .reduce((sum, expense) => sum + Number(expense.amount), 0);
    const operatingExpenses = expenses
      .filter((expense) => expense.category === 'operating_expense')
      .reduce((sum, expense) => sum + Number(expense.amount), 0);
    const hasRecordedCosts = expenses.length > 0;
    return {
      currency,
      received,
      repairCosts,
      operatingExpenses,
      grossProfit: hasRecordedCosts ? received - repairCosts : null,
      netProfit: hasRecordedCosts ? received - repairCosts - operatingExpenses : null,
      hasRecordedCosts,
    };
  });

  const paidByRepair = new Map<number, number>();
  for (const payment of paidPayments) {
    if (payment.repairRequestId === null || (payment.currency || 'USD') !== 'RWF') continue;
    paidByRepair.set(
      payment.repairRequestId,
      (paidByRepair.get(payment.repairRequestId) ?? 0) + Number(payment.amount),
    );
  }
  const outstandingRequests = requestRows
    .filter((request) => String(request.paymentStatus ?? '').toLowerCase() !== 'paid')
    .map((request) => ({
      repairRequestId: request.id,
      amount: Math.max(0, Number(request.quoteAmount ?? request.serviceFee ?? 0) - (paidByRepair.get(request.id) ?? 0)),
      currency: 'RWF',
    }))
    .filter((request) => request.amount > 0);

  const monthlyFinancials = monthlyKeys.map((month) => {
    const currencies = new Set([
      ...paidPayments
        .filter((payment) => (payment.paidAt ?? payment.createdAt).toISOString().slice(0, 7) === month)
        .map((payment) => payment.currency || 'USD'),
      ...expenseRows
        .filter((expense) => expense.occurredAt.toISOString().slice(0, 7) === month)
        .map((expense) => expense.currency),
    ]);
    return {
      month,
      byCurrency: [...currencies].sort().map((currency) => {
        const revenue = paidPayments
          .filter((payment) =>
            (payment.currency || 'USD') === currency
            && (payment.paidAt ?? payment.createdAt).toISOString().slice(0, 7) === month,
          )
          .reduce((sum, payment) => sum + Number(payment.amount), 0);
        const expenses = expenseRows.filter((expense) =>
          expense.currency === currency && expense.occurredAt.toISOString().slice(0, 7) === month,
        );
        const repairCosts = expenses
          .filter((expense) => expense.category === 'repair_cost')
          .reduce((sum, expense) => sum + Number(expense.amount), 0);
        const operatingExpenses = expenses
          .filter((expense) => expense.category === 'operating_expense')
          .reduce((sum, expense) => sum + Number(expense.amount), 0);
        return {
          currency,
          revenue,
          netProfit: expenses.length ? revenue - repairCosts - operatingExpenses : null,
        };
      }),
    };
  });

  return {
    period,
    rangeStart: rangeStart.toISOString(),
    rangeEnd: rangeEnd.toISOString(),
    userStats: {
      customers: customers.length,
      technicians: technicians.length,
      activeTechnicians: technicianPerformance.filter((technician) => technician.active).length,
      inactiveTechnicians: technicianPerformance.filter((technician) => !technician.active).length,
      newUsers: customersAndTechnicians.filter((person) => isWithinRange(person.createdAt)).length,
    },
    recentUsers: customers.slice(0, 20).map(({ id, fullName, email, role, status, createdAt }) => ({
      id,
      fullName,
      email,
      role,
      status,
      createdAt,
    })),
    userGrowth,
    technicianPerformance,
    requestStats: {
      total: totalRequests,
      completed: completedRequests,
      pending: pendingRequests,
      inProgress: inProgressRequests,
      cancelled: cancelledRequests,
      completionRate: totalRequests > 0 ? (completedRequests / totalRequests) * 100 : null,
      byStatus: Object.fromEntries(requestStatusCounts),
    },
    monthlyRequests,
    weeklyRequests,
    monthlyFinancials,
    financesByCurrency,
    outstandingRequests,
    transactions: {
      payments: periodPayments.slice(0, 200).map((payment) => ({
        id: payment.id,
        repairRequestId: payment.repairRequestId,
        orderId: payment.orderId,
        amount: Number(payment.amount),
        currency: payment.currency || 'USD',
        method: payment.method,
        status: payment.status,
        paidAt: payment.paidAt ?? payment.createdAt,
        payerId: payment.payerId,
      })),
      expenses: periodExpenses.slice(0, 200).map((expense) => ({
        id: expense.id,
        category: expense.category,
        description: expense.description,
        amount: Number(expense.amount),
        currency: expense.currency,
        occurredAt: expense.occurredAt,
      })),
    },
  };
}

export async function getTechnicianDashboardSummary(technicianId: number) {
  const requests = await db.select({
    id: repairRequests.id,
    customerId: repairRequests.customerId,
    customerName: users.fullName,
    deviceType: repairRequests.deviceType,
    issueDescription: repairRequests.issueDescription,
    status: repairRequests.status,
    preferredTime: repairRequests.preferredTime,
    hasPhoto: sql<boolean>`CASE
      WHEN jsonb_typeof(${repairRequests.images}) = 'array'
      THEN jsonb_array_length(${repairRequests.images}) > 0
      ELSE FALSE
    END`,
    serviceFee: repairRequests.serviceFee,
    quoteAmount: repairRequests.quoteAmount,
    createdAt: repairRequests.createdAt,
    completedAt: repairRequests.completedAt,
  })
    .from(repairRequests)
    .leftJoin(users, eq(repairRequests.customerId, users.id))
    .where(eq(repairRequests.technicianId, technicianId))
    .orderBy(desc(repairRequests.createdAt));

  return {
    assignedCount: requests.length,
    activeJobs: requests.filter((request) => isActiveTechnicianJob(request.status)).length,
    quotePending: requests.filter((request) => request.status === 'customer_approval').length,
    requests: requests.map((request) => ({
      id: request.id,
      customer: request.customerName ?? 'Unknown customer',
      device: request.deviceType,
      issue: request.issueDescription,
      status: request.status ?? 'submitted',
      preferredTime: request.preferredTime,
      hasPhoto: request.hasPhoto,
      amount: Number(request.quoteAmount ?? request.serviceFee ?? 0),
      createdAt: request.createdAt,
      completedAt: request.completedAt,
    })),
  };
}
