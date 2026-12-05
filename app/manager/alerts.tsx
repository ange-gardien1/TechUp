import { Redirect, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from '../../src/components/ThemedNative';
import { useAuth } from '../../src/providers/AuthProvider';
import { apiRequest } from '../../src/lib/api';
import { useLiveRefresh } from '../../src/lib/useLiveRefresh';

type ManagerAlertRequest = {
  id: number;
  customerName: string | null;
  deviceType: string;
  technicianName: string | null;
  expectedCompletionAt: string | null;
  preferredTime: string | null;
  scheduledAt?: string;
  overdueMilliseconds?: number;
  elapsedMilliseconds?: number;
  priority: 'critical' | 'high' | 'normal';
};
type ManagerAlerts = {
  overdue: ManagerAlertRequest[];
  missedSchedules: ManagerAlertRequest[];
  confirmations: ManagerAlertRequest[];
  unpaid: Array<{ id: number; customerName: string; amountDue: number; currency: string; paymentStatus: string; dueAt: string | null }>;
  notifications: Array<{ id: number; title: string; body: string; type: string; referenceId: number | null; isRead: boolean; createdAt: string }>;
  unresolvedCount: number;
};
type Category = 'all' | 'overdue' | 'missedSchedules' | 'confirmations' | 'unpaid' | 'notifications';
type Priority = 'all' | 'critical' | 'high' | 'normal';

const categories: Array<{ value: Category; label: string }> = [
  { value: 'all', label: 'All alerts' },
  { value: 'overdue', label: 'Overdue requests' },
  { value: 'missedSchedules', label: 'Missed appointments' },
  { value: 'confirmations', label: 'Technician confirmation' },
  { value: 'unpaid', label: 'Unpaid payments' },
  { value: 'notifications', label: 'Notifications' },
];

export default function ManagerAlertsScreen() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const managerId = user?.role === 'manager' ? user.id : null;
  const [alerts, setAlerts] = useState<ManagerAlerts | null>(null);
  const [category, setCategory] = useState<Category>('all');
  const [priority, setPriority] = useState<Priority>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAlerts() {
    try {
      const data = await apiRequest<ManagerAlerts>('/manager/alerts');
      setAlerts(data);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load operational alerts.');
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(loadAlerts, user?.role === 'manager');

  const operationalAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      category: Exclude<Category, 'all' | 'notifications'>;
      title: string;
      detail: string;
      priority: Priority;
      requestId: number;
    }> = [];
    for (const request of alerts?.overdue ?? []) {
      items.push({
        id: `overdue-${request.id}`,
        category: 'overdue',
        title: `Request #${request.id} is overdue`,
        detail: `${request.customerName ?? 'Unknown customer'} · ${request.deviceType} · ${request.technicianName ?? 'No technician'} · due ${request.expectedCompletionAt ? new Date(request.expectedCompletionAt).toLocaleString() : 'date unavailable'} · ${elapsed(request.overdueMilliseconds ?? 0)} overdue`,
        priority: request.priority,
        requestId: request.id,
      });
    }
    for (const request of alerts?.missedSchedules ?? []) {
      items.push({
        id: `missed-schedule-${request.id}`,
        category: 'missedSchedules',
        title: `Scheduled time passed · #${request.id}`,
        detail: `${request.customerName ?? 'Unknown customer'} · ${request.deviceType} · ${request.technicianName ?? 'No technician'} · scheduled ${request.scheduledAt ? new Date(request.scheduledAt).toLocaleString() : request.preferredTime ?? 'time unavailable'} · ${elapsed(request.overdueMilliseconds ?? 0)} overdue with no progress update`,
        priority: request.priority,
        requestId: request.id,
      });
    }
    for (const request of alerts?.confirmations ?? []) {
      items.push({
        id: `confirmation-${request.id}`,
        category: 'confirmations',
        title: `Technician confirmation needed · #${request.id}`,
        detail: `${request.customerName ?? 'Unknown customer'} · ${request.technicianName ?? 'Technician unavailable'} · proposed ${request.preferredTime ?? 'time unavailable'} · waiting ${elapsed(request.elapsedMilliseconds ?? 0)}`,
        priority: request.priority,
        requestId: request.id,
      });
    }
    for (const request of alerts?.unpaid ?? []) {
      items.push({
        id: `unpaid-${request.id}`,
        category: 'unpaid',
        title: `Payment outstanding · #${request.id}`,
        detail: `${request.customerName} · ${request.paymentStatus} · ${request.dueAt ? `due ${new Date(request.dueAt).toLocaleDateString()}` : 'payment due date not recorded'} · ${request.currency} ${request.amountDue.toLocaleString()}`,
        priority: 'normal',
        requestId: request.id,
      });
    }
    return items.filter((item) =>
      (category === 'all' || category === 'notifications' || category === item.category)
      && (priority === 'all' || priority === item.priority),
    );
  }, [alerts, category, priority]);

  if (authLoading) return <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>;
  if (user?.role !== 'manager') return <Redirect href="/" />;

  async function markNotificationRead(notificationId: number) {
    if (managerId === null) return;
    try {
      await apiRequest(`/notifications/${managerId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: [notificationId] }),
      });
      await loadAlerts();
      setNotice('Notification marked as read.');
    } catch (actionError) {
      setNotice(actionError instanceof Error ? actionError.message : 'Unable to update notification.');
    }
  }

  async function markAllNotificationsRead() {
    if (managerId === null) return;
    const unreadIds = (alerts?.notifications ?? []).filter((item) => !item.isRead).map((item) => item.id);
    if (!unreadIds.length) return;
    try {
      await apiRequest(`/notifications/${managerId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationIds: unreadIds }),
      });
      await loadAlerts();
      setNotice('Notifications marked as read.');
    } catch (actionError) {
      setNotice(actionError instanceof Error ? actionError.message : 'Unable to update notifications.');
    }
  }

  const visibleNotifications = category === 'all' || category === 'notifications' ? alerts?.notifications ?? [] : [];
  const unreadCount = (alerts?.notifications ?? []).filter((item) => !item.isRead).length;

  return (
    <ScrollView className="flex-1 bg-slate-950" contentContainerStyle={{ padding: 20, paddingBottom: 112 }}>
      <View className="mx-auto w-full max-w-5xl">
        <Text className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Manager · Operational alerts</Text>
        <View className="mt-2 flex-row flex-wrap items-end justify-between gap-3">
          <View>
            <Text className="text-3xl font-black text-white">Alerts</Text>
            <Text className="mt-2 text-sm text-slate-400">Requests needing attention and manager notifications.</Text>
          </View>
          <View className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3">
            <Text className="text-[10px] font-bold uppercase tracking-wider text-red-200">Unresolved</Text>
            <Text className="mt-1 text-2xl font-black text-white">{alerts?.unresolvedCount ?? 0}</Text>
          </View>
        </View>
        {notice ? <Pressable onPress={() => setNotice(null)} className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3"><Text className="text-sm text-cyan-100">{notice} · dismiss</Text></Pressable> : null}
        {error ? <Text accessibilityRole="alert" className="mt-4 text-sm text-rose-300">{error}</Text> : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-5">
          <View className="flex-row gap-2">
            {categories.map((item) => (
              <FilterChip key={item.value} label={item.label} selected={category === item.value} onPress={() => setCategory(item.value)} />
            ))}
          </View>
        </ScrollView>
        <View className="mt-3 flex-row flex-wrap gap-2">
          {(['all', 'critical', 'high', 'normal'] as Priority[]).map((value) => (
            <FilterChip key={value} label={value === 'all' ? 'Any priority' : value} selected={priority === value} onPress={() => setPriority(value)} />
          ))}
          {unreadCount > 0 ? (
            <Pressable onPress={() => void markAllNotificationsRead()} className="rounded-full bg-blue-600 px-4 py-2.5">
              <Text className="text-xs font-bold text-white">Mark notifications read ({unreadCount})</Text>
            </Pressable>
          ) : null}
        </View>

        {loading ? <View className="mt-6 items-center"><ActivityIndicator /></View> : null}
        {category !== 'notifications' ? (
          <View className="mt-5 gap-3">
            {operationalAlerts.map((item) => (
              <View key={item.id} className={`rounded-2xl border p-4 ${item.priority === 'critical' ? 'border-red-500/40 bg-red-950/30' : 'border-slate-800 bg-slate-900'}`}>
                <View className="flex-row flex-wrap items-start justify-between gap-2">
                  <View className="min-w-0 flex-1">
                    <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{item.category.replace('_', ' ')}</Text>
                    <Text className="mt-1 text-base font-bold text-white">{item.title}</Text>
                    <Text className="mt-2 text-sm leading-5 text-slate-300">{item.detail}</Text>
                  </View>
                  <PriorityBadge value={item.priority} />
                </View>
                <Pressable onPress={() => router.push({ pathname: '/manager/requests', params: { requestId: String(item.requestId) } })}
                  className="mt-4 self-start rounded-xl bg-blue-600 px-4 py-2.5">
                  <Text className="text-xs font-bold text-white">Open request</Text>
                </Pressable>
              </View>
            ))}
            {!loading && operationalAlerts.length === 0 ? <EmptyState>There are no operational alerts in this category.</EmptyState> : null}
          </View>
        ) : null}

        {visibleNotifications.length ? (
          <View className="mt-5 gap-3">
            {visibleNotifications.map((item) => (
              <View key={item.id} className={`rounded-2xl border p-4 ${item.isRead ? 'border-slate-800 bg-slate-900' : 'border-blue-500/30 bg-blue-950/30'}`}>
                <View className="flex-row items-start justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="text-[10px] font-bold uppercase tracking-wider text-blue-300">{item.type} {item.isRead ? '· Read' : '· Unread'}</Text>
                    <Text className="mt-1 text-base font-bold text-white">{item.title}</Text>
                    <Text className="mt-2 text-sm leading-5 text-slate-300">{item.body}</Text>
                    <Text className="mt-2 text-[10px] text-slate-500">{new Date(item.createdAt).toLocaleString()}</Text>
                  </View>
                </View>
                <View className="mt-3 flex-row flex-wrap gap-2">
                  {item.referenceId ? (
                    <Pressable onPress={() => router.push({ pathname: '/manager/requests', params: { requestId: String(item.referenceId) } })} className="rounded-xl bg-blue-600 px-4 py-2.5">
                      <Text className="text-xs font-bold text-white">Open request #{item.referenceId}</Text>
                    </Pressable>
                  ) : null}
                  {!item.isRead ? (
                    <Pressable onPress={() => void markNotificationRead(item.id)} className="rounded-xl border border-slate-700 px-4 py-2.5">
                      <Text className="text-xs font-semibold text-slate-200">Mark read</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {!loading && category === 'notifications' && visibleNotifications.length === 0 ? <EmptyState className="mt-5">No manager notifications.</EmptyState> : null}
        {category === 'all' ? (
          <Text className="mt-4 text-xs leading-5 text-slate-500">
            Operational alerts remain open while the request needs attention. Marking a notification read does not resolve an overdue request, confirmation, or unpaid balance.
          </Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      className={`rounded-full border px-3 py-2.5 ${selected ? 'border-blue-500 bg-blue-500/20' : 'border-slate-700 bg-slate-900'}`}>
      <Text className={`text-xs font-semibold capitalize ${selected ? 'text-blue-200' : 'text-slate-300'}`}>{label}</Text>
    </Pressable>
  );
}

function PriorityBadge({ value }: { value: Priority }) {
  const color = value === 'critical' ? 'text-red-200 bg-red-500/20' : value === 'high' ? 'text-amber-200 bg-amber-500/20' : 'text-slate-200 bg-slate-700';
  return <View className={`rounded-full px-3 py-1.5 ${color}`}><Text className="text-[10px] font-bold capitalize">{value} priority</Text></View>;
}

function EmptyState({ children, className = '' }: { children: string; className?: string }) {
  return <View className={`rounded-2xl border border-slate-800 bg-slate-900 p-5 ${className}`}><Text className="text-sm text-slate-400">{children}</Text></View>;
}

function elapsed(milliseconds: number) {
  const hours = Math.floor(milliseconds / 3_600_000);
  const days = Math.floor(hours / 24);
  if (days) return `${days}d ${hours % 24}h`;
  if (hours) return `${hours}h`;
  return `${Math.max(1, Math.floor(milliseconds / 60_000))}m`;
}
