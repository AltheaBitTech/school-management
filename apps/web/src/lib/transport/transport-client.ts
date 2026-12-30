import { apiClient } from '@/lib/api/client';

export interface TransportStop {
  id: string;
  name: string;
  address?: string | null;
  pickupTime?: string | null;
  dropTime?: string | null;
}

export interface TransportStopInput {
  id?: string;
  name: string;
  address?: string;
  pickupTime?: string;
  dropTime?: string;
}

export interface TransportRoute {
  id: string;
  name: string;
  active: boolean;
  stops: TransportStop[];
}

export interface TransportVehicle {
  id: string;
  registrationNumber: string;
  active: boolean;
}

export interface TransportAssignment {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  routeId: string;
  routeName: string;
  stopId: string;
  stopName: string;
  vehicleId: string | null;
  vehicleRegistration: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}

interface TransferInput {
  routeId: string;
  stopId: string;
  vehicleId?: string | null;
  effectiveFrom: string;
}

async function get<T>(path: string): Promise<T> {
  return (await apiClient.get<{ data: T }>(`/transport${path}`, { auth: true })).data;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  return (await apiClient.post<{ data: T }>(`/transport${path}`, body, { auth: true })).data;
}

export const listTransportRoutes = () => get<TransportRoute[]>('/routes');
export const listTransportVehicles = () => get<TransportVehicle[]>('/vehicles');
export const listTransportAssignments = (routeId: string) =>
  get<TransportAssignment[]>(`/assignments?routeId=${encodeURIComponent(routeId)}`);

export async function saveTransportStops(routeId: string, stops: TransportStopInput[]) {
  const response = await apiClient.put<{ data: TransportRoute }>(
    `/transport/routes/${routeId}/stops`,
    { stops },
    { auth: true },
  );
  return response.data;
}

export const assignTransport = (input: TransferInput & { studentId: string }) =>
  post<TransportAssignment>('/assignments', input);

export const transferTransport = (id: string, input: TransferInput) =>
  post<TransportAssignment>(`/assignments/${id}/transfer`, input);

export const moveStopStudents = (stopId: string, input: { stopId: string; effectiveFrom: string }) =>
  post<{ moved: number }>(`/stops/${stopId}/move-students`, input);

export async function endTransport(id: string, effectiveTo: string) {
  const response = await apiClient.patch<{ data: TransportAssignment }>(
    `/transport/assignments/${id}`,
    { effectiveTo },
    { auth: true },
  );
  return response.data;
}

export function isCurrentAssignment(assignment: TransportAssignment, today: string): boolean {
  return assignment.effectiveTo === null || assignment.effectiveTo >= today;
}
