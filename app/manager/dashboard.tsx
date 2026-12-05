import { Redirect } from 'expo-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from '../../src/components/ThemedNative';
import { useAuth } from '../../src/providers/AuthProvider';
import { apiRequest } from '../../src/lib/api';
import { useLiveRefresh } from '../../src/lib/useLiveRefresh';

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';
type CurrencySummary = {
  currency: string;
  received: number;
  repairCosts: number;
  operatingExpenses: number;
  grossProfit: number | null;
  netProfit: number | null;
  hasRecordedCosts: boolean;
};
type Analytics = {
  period: Period;
  userStats: {
    customers: number;
    technicians: number;
    activeTechnicians: number;
    inactiveTechnicians: number;
    newUsers: number;
  };
  recentUsers: Array<{ id: number; fullName: string; email: string; role: string; status: string; createdAt: string }>;
  userGrowth: Array<{ month: string; customers: number; technicians: number }>;
  technicianPerformance: Array<{
    id: number;
    fullName: string;
    email: string;
    active: boolean;
    assigned: number;
    completed: number;
    pending: number;
    overdue: number;
    cancelled: number;
    averageCompletionHours: number | null;
    averageCustomerRating: number | null;
    customerRatingCount: number;
    responseRate: number | null;
    confirmationRate: number | null;
    trackedAssignments: number;
  }>;
  requestStats: {
    total: number;
    completed: number;
    pending: number;
    inProgress: number;
    cancelled: number;
    completionRate: number | null;
  };
  monthlyRequests: Array<{ month: string; received: number; completed: number }>;
  weeklyRequests: Array<{ week: string; received: number; completed: number }>;
  monthlyFinancials: Array<{ month: string; byCurrency: Array<{ currency: string; revenue: number; netProfit: number | null }> }>;
  financesByCurrency: CurrencySummary[];
  outstandingRequests: Array<{ repairRequestId: number; amount: number; currency: string }>;
  transactions: {
    payments: Array<{ id: number; repairRequestId: number | null; orderId: number | null; amount: number; currency: string; method: string | null; status: string; paidAt: string; payerId: number }>;
    expenses: Array<{ id: number; category: string; description: string; amount: number; currency: string; occurredAt: string }>;
  };
};

const periods: Period[] = ['daily', 'weekly', 'monthly', 'yearly'];

