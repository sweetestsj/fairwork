import { api } from './httpClient';
import type {
  ApiListResponse,
  ProProfileResponse,
  ProQuoteSummary,
  UpdateProProfilePayload,
  UploadCredentialsResponse,
  VerificationResponse,
} from '../types/api';

export const proService = {
  getMyProfile: async (): Promise<ProProfileResponse> => {
    const response = await api.get<ProProfileResponse>('/pros/me');
    return response.data;
  },

  updateMyProfile: async (payload: UpdateProProfilePayload): Promise<ProProfileResponse> => {
    const response = await api.put<ProProfileResponse>('/pros/me', payload);
    return response.data;
  },

  getVerificationStatus: async (): Promise<VerificationResponse> => {
    const response = await api.get<VerificationResponse>('/pros/me/verification');
    return response.data;
  },

  uploadCredentials: async (formData: FormData): Promise<UploadCredentialsResponse> => {
    // Do NOT hardcode Content-Type: multipart/form-data — let the browser/XHR set the multipart boundary
    const response = await api.post<UploadCredentialsResponse>('/pros/credentials', formData);
    return response.data;
  },

  getMyQuotes: async (): Promise<ApiListResponse<ProQuoteSummary>> => {
    const response = await api.get<ApiListResponse<ProQuoteSummary>>('/quotes/mine');
    return response.data;
  },
};
