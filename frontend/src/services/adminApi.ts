import { api } from './httpClient';
import type {
  AdminJobSummary,
  AdminOverviewResponse,
  AdminProSummary,
  AdminServicePayload,
  ApiItemResponse,
  ApiListResponse,
  Job,
  ProProfileResponse,
  Service,
} from '../types/api';

export const adminService = {
  getOverview: async (): Promise<AdminOverviewResponse> => {
    const response = await api.get<AdminOverviewResponse>('/admin/overview');
    return response.data;
  },

  getPros: async (): Promise<ApiListResponse<AdminProSummary>> => {
    const response = await api.get<ApiListResponse<AdminProSummary>>('/admin/pros');
    return response.data;
  },

  verifyPro: async (userId: string, verified: boolean): Promise<ProProfileResponse> => {
    const response = await api.patch<ProProfileResponse>(
      `/pros/${encodeURIComponent(userId)}/verify`,
      { verified }
    );
    return response.data;
  },

  getJobs: async (): Promise<ApiListResponse<AdminJobSummary>> => {
    const response = await api.get<ApiListResponse<AdminJobSummary>>('/admin/jobs');
    return response.data;
  },

  cancelJob: async (jobId: string): Promise<ApiItemResponse<Job>> => {
    const response = await api.delete<ApiItemResponse<Job>>(
      `/admin/jobs/${encodeURIComponent(jobId)}`
    );
    return response.data;
  },

  createService: async (payload: AdminServicePayload): Promise<ApiItemResponse<Service>> => {
    const response = await api.post<ApiItemResponse<Service>>('/admin/services', payload);
    return response.data;
  },

  updateService: async (
    serviceId: string,
    payload: AdminServicePayload
  ): Promise<ApiItemResponse<Service>> => {
    const response = await api.put<ApiItemResponse<Service>>(
      `/admin/services/${encodeURIComponent(serviceId)}`,
      payload
    );
    return response.data;
  },

  deleteService: async (serviceId: string): Promise<ApiItemResponse<Service>> => {
    const response = await api.delete<ApiItemResponse<Service>>(
      `/admin/services/${encodeURIComponent(serviceId)}`
    );
    return response.data;
  },
};
