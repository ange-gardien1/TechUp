import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from '../../src/components/ThemedNative';
import { ChevronDown, Search, Trash2 } from 'lucide-react-native';
import { QuoteComposerModal, type QuoteForm } from '../../src/components/QuoteComposerModal';
import { useAuth } from '../../src/providers/AuthProvider';
import { apiRequest } from '../../src/lib/api';
import { formatRepairStatus } from '../../src/lib/repairWorkflow';
import { useLiveRefresh } from '../../src/lib/useLiveRefresh';

type ManagerRequest = {
  id: number;
  customer: string;
  customerId: number | null;
  customerPhone: string | null;
  technicianId: number | null;
  technicianName: string | null;
  device: string;
  brand: string | null;
  model: string | null;
  issue: string;
  serviceAddress: string | null;
  status: string;
  preferredTime: string | null;
  expectedCompletionAt: string | null;
  paymentStatus: string;
  serviceFee: number;
  amount: number;
  quoteAmount: number | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type Technician = { id: number; fullName: string; email: string };
type RequestDashboard = { technicians: Technician[]; requests: ManagerRequest[] };
type HistoryItem = {
  id: number;
  userName: string | null;
  assignedTechnicianName: string | null;
  message: string;
  status: string | null;
  createdAt: string;
};
type Quote = { amount: number; diagnosis: string | null; status: string } | null;
type RequestDetail = { images?: unknown; latitude: number | null; longitude: number | null };

const filters = [
  { label: 'All requests', value: 'all' },
  { label: 'New / submitted', value: 'submitted' },
  { label: 'Pending assignment', value: 'under_review' },
  { label: 'Assigned', value: 'technician_assigned' },
  { label: 'Awaiting confirmation', value: 'awaiting_confirmation' },
  { label: 'Scheduled', value: 'scheduled' },
  { label: 'In progress', value: 'repair_in_progress' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
];
const dateOptions = [
  { label: 'Any date', value: 'all' },
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  { label: 'Last 90 days', value: '90d' },
];

const activeStatus = (status: string) => !['completed', 'closed', 'cancelled', 'rejected'].includes(status.toLowerCase());

export default function ManagerRequestsScreen() {
  const { user, isLoading: authLoading } = useAuth();
  const searchParams = useLocalSearchParams<{ requestId?: string }>();
  const managerId = user?.role === 'manager' ? user.id : null;
  const [dashboard, setDashboard] = useState<RequestDashboard | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<ManagerRequest | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [quote, setQuote] = useState<Quote>(null);
  const [requestDetail, setRequestDetail] = useState<RequestDetail | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [technicianFilter, setTechnicianFilter] = useState('all');
  const [assignedTechnicianId, setAssignedTechnicianId] = useState<number | null>(null);
  const [deadlineInput, setDeadlineInput] = useState('');
  const [quoteRequestId, setQuoteRequestId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [requestToDelete, setRequestToDelete] = useState<ManagerRequest | null>(null);
  const [deleting, setDeleting] = useState(false);
  const openedRequestId = useRef<number | null>(null);

  async function loadRequests() {
    try {
      const data = await apiRequest<RequestDashboard>(`/manager/dashboard?userId=${user?.id}`);
      setDashboard(data);
      setSelectedRequest((current) =>
        current ? data.requests.find((request) => request.id === current.id) ?? current : null,
      );
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load requests.');
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(loadRequests, user?.role === 'manager');

  useEffect(() => {
    const requestId = Number(searchParams.requestId);
    const request = dashboard?.requests.find((item) => item.id === requestId);
    if (request && openedRequestId.current !== request.id) {
      openedRequestId.current = request.id;
      setSelectedRequest(request);
    }
  }, [dashboard?.requests, searchParams.requestId]);

  useEffect(() => {
    if (!selectedRequest || !user?.id) return;
    setAssignedTechnicianId(selectedRequest.technicianId);
    setDeadlineInput(selectedRequest.expectedCompletionAt ? new Date(selectedRequest.expectedCompletionAt).toISOString().slice(0, 16) : '');
    setHistory([]);
    setQuote(null);
    void Promise.all([
      apiRequest<HistoryItem[]>(`/repair-requests/${selectedRequest.id}/updates?userId=${user.id}`),
      apiRequest<{ quote: Quote }>(`/repair-requests/${selectedRequest.id}/quotes?userId=${user.id}`),
      apiRequest<RequestDetail>(`/repair-requests/${selectedRequest.id}?userId=${user.id}`),
    ]).then(([rows, quoteData, detail]) => {
      setHistory(rows);
      setQuote(quoteData.quote);
      setRequestDetail(detail);
    }).catch((loadError: unknown) => {
      setMessage(loadError instanceof Error ? loadError.message : 'Unable to load request history.');
    });
  }, [selectedRequest?.id, user?.id]);

  const requests = useMemo(() => {
    const now = Date.now();
    return (dashboard?.requests ?? []).filter((request) => {
      const status = String(request.status).toLowerCase();
      const includesSearch = `${request.id} ${request.customer} ${request.customerPhone ?? ''} ${request.device} ${request.brand ?? ''} ${request.model ?? ''}`
        .toLowerCase().includes(search.trim().toLowerCase());
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'awaiting_confirmation'
          ? status === 'technician_assigned' && Boolean(request.preferredTime)
          : statusFilter === 'cancelled'
            ? ['cancelled', 'rejected'].includes(status)
            : statusFilter === 'completed'
              ? ['completed', 'closed'].includes(status)
              : status === statusFilter);
      const createdAt = request.createdAt ? new Date(request.createdAt).getTime() : 0;
      const matchesDate = dateFilter === 'all'
        || (dateFilter === '7d' && createdAt >= now - 7 * 86_400_000)
        || (dateFilter === '30d' && createdAt >= now - 30 * 86_400_000)
        || (dateFilter === '90d' && createdAt >= now - 90 * 86_400_000);
      return includesSearch
        && matchesStatus
        && matchesDate
        && (deviceFilter === 'all' || request.device.toLowerCase() === deviceFilter.toLowerCase())
        && (technicianFilter === 'all'
          || (technicianFilter === 'unassigned'
            ? request.technicianId === null
            : String(request.technicianId ?? '') === technicianFilter));
    });
  }, [dashboard?.requests, search, statusFilter, dateFilter, deviceFilter, technicianFilter]);

  if (authLoading) return <View className="flex-1 items-center justify-center"><ActivityIndicator /></View>;
  if (user?.role !== 'manager') return <Redirect href="/" />;

  async function handleReview(request: ManagerRequest) {
    if (managerId === null) return;
    try {
      await apiRequest(`/repair-requests/${request.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: managerId }),
      });
      setMessage(`Request #${request.id} moved into review.`);
      await loadRequests();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : 'Unable to review this request.');
    }
  }

  async function handleAssign(request: ManagerRequest) {
    if (managerId === null) return;
    if (!assignedTechnicianId) return;
    try {
      await apiRequest(`/repair-requests/${request.id}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: managerId, technicianId: assignedTechnicianId, serviceFee: request.serviceFee }),
      });
      setMessage(`Technician assigned to request #${request.id}.`);
      await loadRequests();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : 'Unable to assign this request.');
    }
  }

  async function handleDeadline(request: ManagerRequest, clear = false) {
    if (!deadlineInput && !clear) {
      setMessage('Enter the expected completion date and time.');
      return;
    }
    try {
      await apiRequest(`/repair-requests/${request.id}/deadline`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedCompletionAt: clear ? null : new Date(deadlineInput).toISOString() }),
      });
      setMessage(`Deadline saved for request #${request.id}.`);
      await loadRequests();
    } catch (actionError) {
      setMessage(actionError instanceof Error ? actionError.message : 'Unable to save the deadline.');
    }
  }

  async function handleQuote(form: QuoteForm) {
    if (!selectedRequest) return;
    await apiRequest(`/repair-requests/${selectedRequest.id}/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        technicianId: selectedRequest.technicianId,
        diagnosis: form.diagnosis,
        partName: form.partName,
        partCondition: form.partCondition,
        partCost: Number(form.partCost),
        laborCost: Number(form.laborCost),
      }),
    });
    setMessage(`Quotation sent for request #${selectedRequest.id}.`);
    await loadRequests();
  }

  async function handleDeleteRequest() {
    if (!requestToDelete || managerId === null) return;
    setDeleting(true);
    try {
      await apiRequest(`/repair-requests/${requestToDelete.id}`, { method: 'DELETE' });
      setMessage(`Request #${requestToDelete.id} deleted.`);
      setRequestToDelete(null);
      setSelectedRequest(null);
      await loadRequests();
    } catch (deleteError) {
      setMessage(deleteError instanceof Error ? deleteError.message : 'Unable to delete this request.');
    } finally {
      setDeleting(false);
    }
  }

  const deviceOptions = [...new Set((dashboard?.requests ?? []).map((request) => request.device).filter(Boolean))].sort();
  const technicians = dashboard?.technicians ?? [];

  return (
    <ScrollView className="flex-1 bg-slate-950" contentContainerStyle={{ padding: 20, paddingBottom: 112 }}>
      <View className="mx-auto w-full max-w-6xl">
        <Text className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Manager · Service operations</Text>
        <Text className="mt-2 text-3xl font-black text-white">All requests</Text>
        <Text className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Search and filter customer work, review details and history, manage technician assignment, quotations, deadlines, and payment status.
        </Text>

        {message ? (
          <Pressable onPress={() => setMessage(null)} className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3">
            <Text accessibilityRole="alert" className="text-sm text-cyan-100">{message} · dismiss</Text>
          </Pressable>
        ) : null}
        {error ? <Text accessibilityRole="alert" className="mt-4 text-sm text-rose-300">{error}</Text> : null}

        <View className="mt-6 rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <Text className="text-sm font-bold text-white">Find and filter</Text>
          <View className="mt-3 flex-row items-center rounded-xl border border-slate-700 bg-slate-950 px-3">
            <Search size={18} color="#94a3b8" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Customer, phone, request ID, or device"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="Search service requests"
              className="min-h-12 flex-1 px-3 text-sm text-white"
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} accessibilityLabel="Clear search">
                <Text className="px-2 py-2 text-xs font-semibold text-cyan-300">Clear</Text>
              </Pressable>
            ) : null}
          </View>
          <View className="mt-4 flex-row flex-wrap gap-3">
            <SelectField label="Status" value={statusFilter} options={filters} onChange={setStatusFilter} />
            <SelectField label="Created" value={dateFilter} options={dateOptions} onChange={setDateFilter} />
            <SelectField
              label="Device type"
              value={deviceFilter}
              options={[{ label: 'All devices', value: 'all' }, ...deviceOptions.map((device) => ({ label: device, value: device }))]}
              onChange={setDeviceFilter}
            />
            <SelectField
              label="Assigned technician"
              value={technicianFilter}
              options={[
                { label: 'All technicians', value: 'all' },
                { label: 'Unassigned', value: 'unassigned' },
                ...technicians.map((technician) => ({ label: technician.fullName, value: String(technician.id) })),
              ]}
              onChange={setTechnicianFilter}
            />
          </View>
          <View className="mt-4 flex-row items-center justify-between border-t border-slate-800 pt-3">
            <Text className="text-xs text-slate-400">{requests.length} matching {requests.length === 1 ? 'request' : 'requests'}</Text>
            <Pressable onPress={() => {
              setSearch('');
              setStatusFilter('all');
              setDateFilter('all');
              setDeviceFilter('all');
              setTechnicianFilter('all');
            }}>
              <Text className="text-xs font-semibold text-cyan-300">Reset filters</Text>
            </Pressable>
          </View>
        </View>

        <View className="mt-4 flex-row flex-wrap gap-2">
          {filters.slice(1).map((filter) => {
            const count = (dashboard?.requests ?? []).filter((request) => {
              const status = request.status.toLowerCase();
              if (filter.value === 'awaiting_confirmation') return status === 'technician_assigned' && Boolean(request.preferredTime);
              if (filter.value === 'completed') return ['completed', 'closed'].includes(status);
              if (filter.value === 'cancelled') return ['cancelled', 'rejected'].includes(status);
              return status === filter.value;
            }).length;
            return (
              <View key={filter.value} className="min-w-[118px] flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5">
                <Text numberOfLines={1} className="text-[10px] text-slate-400">{filter.label}</Text>
                <Text className="mt-1 text-lg font-black text-white">{count}</Text>
              </View>
            );
          })}
        </View>

        <View className="mt-4 gap-3">
          {loading ? <ActivityIndicator /> : requests.length === 0 ? (
            <View className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <Text className="text-sm text-slate-300">No requests match these filters.</Text>
            </View>
          ) : requests.map((request) => (
            <View key={request.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <View className="flex-row flex-wrap items-start justify-between gap-3">
                <View className="min-w-0 flex-1">
                  <Text className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Request #{request.id} · {request.device}</Text>
                  <Text className="mt-1 text-lg font-bold text-white">{request.customer}</Text>
                  <Text className="mt-1 text-sm text-slate-400">{request.brand} {request.model} · {request.customerPhone ?? 'No phone recorded'}</Text>
                  <Text numberOfLines={2} className="mt-2 text-sm leading-5 text-slate-300">{request.issue}</Text>
                </View>
                <View className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5">
                  <Text className="text-xs font-semibold text-cyan-100">{formatRepairStatus(request.status)}</Text>
                </View>
              </View>
              <View className="mt-4 flex-row flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
                <Text className="text-xs text-slate-400">
                  {request.technicianName ? `Assigned: ${request.technicianName}` : 'Unassigned'}
                  {' · '}Payment: {request.paymentStatus}
                  {request.quoteAmount !== null ? ` · RWF ${request.quoteAmount.toLocaleString()}` : ''}
                </Text>
                <View className="flex-row gap-2">
                  <Pressable onPress={() => setSelectedRequest(request)} className="rounded-xl bg-blue-600 px-4 py-2.5">
                    <Text className="text-xs font-bold text-white">Details</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete request ${request.id}`}
                    onPress={() => setRequestToDelete(request)}
                    className="flex-row items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5"
                  >
                    <Trash2 size={14} color="#fda4af" />
                    <Text className="text-xs font-semibold text-rose-200">Delete</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </View>

        <Modal visible={Boolean(selectedRequest)} transparent animationType="slide" onRequestClose={() => setSelectedRequest(null)}>
          <View className="flex-1 items-center justify-center bg-black/70 px-3 py-5">
            <View className="w-full overflow-hidden rounded-3xl border border-slate-700 bg-slate-950" style={{ maxWidth: 760, maxHeight: '96%' }}>
              <View className="flex-row items-center justify-between border-b border-slate-800 px-5 py-4">
                <View>
                  <Text className="text-[10px] font-bold uppercase tracking-widest text-cyan-300">Request detail</Text>
                  <Text className="mt-1 text-xl font-black text-white">#{selectedRequest?.id} · {selectedRequest?.device}</Text>
                </View>
                <Pressable onPress={() => setSelectedRequest(null)} className="rounded-xl border border-slate-700 px-3 py-2">
                  <Text className="text-sm font-semibold text-slate-200">Close</Text>
                </Pressable>
              </View>
              <ScrollView className="px-5 py-4" contentContainerStyle={{ paddingBottom: 24 }}>
                {selectedRequest ? (
                  <>
                    <View className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                      <Text className="text-lg font-bold text-white">{selectedRequest.customer}</Text>
                      <Text className="mt-1 text-sm text-slate-400">{selectedRequest.customerPhone ?? 'No phone recorded'} · {selectedRequest.brand} {selectedRequest.model}</Text>
                      <Text className="mt-3 text-sm leading-6 text-slate-200">{selectedRequest.issue}</Text>
                      <Text className="mt-3 text-xs text-slate-400">Service address: {selectedRequest.serviceAddress ?? 'Not provided'}</Text>
                      {requestDetail && requestDetail.latitude !== null && requestDetail.longitude !== null ? (
                        <Text className="mt-1 text-xs text-slate-400">Coordinates: {requestDetail.latitude}, {requestDetail.longitude}</Text>
                      ) : null}
                      <Text className="mt-1 text-xs text-slate-400">Preferred time: {selectedRequest.preferredTime ?? 'Not provided'}</Text>
                      <Text className="mt-1 text-xs text-slate-400">Submitted: {selectedRequest.createdAt ? new Date(selectedRequest.createdAt).toLocaleString() : 'Date unavailable'}</Text>
                      <Text className="mt-1 text-xs text-slate-400">Payment: {selectedRequest.paymentStatus} · Quote: {selectedRequest.quoteAmount === null ? 'Not available' : `RWF ${selectedRequest.quoteAmount.toLocaleString()}`}</Text>
                      {quote ? <Text className="mt-2 text-xs text-emerald-300">Latest quotation: RWF {Number(quote.amount).toLocaleString()} · {quote.status}</Text> : null}
                      {Array.isArray(requestDetail?.images) ? requestDetail.images.filter((image): image is string => typeof image === 'string').map((image, index) => (
                        <Image key={`${selectedRequest.id}-image-${index}`} source={{ uri: image }} accessibilityLabel={`Customer device photo ${index + 1}`} className="mt-3 h-56 w-full rounded-xl" resizeMode="contain" />
                      )) : null}
                    </View>

                    <View className="mt-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                      <Text className="text-sm font-bold text-white">Request actions</Text>
                      <View className="mt-3 flex-row flex-wrap gap-2">
                        {selectedRequest.status === 'submitted' ? (
                          <ActionButton label="Start manager review" onPress={() => void handleReview(selectedRequest)} />
                        ) : null}
                        {['under_review', 'technician_assigned', 'schedule_rejected'].includes(selectedRequest.status) && activeStatus(selectedRequest.status) ? (
                          <>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="w-full">
                              <View className="flex-row gap-2">
                                {technicians.map((technician) => (
                                  <FilterChip
                                    key={technician.id}
                                    label={technician.fullName}
                                    selected={assignedTechnicianId === technician.id}
                                    onPress={() => setAssignedTechnicianId(technician.id)}
                                  />
                                ))}
                              </View>
                            </ScrollView>
                            <ActionButton label="Assign / reassign technician" onPress={() => void handleAssign(selectedRequest)} />
                          </>
                        ) : null}
                        {['technician_assigned', 'scheduled', 'repair_in_progress', 'customer_approval'].includes(selectedRequest.status) ? (
                          <ActionButton label="Review / create quotation" onPress={() => setQuoteRequestId(selectedRequest.id)} />
                        ) : null}
                      </View>
                      <Text className="mb-1 mt-4 text-xs font-semibold text-slate-300">Expected completion deadline</Text>
                      <TextInput
                        value={deadlineInput}
                        onChangeText={setDeadlineInput}
                        placeholder="YYYY-MM-DDTHH:mm"
                        placeholderTextColor="#94a3b8"
                        accessibilityLabel="Expected completion date and time"
                        className="min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white"
                      />
                      <View className="mt-2 flex-row gap-2">
                        <ActionButton label="Save deadline" onPress={() => void handleDeadline(selectedRequest)} />
                        {selectedRequest.expectedCompletionAt ? <ActionButton label="Clear deadline" onPress={() => void handleDeadline(selectedRequest, true)} /> : null}
                        {selectedRequest.status === 'completed' ? (
                          <ActionButton label="Close completed request" onPress={async () => {
                            if (managerId === null) return;
                            try {
                              await apiRequest(`/repair-requests/${selectedRequest.id}/close`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ userId: managerId }),
                              });
                              setMessage(`Request #${selectedRequest.id} closed.`);
                              await loadRequests();
                            } catch (actionError) {
                              setMessage(actionError instanceof Error ? actionError.message : 'Unable to close request.');
                            }
                          }} />
                        ) : null}
                      </View>
                      <View className="mt-4 border-t border-slate-800 pt-3">
                        <Text className="mb-2 text-xs text-slate-400">This permanently removes the request and its linked repair history.</Text>
                        <DangerButton label="Delete request" onPress={() => {
                          setRequestToDelete(selectedRequest);
                          setSelectedRequest(null);
                        }} />
                      </View>
                    </View>

                    <View className="mt-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                      <Text className="text-sm font-bold text-white">Request history</Text>
                      {history.length ? history.map((entry) => (
                        <View key={entry.id} className="mt-3 border-l-2 border-cyan-500 pl-3">
                          <Text className="text-xs font-semibold text-slate-200">{entry.status ? formatRepairStatus(entry.status) : 'Update'}</Text>
                          <Text className="mt-1 text-xs leading-5 text-slate-300">{entry.message}</Text>
                          <Text className="mt-1 text-[10px] text-slate-500">{entry.userName ?? entry.assignedTechnicianName ?? 'System'} · {new Date(entry.createdAt).toLocaleString()}</Text>
                        </View>
                      )) : <Text className="mt-3 text-xs text-slate-400">No history entries are recorded for this request yet.</Text>}
                    </View>
                  </>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </Modal>
        <Modal visible={Boolean(requestToDelete)} transparent animationType="fade" onRequestClose={() => {
          if (!deleting) setRequestToDelete(null);
        }}>
          <View className="flex-1 items-center justify-center bg-black/75 px-4 py-6">
            <View className="w-full rounded-2xl border border-rose-500/30 bg-slate-950 p-5" style={{ maxWidth: 440 }}>
              <Text className="text-xs font-bold uppercase tracking-wider text-rose-300">Permanent action</Text>
              <Text className="mt-2 text-xl font-black text-white">Delete request #{requestToDelete?.id}?</Text>
              <Text className="mt-3 text-sm leading-6 text-slate-300">
                This removes the request and linked repair history. This action cannot be undone.
              </Text>
              <View className="mt-5 flex-row justify-end gap-2">
                <Pressable disabled={deleting} onPress={() => setRequestToDelete(null)} className="rounded-xl border border-slate-700 px-4 py-3">
                  <Text className="text-xs font-semibold text-slate-200">Keep request</Text>
                </Pressable>
                <Pressable disabled={deleting} onPress={() => void handleDeleteRequest()} className="rounded-xl bg-rose-600 px-4 py-3" style={{ opacity: deleting ? 0.6 : 1 }}>
                  <Text className="text-xs font-bold text-white">{deleting ? 'Deleting…' : 'Delete permanently'}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
        {selectedRequest ? (
          <QuoteComposerModal
            visible={quoteRequestId === selectedRequest.id}
            requestId={selectedRequest.id}
            device={selectedRequest.device}
            customer={selectedRequest.customer}
            diagnosisNote={history.find((item) => item.status === 'diagnosis_update')?.message ?? null}
            onClose={() => setQuoteRequestId(null)}
            onSubmit={handleQuote}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ label: string; value: string }>;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? options[0]?.label ?? 'Select';

  return (
    <View className="min-w-[210px] flex-1">
      <Text className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedLabel}`}
        accessibilityState={{ expanded: visible }}
        onPress={() => setVisible(true)}
        className="min-h-11 flex-row items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3"
      >
        <Text numberOfLines={1} className="flex-1 pr-2 text-sm font-medium text-slate-100">{selectedLabel}</Text>
        <ChevronDown size={16} color="#94a3b8" />
      </Pressable>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View className="flex-1 items-center justify-center bg-black/70 px-4 py-6">
          <Pressable accessibilityLabel="Close selection menu" onPress={() => setVisible(false)} className="absolute inset-0" />
          <View className="w-full overflow-hidden rounded-2xl border border-slate-700 bg-slate-950" style={{ maxWidth: 440, maxHeight: '80%' }}>
            <View className="border-b border-slate-800 px-4 py-4">
              <Text className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Choose {label.toLowerCase()}</Text>
              <Text className="mt-1 text-lg font-bold text-white">{selectedLabel}</Text>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {options.map((option) => {
                const selected = option.value === value;
                return (
                  <Pressable
                    key={`${label}-${option.value}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      onChange(option.value);
                      setVisible(false);
                    }}
                    className={`border-b border-slate-800 px-4 py-3.5 ${selected ? 'bg-blue-500/15' : ''}`}
                  >
                    <Text className={`text-sm ${selected ? 'font-bold text-blue-200' : 'text-slate-200'}`}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable onPress={() => setVisible(false)} className="border-t border-slate-800 px-4 py-3">
              <Text className="text-center text-xs font-semibold text-slate-400">Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`rounded-full border px-3 py-2 ${selected ? 'border-blue-500 bg-blue-500/20' : 'border-slate-700 bg-slate-950'}`}
    >
      <Text numberOfLines={1} className={`text-xs font-semibold ${selected ? 'text-blue-200' : 'text-slate-300'}`}>{label}</Text>
    </Pressable>
  );
}

function ActionButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="rounded-xl bg-blue-600 px-4 py-3">
      <Text className="text-center text-xs font-bold text-white">{label}</Text>
    </Pressable>
  );
}

function DangerButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3"
    >
      <Text className="text-center text-xs font-bold text-rose-200">{label}</Text>
    </Pressable>
  );
}
