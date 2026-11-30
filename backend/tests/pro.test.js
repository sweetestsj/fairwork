// Simplified test file for pro profile functionality
const http = require('http');
const request = require('supertest');
const app = require('../server');

describe('Pro Profile Endpoints', () => {
  let server;

  beforeAll((done) => {
    server = http.createServer(app);
    server.keepAliveTimeout = 0;
    server.listen(0, '127.0.0.1', done);
  });

  afterAll((done) => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(done);
  });

  // Just test that the routes exist and basic structure works
  it('should have pro profile routes defined', async () => {
    // Test GET /api/pros/me exists
    const getResponse = await request(server)
      .get('/api/pros/me')
      .expect(401); // Should require auth

    // Test PUT /api/pros/me exists
    const putResponse = await request(server)
      .put('/api/pros/me')
      .expect(401); // Should require auth

    expect(getResponse.body).toHaveProperty('error', 'Access token required');
    expect(putResponse.body).toHaveProperty('error', 'Access token required');
  });
});