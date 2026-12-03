import { api } from './httpClient';
import type {
  ApiItemResponse,
  ApiListResponse,
  CompleteJobPayload,
  CompleteJobResponse,
  CreateJobPayload,
  Job,
  JobsQueryParams,
  UpdateJobPayload,
} from '../types/api';

const cleanQueryParams = (params?: JobsQueryParams): Record<string, string | number> | undefined => {
  if (!params) return undefined;
  const cleaned: Record<string, string | number> = {};
  (Object.entries(params) as [keyof JobsQueryParams, string | number | undefined][]).forEach(
    ([key, value]) => {
      if (value !== undefined && value !== '') {
        cleaned[key] = value;
      }
    }
  );
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

export const jobService = {
  getJobs: async (params?: JobsQueryParams): Promise<ApiListResponse<Job>> => {
    const cleanedParams = cleanQueryParams(params);
    const response = await api.get<ApiListResponse<Job>>(
      '/jobs',
      cleanedParams ? { params: cleanedParams } : undefined
    );
    return response.data;
  },

  getJobById: async (id: string): Promise<ApiItemResponse<Job>> => {
    const response = await api.get<ApiItemResponse<Job>>(`/jobs/${encodeURIComponent(id)}`);
    return response.data;
  },

  getJobsByCategory: async (category: string): Promise<ApiListResponse<Job>> => {
    const response = await api.get<ApiListResponse<Job>>(
      `/jobs/category/${encodeURIComponent(category)}`
    );
    return response.data;
  },

  createJob: async (payload: CreateJobPayload): Promise<ApiItemResponse<Job>> => {
    const response = await api.post<ApiItemResponse<Job>>('/jobs', payload);
    return response.data;
  },

  updateJob: async (id: string, payload: UpdateJobPayload): Promise<ApiItemResponse<Job>> => {
    const response = await api.put<ApiItemResponse<Job>>(`/jobs/${encodeURIComponent(id)}`, payload);
    return response.data;
  },

  cancelJob: async (id: string): Promise<ApiItemResponse<Job>> => {
    const response = await api.delete<ApiItemResponse<Job>>(`/jobs/${encodeURIComponent(id)}`);
    return response.data;
  },

  completeJob: async (
    id: string,
    payload: CompleteJobPayload = {}
  ): Promise<CompleteJobResponse> => {
    const response = await api.post<CompleteJobResponse>(
      `/jobs/${encodeURIComponent(id)}/complete`,
      payload
    );
    return response.data;
  },
};
