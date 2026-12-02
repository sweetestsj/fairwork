// Test for quote acceptance functionality

jest.mock('../config/database', () => ({
  query: jest.fn()
}));

const request = require('supertest');
const express = require('express');
const db = require('../config/database');
const QuoteController = require('../controllers/quoteController');

describe('Quote Acceptance API', () => {
  let app;
  let quoteController;

  beforeEach(() => {
    db.query.mockReset();

    // Create a new express app for each test
    app = express();
    app.use(express.json());

    // Initialize the controller with mock database
    const mockDb = { query: jest.fn() };
    quoteController = new QuoteController(mockDb);
  });

  describe('GET /api/jobs/:jobId/quotes', () => {
    const validJobId = '12345678-1234-1234-1234-123456789012';
    const validProId = '87654321-4321-4321-4321-210987654321';

    it('should successfully fetch quotes for a job with pro details', async () => {
      // Mock database responses
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT q.id')) {
          // Return quotes with pro details
          return Promise.resolve({
            rows: [{
              id: 'quote-123',
              job_id: validJobId,
              pro_id: validProId,
              amount: 100.00,
              description: 'Test quote description',
              status: 'active',
              submitted_at: new Date(),
              business_name: 'Test Pro Business',
              rating: 4.5,
              completed_jobs: 25
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .get(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.length).toBe(1);
      expect(response.body.data[0].amount).toBe(100.00);
      expect(response.body.data[0].business_name).toBe('Test Pro Business');
      expect(response.body.data[0].rating).toBe(4.5);
      expect(response.body.data[0].completed_jobs).toBe(25);
    });

    it('should return 401 for unauthenticated access', async () => {
      const response = await request(app)
        .get(`/api/jobs/${validJobId}/quotes`)
        .expect(401);

      expect(response.body.error).toBe('Unauthorized');
    });
  });

  describe('POST /api/quotes/:quoteId/accept', () => {
    const validQuoteId = 'quote-123';
    const validJobId = '12345678-1234-1234-1234-123456789012';
    const validProId = '87654321-4321-4321-4321-210987654321';

    it('should successfully accept a quote and transition job status', async () => {
      // Mock database responses for successful acceptance
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT q.job_id')) {
          // Return the quote details
          return Promise.resolve({
            rows: [{
              job_id: validJobId,
              pro_id: validProId,
              status: 'active'
            }]
          });
        } else if (query.includes('SELECT id, status')) {
          // Return the job details (open)
          return Promise.resolve({
            rows: [{
              id: validJobId,
              status: 'open'
            }]
          });
        } else if (query.includes('UPDATE jobs')) {
          // Simulate successful job update
          return Promise.resolve({ rows: [] });
        } else if (query.includes('UPDATE quotes') && query.includes('status = \'declined\'')) {
          // Simulate declining other quotes
          return Promise.resolve({ rows: [] });
        } else if (query.includes('UPDATE quotes') && query.includes('status = \'accepted\'')) {
          // Simulate accepting the selected quote
          return Promise.resolve({ rows: [] });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', 'Bearer test-token')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Quote accepted successfully');
    });

    it('should reject quote acceptance for non-existent quote', async () => {
      // Mock database responses for non-existent quote
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT q.job_id')) {
          return Promise.resolve({ rows: [] }); // No quote found
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', 'Bearer test-token')
        .expect(500);

      expect(response.body.error).toBe('Failed to accept quote');
    });

    it('should reject quote acceptance for non-open job', async () => {
      // Mock database responses for closed job
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT q.job_id')) {
          return Promise.resolve({
            rows: [{
              job_id: validJobId,
              pro_id: validProId,
              status: 'active'
            }]
          });
        } else if (query.includes('SELECT id, status')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              status: 'in_progress' // Not open
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', 'Bearer test-token')
        .expect(500);

      expect(response.body.error).toBe('Failed to accept quote');
    });

    it('should reject quote acceptance for inactive quote', async () => {
      // Mock database responses for inactive quote
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT q.job_id')) {
          return Promise.resolve({
            rows: [{
              job_id: validJobId,
              pro_id: validProId,
              status: 'declined' // Not active
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', 'Bearer test-token')
        .expect(500);

      expect(response.body.error).toBe('Failed to accept quote');
    });

    it('should return 401 for unauthenticated access', async () => {
      const response = await request(app)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .expect(401);

      expect(response.body.error).toBe('Unauthorized');
    });
  });
});