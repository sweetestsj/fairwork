import { api } from './httpClient';
import { adminService } from './adminApi';
import { jobService } from './jobsApi';
import { proService } from './prosApi';
import { quoteService, reviewService } from './quotesReviewsApi';
import type {
  ApiItemResponse,
  ApiListResponse,
  AuthResponse,
  ChangePasswordPayload,
  LoginCredentials,
  ProfileResponse,
  RegisterPayload,
  Service,
  UpdateProfilePayload,
  UploadCredentialsResponse,
  VerificationResponse,
} from '../types/api';

export const authService = {
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/login', credentials);
    return response.data;
  },

  register: async (userData: RegisterPayload): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>('/auth/register', userData);
    return response.data;
  },

  logout: async (): Promise<{ message: string }> => {
    const response = await api.post<{ message: string }>('/auth/logout');
    return response.data;
  },
};

export const userService = {
  getProfile: async (): Promise<ProfileResponse> => {
    const response = await api.get<ProfileResponse>('/auth/profile');
    return response.data;
  },

  updateProfile: async (payload: UpdateProfilePayload): Promise<AuthResponse> => {
    const response = await api.put<AuthResponse>('/auth/profile', payload);
    return response.data;
  },

  changePassword: async (
    payload: ChangePasswordPayload
  ): Promise<{ success: boolean; message: string }> => {
    const response = await api.put<{ success: boolean; message: string }>(
      '/auth/password',
      payload
    );
    return response.data;
  },

  getVerificationStatus: async (): Promise<VerificationResponse> => {
    return proService.getVerificationStatus();
  },

  uploadCredentials: async (formData: FormData): Promise<UploadCredentialsResponse> => {
    return proService.uploadCredentials(formData);
  },
};

export const serviceService = {
  getServices: async (): Promise<ApiListResponse<Service>> => {
    const response = await api.get<ApiListResponse<Service>>('/services');
    return response.data;
  },

  getServiceById: async (id: string): Promise<ApiItemResponse<Service>> => {
    const response = await api.get<ApiItemResponse<Service>>(`/services/${id}`);
    return response.data;
  },
};

export { adminService, api, jobService, proService, quoteService, reviewService };