export default function ManagerDashboardScreen() {
  const { user, isLoading: authLoading } = useAuth();
  const [period, setPeriod] = useState<Period>('monthly');
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ category: 'operating_expense', description: '', amount: '', currency: 'RWF', occurredAt: '' });
  const [savingExpense, setSavingExpense] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAnalytics() {
    try {
      const data = await apiRequest<Analytics>(`/manager/analytics?period=${period}`);
      setAnalytics(data);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load business analytics.');
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(loadAnalytics, user?.role === 'manager');

  if (authLoading) return <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>;
  if (user?.role !== 'manager') return <Redirect href="/" />;

  async function recordExpense() {
    const amount = Number(form.amount);
    if (!form.description.trim() || !Number.isFinite(amount) || amount <= 0) {
      setNotice('Enter a description and a valid positive amount.');
      return;
    }
    setSavingExpense(true);
    try {
      await apiRequest('/manager/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          amount,
          occurredAt: form.occurredAt ? new Date(form.occurredAt).toISOString() : undefined,
        }),
      });
      setForm((previous) => ({ ...previous, description: '', amount: '', occurredAt: '' }));
      setNotice('Expense recorded.');
      await loadAnalytics();
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : 'Unable to record the expense.');
    } finally {
      setSavingExpense(false);
    }
  }

  const stats = analytics?.requestStats;
  const maxMonthlyRequests = Math.max(1, ...(analytics?.monthlyRequests.map((item) => item.received) ?? []));
  const maxWeeklyRequests = Math.max(1, ...(analytics?.weeklyRequests.map((item) => item.received) ?? []));
  const maxUserGrowth = Math.max(1, ...(analytics?.userGrowth.map((item) => item.customers + item.technicians) ?? []));

  return (
    <ScrollView className="flex-1 bg-slate-950" contentContainerStyle={{ padding: 20, paddingBottom: 112 }}>
      <View className="mx-auto w-full max-w-6xl">
        <Text className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Manager · Performance and finance</Text>
        <Text className="mt-2 text-3xl font-black text-white">Business dashboard</Text>
        <Text className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Business metrics are calculated from registered users, repair requests, recorded payments, and manager-entered expenses.
        </Text>

        <View className="mt-5 flex-row flex-wrap gap-2">
          {periods.map((value) => (
            <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: period === value }} onPress={() => setPeriod(value)}
              className={`rounded-xl border px-4 py-2.5 ${period === value ? 'border-blue-500 bg-blue-500/20' : 'border-slate-700 bg-slate-900'}`}>
              <Text className={`text-xs font-bold capitalize ${period === value ? 'text-blue-200' : 'text-slate-300'}`}>{value}</Text>
            </Pressable>
          ))}
        </View>
        {notice ? <Pressable onPress={() => setNotice(null)} className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3"><Text className="text-sm text-cyan-100">{notice} · dismiss</Text></Pressable> : null}
        {error ? <Text accessibilityRole="alert" className="mt-4 text-sm text-rose-300">{error}</Text> : null}
        {loading && !analytics ? <View className="mt-6 items-center"><ActivityIndicator /></View> : null}

        <Section title="Users and growth">
          <View className="flex-row flex-wrap gap-3">
            <MetricCard label="Registered customers" value={analytics?.userStats.customers} />
            <MetricCard label="Technicians" value={analytics?.userStats.technicians} />
            <MetricCard label="Active technicians" value={analytics?.userStats.activeTechnicians} />
            <MetricCard label="Inactive technicians" value={analytics?.userStats.inactiveTechnicians} />
            <MetricCard label="New users this period" value={analytics?.userStats.newUsers} />
          </View>
          <Text className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">New registrations · 12 months</Text>
          <View className="gap-2">
            {(analytics?.userGrowth ?? []).map((item) => (
              <View key={item.month} className="flex-row items-center gap-3">
                <Text className="w-16 text-[10px] text-slate-400">{monthLabel(item.month)}</Text>
                <View className="h-3 flex-1 overflow-hidden rounded-full bg-slate-800">
                  <View className="h-3 rounded-full bg-blue-500" style={{ width: `${((item.customers + item.technicians) / maxUserGrowth) * 100}%` }} />
                </View>
                <Text className="w-14 text-right text-[10px] text-slate-300">{item.customers} C · {item.technicians} T</Text>
              </View>
            ))}
          </View>
          <Text className="mt-4 text-xs text-slate-500">Account administration is restricted to administrators; managers can view user records below.</Text>
          <View className="mt-3 gap-2">
            {(analytics?.recentUsers ?? []).map((person) => (
              <View key={person.id} className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-3">
                <View>
                  <Text className="text-sm font-semibold text-white">{person.fullName}</Text>
                  <Text className="mt-1 text-xs text-slate-400">{person.email}</Text>
                </View>
                <Text className="text-xs capitalize text-slate-300">{person.role} · {person.status}</Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Request performance">
          <View className="flex-row flex-wrap gap-3">
            <MetricCard label="Requests received" value={stats?.total} />
            <MetricCard label="Completed" value={stats?.completed} />
            <MetricCard label="Pending" value={stats?.pending} />
            <MetricCard label="In progress" value={stats?.inProgress} />
            <MetricCard label="Cancelled" value={stats?.cancelled} />
            <MetricCard label="Completion rate" value={stats?.completionRate === null || stats?.completionRate === undefined ? '—' : `${stats.completionRate.toFixed(1)}%`} />
          </View>
          <Text className="mb-3 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Received and completed · 12 months</Text>
          <View className="gap-3">
            {(analytics?.monthlyRequests ?? []).map((item) => (
              <View key={item.month}>
                <View className="mb-1 flex-row justify-between">
                  <Text className="text-[10px] text-slate-400">{monthLabel(item.month)}</Text>
                  <Text className="text-[10px] text-slate-300">{item.received} received · {item.completed} completed</Text>
                </View>
                <View className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <View className="h-2 rounded-full bg-cyan-500" style={{ width: `${(item.received / maxMonthlyRequests) * 100}%` }} />
                </View>
              </View>
            ))}
          </View>
          <Text className="mb-3 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Weekly requests · 12 weeks</Text>
          <View className="gap-3">
            {(analytics?.weeklyRequests ?? []).map((item) => (
              <View key={item.week}>
                <View className="mb-1 flex-row justify-between">
                  <Text className="text-[10px] text-slate-400">Week of {item.week}</Text>
                  <Text className="text-[10px] text-slate-300">{item.received} received · {item.completed} completed</Text>
                </View>
                <View className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <View className="h-2 rounded-full bg-blue-500" style={{ width: `${(item.received / maxWeeklyRequests) * 100}%` }} />
                </View>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Technician performance">
          <Text className="mb-3 text-xs leading-5 text-slate-400">Customer scores are averages of ratings submitted for completed repair requests.</Text>
          <View className="gap-3">
            {(analytics?.technicianPerformance ?? []).map((technician) => (
              <View key={technician.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View>
                    <Text className="text-sm font-bold text-white">{technician.fullName}</Text>
                    <Text className="mt-1 text-xs text-slate-400">{technician.email}</Text>
                  </View>
                  <Text className={`text-xs font-semibold ${technician.active ? 'text-emerald-300' : 'text-amber-300'}`}>{technician.active ? 'Active' : 'Inactive'}</Text>
                </View>
                <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-2">
                  <TinyStat label="Assigned" value={technician.assigned} />
                  <TinyStat label="Completed" value={technician.completed} />
                  <TinyStat label="Pending" value={technician.pending} />
                  <TinyStat label="Overdue" value={technician.overdue} />
                  <TinyStat label="Cancelled" value={technician.cancelled} />
                  <TinyStat label="Avg completion" value={technician.averageCompletionHours === null ? '—' : `${technician.averageCompletionHours.toFixed(1)}h`} />
                  <TinyStat label="Customer score" value={technician.averageCustomerRating === null ? 'Not rated' : `${technician.averageCustomerRating.toFixed(1)} / 5 · ${technician.customerRatingCount} ${technician.customerRatingCount === 1 ? 'rating' : 'ratings'}`} />
                  <TinyStat label="Response" value={technician.responseRate === null ? 'Not tracked' : `${technician.responseRate.toFixed(0)}%`} />
                  <TinyStat label="Confirmation" value={technician.confirmationRate === null ? 'Not tracked' : `${technician.confirmationRate.toFixed(0)}%`} />
                </View>
                {technician.trackedAssignments === 0 ? <Text className="mt-2 text-[10px] text-slate-500">Confirmation metrics are unavailable until assignment events are tracked.</Text> : null}
              </View>
            ))}
            {analytics?.technicianPerformance.length === 0 ? <Text className="text-sm text-slate-400">No technicians are registered.</Text> : null}
          </View>
        </Section>

        <Section title={`${capitalize(period)} financial overview`}>
          <Text className="mb-4 text-xs leading-5 text-slate-400">
            Revenue includes only payments recorded as paid. Currency totals are separate. Profit stays unavailable until costs are entered; calculations only reflect expenses recorded for the selected period.
          </Text>
          <View className="gap-3">
            {(analytics?.financesByCurrency ?? []).map((finance) => {
              const outstanding = analytics?.outstandingRequests
                .filter((request) => request.currency === finance.currency)
                .reduce((sum, request) => sum + request.amount, 0) ?? 0;
              return (
                <View key={finance.currency} className="rounded-xl border border-slate-800 bg-slate-950 p-4">
                  <Text className="text-sm font-bold text-cyan-200">{finance.currency} · {capitalize(period)}</Text>
                  <View className="mt-3 flex-row flex-wrap gap-x-6 gap-y-3">
                    <TinyStat label="Income received" value={money(finance.received, finance.currency)} />
                    <TinyStat label="Outstanding" value={money(outstanding, finance.currency)} />
                    <TinyStat label="Repair costs recorded" value={money(finance.repairCosts, finance.currency)} />
                    <TinyStat label="Operating expenses recorded" value={money(finance.operatingExpenses, finance.currency)} />
                    <TinyStat label="Gross profit" value={finance.grossProfit === null ? 'Unavailable' : money(finance.grossProfit, finance.currency)} />
                    <TinyStat label="Net profit" value={finance.netProfit === null ? 'Unavailable' : money(finance.netProfit, finance.currency)} />
                    <TinyStat label="Financial losses" value={finance.netProfit === null ? 'Unavailable' : money(Math.max(0, -finance.netProfit), finance.currency)} />
                  </View>
                </View>
              );
            })}
          </View>
          <Text className="mb-3 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Revenue and recorded net profit · 12 months</Text>
          <View className="gap-2">
            {(analytics?.monthlyFinancials ?? []).map((month) => (
              <View key={month.month} className="flex-row flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950 px-3 py-2">
                <Text className="text-xs text-slate-300">{monthLabel(month.month)}</Text>
                <Text className="text-xs text-slate-400">{month.byCurrency.map((entry) => `${entry.currency} revenue ${entry.revenue.toLocaleString()} · net ${entry.netProfit === null ? 'unavailable' : entry.netProfit.toLocaleString()}`).join(' · ') || 'No recorded transactions or costs'}</Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Record an expense">
          <Text className="mb-3 text-xs leading-5 text-slate-400">Enter actual business expenses or repair costs before reviewing profit. Amounts are not converted between currencies.</Text>
          <View className="gap-3">
            <View className="flex-row gap-2">
              {[
                { value: 'operating_expense', label: 'Operating expense' },
                { value: 'repair_cost', label: 'Repair cost' },
              ].map((item) => (
                <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: form.category === item.value }}
                  onPress={() => setForm((previous) => ({ ...previous, category: item.value }))}
                  className={`flex-1 rounded-xl border px-3 py-3 ${form.category === item.value ? 'border-blue-500 bg-blue-500/20' : 'border-slate-700 bg-slate-950'}`}>
                  <Text className="text-center text-xs font-semibold text-white">{item.label}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput value={form.description} onChangeText={(description) => setForm((previous) => ({ ...previous, description }))}
              placeholder="Description of actual expense" placeholderTextColor="#94a3b8" className="min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" />
            <View className="flex-row gap-2">
              <TextInput value={form.amount} onChangeText={(amount) => setForm((previous) => ({ ...previous, amount }))}
                keyboardType="decimal-pad" placeholder="Amount" placeholderTextColor="#94a3b8" className="min-h-11 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" />
              <TextInput value={form.currency} onChangeText={(currency) => setForm((previous) => ({ ...previous, currency: currency.toUpperCase() }))}
                maxLength={3} placeholder="RWF" placeholderTextColor="#94a3b8" className="min-h-11 w-24 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" />
            </View>
            <TextInput value={form.occurredAt} onChangeText={(occurredAt) => setForm((previous) => ({ ...previous, occurredAt }))}
              placeholder="Expense date/time (optional)" placeholderTextColor="#94a3b8" className="min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white" />
            <Pressable disabled={savingExpense} onPress={() => void recordExpense()} className="rounded-xl bg-blue-600 px-4 py-3" style={{ opacity: savingExpense ? 0.6 : 1 }}>
              <Text className="text-center text-sm font-bold text-white">{savingExpense ? 'Saving…' : 'Record expense'}</Text>
            </Pressable>
          </View>
        </Section>

        <Section title="Recorded transactions">
          <Text className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Paid income</Text>
          {(analytics?.transactions.payments ?? []).map((payment) => (
            <View key={`payment-${payment.id}`} className="mb-2 flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-3">
              <View><Text className="text-sm font-semibold text-white">Payment #{payment.id} · {payment.repairRequestId ? `Request #${payment.repairRequestId}` : `Order #${payment.orderId ?? '—'}`}</Text><Text className="mt-1 text-xs text-slate-400">{payment.method ?? 'Method unavailable'} · {new Date(payment.paidAt).toLocaleDateString()}</Text></View>
              <Text className="text-sm font-bold text-emerald-300">{money(payment.amount, payment.currency)}</Text>
            </View>
          ))}
          {(analytics?.transactions.payments.length ?? 0) === 0 ? <Text className="text-sm text-slate-400">No paid transactions in this period.</Text> : null}
          <Text className="mb-3 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Recorded expenses</Text>
          {(analytics?.transactions.expenses ?? []).map((expense) => (
            <View key={`expense-${expense.id}`} className="mb-2 flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-3">
              <View><Text className="text-sm font-semibold text-white">{expense.description}</Text><Text className="mt-1 text-xs capitalize text-slate-400">{expense.category.replace('_', ' ')} · {new Date(expense.occurredAt).toLocaleDateString()}</Text></View>
              <Text className="text-sm font-bold text-amber-300">{money(expense.amount, expense.currency)}</Text>
            </View>
          ))}
          {(analytics?.transactions.expenses.length ?? 0) === 0 ? <Text className="text-sm text-slate-400">No expenses recorded in this period.</Text> : null}
        </Section>
      </View>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <Text className="mb-4 text-lg font-bold text-white">{title}</Text>
      {children}
    </View>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number | undefined }) {
  return (
    <View className="min-w-[135px] flex-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-3">
      <Text className="text-[10px] leading-4 text-slate-400">{label}</Text>
      <Text className="mt-1 text-xl font-black text-white">{value ?? '—'}</Text>
    </View>
  );
}

function TinyStat({ label, value }: { label: string; value: string | number }) {
  return <View><Text className="text-[10px] text-slate-500">{label}</Text><Text className="mt-1 text-xs font-semibold text-slate-200">{value}</Text></View>;
}

function monthLabel(value: string) {
  const date = new Date(`${value}-01T00:00:00Z`);
  return date.toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

function money(amount: number, currency: string) {
  return `${currency} ${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
