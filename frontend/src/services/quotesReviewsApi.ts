import { api } from './httpClient';
import type {
  AcceptQuoteResponse,
  ApiItemResponse,
  ApiListResponse,
  CreateQuotePayload,
  CreateReviewPayload,
  CreateReviewResponse,
  ProQuoteSummary,
  ProReviewsResponse,
  Quote,
  QuoteWithPro,
} from '../types/api';

export const quoteService = {
  getQuotesByJob: async (jobId: string): Promise<ApiListResponse<QuoteWithPro>> => {
    const response = await api.get<ApiListResponse<QuoteWithPro>>(
      `/jobs/${encodeURIComponent(jobId)}/quotes`
    );
    return response.data;
  },

  submitQuote: async (
    jobId: string,
    payload: CreateQuotePayload
  ): Promise<ApiItemResponse<Quote>> => {
    const response = await api.post<ApiItemResponse<Quote>>(
      `/jobs/${encodeURIComponent(jobId)}/quotes`,
      payload
    );
    return response.data;
  },

  acceptQuote: async (quoteId: string): Promise<AcceptQuoteResponse> => {
    const response = await api.post<AcceptQuoteResponse>(
      `/quotes/${encodeURIComponent(quoteId)}/accept`
    );
    return response.data;
  },

  getMyQuotes: async (): Promise<ApiListResponse<ProQuoteSummary>> => {
    const response = await api.get<ApiListResponse<ProQuoteSummary>>('/quotes/mine');
    return response.data;
  },
};

export const reviewService = {
  createReview: async (
    jobId: string,
    payload: CreateReviewPayload
  ): Promise<CreateReviewResponse> => {
    const response = await api.post<CreateReviewResponse>(
      `/jobs/${encodeURIComponent(jobId)}/reviews`,
      payload
    );
    return response.data;
  },

  getProReviews: async (proId: string): Promise<ProReviewsResponse> => {
    const response = await api.get<ProReviewsResponse>(
      `/pros/${encodeURIComponent(proId)}/reviews`
    );
    return response.data;
  },
};
