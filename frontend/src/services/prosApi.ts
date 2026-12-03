import { api } from './httpClient';
import type {
  ApiItemResponse,
  ApiListResponse,
  ProProfileResponse,
  ProQuoteSummary,
  ProsQueryParams,
  PublicPro,
  UpdateProProfilePayload,
  UploadCredentialsResponse,
  VerificationResponse,
} from '../types/api';

const cleanProsQueryParams = (params?: ProsQueryParams): Record<string, string> | undefined => {
  if (!params) return undefined;
  const cleaned: Record<string, string> = {};

  if (typeof params.category === 'string' && params.category.trim() !== '') {
    cleaned.category = params.category.trim();
  }
  if (typeof params.service === 'string' && params.service.trim() !== '') {
    cleaned.service = params.service.trim();
  }
  if (typeof params.q === 'string' && params.q.trim() !== '') {
    cleaned.q = params.q.trim();
  }
  if (typeof params.verified === 'boolean') {
    cleaned.verified = params.verified ? 'true' : 'false';
  } else if (typeof params.verified === 'string' && params.verified.trim() !== '') {
    cleaned.verified = params.verified.trim().toLowerCase();
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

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

  listPublicPros: async (params?: ProsQueryParams): Promise<ApiListResponse<PublicPro>> => {
    const cleanedParams = cleanProsQueryParams(params);
    const response = await api.get<ApiListResponse<PublicPro>>(
      '/pros',
      cleanedParams ? { params: cleanedParams } : undefined
    );
    return response.data;
  },

  getPublicProById: async (proId: string): Promise<ApiItemResponse<PublicPro>> => {
    const response = await api.get<ApiItemResponse<PublicPro>>(
      `/pros/${encodeURIComponent(proId)}`
    );
    return response.data;
  },
};
