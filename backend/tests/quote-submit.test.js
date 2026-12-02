// Test for quote submission functionality

jest.mock('../config/database', () => ({
  query: jest.fn()
}));

const request = require('supertest');
const express = require('express');
const db = require('../config/database');
const QuoteController = require('../controllers/quoteController');

describe('Quote Submission API', () => {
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

  describe('POST /api/jobs/:jobId/quotes', () => {
    const validJobId = '12345678-1234-1234-1234-123456789012';
    const validProId = '87654321-4321-4321-4321-210987654321';

    it('should successfully submit a quote with valid data', async () => {
      // Mock database responses
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          // Return an open job
          return Promise.resolve({
            rows: [{
              id: validJobId,
              title: 'Test Job',
              description: 'Test Description',
              status: 'open'
            }]
          });
        } else if (query.includes('SELECT user_id')) {
          // Return a verified pro profile
          return Promise.resolve({
            rows: [{
              user_id: validProId,
              business_name: 'Test Pro',
              verified: true
            }]
          });
        } else if (query.includes('INSERT INTO quotes')) {
          // Return the created quote
          return Promise.resolve({
            rows: [{
              id: 'quote-123',
              job_id: validJobId,
              pro_id: validProId,
              amount: 100.00,
              description: 'Test quote description',
              submitted_at: new Date()
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Quote submitted successfully');
      expect(response.body.data.amount).toBe(100.00);
      expect(response.body.data.description).toBe('Test quote description');
    });

    it('should reject quote submission for non-open job', async () => {
      // Mock database response for a closed job
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              title: 'Test Job',
              description: 'Test Description',
              status: 'closed'
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(400);

      expect(response.body.error).toBe('Invalid job status');
    });

    it('should reject quote submission for non-existent job', async () => {
      // Mock database response for non-existent job
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          return Promise.resolve({ rows: [] });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(404);

      expect(response.body.error).toBe('Job not found');
    });

    it('should reject quote submission for unverified pro', async () => {
      // Mock database responses
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              title: 'Test Job',
              description: 'Test Description',
              status: 'open'
            }]
          });
        } else if (query.includes('SELECT user_id')) {
          // Return an unverified pro profile
          return Promise.resolve({
            rows: [{
              user_id: validProId,
              business_name: 'Test Pro',
              verified: false
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(403);

      expect(response.body.error).toBe('Unverified pro');
    });

    it('should reject quote submission with invalid amount', async () => {
      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: -100.00,
          description: 'Test quote description'
        })
        .expect(400);

      expect(response.body.error).toBe('Invalid amount');
    });

    it('should reject quote submission with invalid description', async () => {
      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: ''
        })
        .expect(400);

      expect(response.body.error).toBe('Invalid description');
    });

    it('should reject quote submission for non-pro user', async () => {
      // Mock database responses to simulate a homeowner user
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              title: 'Test Job',
              description: 'Test Description',
              status: 'open'
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(403);

      expect(response.body.error).toBe('Pro access required');
    });

    it('should prevent duplicate quotes for same pro and job', async () => {
      // Mock database responses
      db.query.mockImplementation((query, params) => {
        if (query.includes('SELECT j.id')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              title: 'Test Job',
              description: 'Test Description',
              status: 'open'
            }]
          });
        } else if (query.includes('SELECT user_id')) {
          // Return a verified pro profile
          return Promise.resolve({
            rows: [{
              user_id: validProId,
              business_name: 'Test Pro',
              verified: true
            }]
          });
        } else if (query.includes('SELECT id FROM quotes')) {
          // Simulate that there's already an active quote for this job/pro
          return Promise.resolve({ rows: [{ id: 'quote-123' }] });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(app)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', 'Bearer test-token')
        .send({
          amount: 100.00,
          description: 'Test quote description'
        })
        .expect(409);

      expect(response.body.error).toBe('Duplicate quote');
    });
  });
});