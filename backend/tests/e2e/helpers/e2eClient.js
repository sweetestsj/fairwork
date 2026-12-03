'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const BACKEND_ROOT = path.resolve(__dirname, '../../..');
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');

// Minimal valid PDF buffer (%PDF-1.4)
const SAMPLE_PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n' +
    'xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n' +
    'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF\n',
  'utf8'
);

// Minimal valid 1x1 PNG buffer
const SAMPLE_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Minimal valid JPEG SOI/APP0/EOI buffer
const SAMPLE_JPEG_BUFFER = Buffer.from(
  'ffd8ffe000104a46494600010101004800480000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f' +
    '141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffd9',
  'hex'
);

const NON_EXISTENT_UUID = '00000000-0000-4000-8000-000000000000';

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  return UPLOADS_DIR;
}

function mintAdminToken(overrides = {}) {
  const payload = {
    id: overrides.id || crypto.randomUUID(),
    name: overrides.name || 'FairWork Admin',
    email: overrides.email || 'admin@fairwork.local',
    role: 'admin',
    ...overrides,
  };
  return jwt.sign(payload, process.env.JWT_SECRET || 'fairwork_secret_key', {
    expiresIn: '24h',
  });
}

function createE2EHarness(app) {
  const server = http.createServer(app);
  server.keepAliveTimeout = 0;

  const trackedUploads = new Set();

  function trackUploadPath(filePath) {
    if (!filePath || typeof filePath !== 'string') return;
    const resolved = path.isAbsolute(filePath)
      ? path.resolve(filePath)
      : path.resolve(BACKEND_ROOT, filePath);
    if (resolved.startsWith(UPLOADS_DIR + path.sep)) {
      trackedUploads.add(resolved);
    }
  }

  function trackUploadsFromResponse(res) {
    const profile = res?.body?.profile || res?.body?.data;
    if (profile && typeof profile === 'object') {
      trackUploadPath(profile.certificate_of_insurance);
      trackUploadPath(profile.business_registration);
    }
  }

  function cleanupUploads() {
    for (const filePath of Array.from(trackedUploads)) {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // Ignore cleanup race if already deleted
      }
      trackedUploads.delete(filePath);
    }
  }

  async function start() {
    ensureUploadsDir();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  }

  async function close() {
    cleanupUploads();
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  function api() {
    return request(server);
  }

  // ---- Public HTTP Endpoint Helpers ----

  async function registerUser({ name, email, password = 'Password123!', role = 'homeowner' }) {
    return api().post('/api/auth/register').send({ name, email, password, role });
  }

  async function loginUser({ email, password = 'Password123!' }) {
    return api().post('/api/auth/login').send({ email, password });
  }

  async function getServices(queryParams = {}) {
    return api().get('/api/services').query(queryParams);
  }

  async function createJob(token, payload) {
    const req = api().post('/api/jobs').send(payload);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  async function upsertProProfile(token, payload) {
    const req = api().put('/api/pros/me').send(payload);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  async function uploadProCredentials(token, files = {}) {
    ensureUploadsDir();
    const beforeFiles = new Set(fs.readdirSync(UPLOADS_DIR));

    const req = api().post('/api/pros/credentials');
    if (token) req.set('Authorization', `Bearer ${token}`);

    if (files.coi) {
      const f = files.coi;
      req.attach('certificate_of_insurance', f.buffer || SAMPLE_PDF_BUFFER, {
        filename: f.filename || 'coi.pdf',
        contentType: f.contentType || 'application/pdf',
      });
    }
    if (files.businessReg) {
      const f = files.businessReg;
      req.attach('business_registration', f.buffer || SAMPLE_PNG_BUFFER, {
        filename: f.filename || 'business-reg.png',
        contentType: f.contentType || 'image/png',
      });
    }

    try {
      const res = await req;
      trackUploadsFromResponse(res);
      return res;
    } finally {
      for (const name of fs.readdirSync(UPLOADS_DIR)) {
        if (!beforeFiles.has(name)) {
          trackUploadPath(path.join(UPLOADS_DIR, name));
        }
      }
    }
  }

  async function verifyPro(adminToken, userId, verified = true) {
    const req = api().patch(`/api/pros/${userId}/verify`).send({ verified });
    if (adminToken) req.set('Authorization', `Bearer ${adminToken}`);
    return req;
  }

  async function submitQuote(token, jobId, payload) {
    const req = api().post(`/api/jobs/${jobId}/quotes`).send(payload);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  async function acceptQuote(token, quoteId) {
    const req = api().post(`/api/quotes/${quoteId}/accept`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  async function completeJob(token, jobId, payload = {}) {
    const req = api().post(`/api/jobs/${jobId}/complete`).send(payload);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  async function submitReview(token, jobId, payload) {
    const req = api().post(`/api/jobs/${jobId}/reviews`).send(payload);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  }

  /**
   * Convenience workflow helper: registers a verified Pro via ONLY public HTTP endpoints
   * (register -> upsertProProfile -> uploadProCredentials -> admin verify).
   */
  async function createVerifiedPro({
    name = 'DFW Verified Pro',
    email,
    password = 'Password123!',
    business_name = 'Denton Exterior Pros LLC',
    license_number,
  }) {
    const uniqueEmail = email || `pro-${crypto.randomUUID().slice(0, 8)}@dfwpros.test`;
    const reg = await registerUser({ name, email: uniqueEmail, password, role: 'pro' });
    expect(reg.status).toBe(201);

    const profilePayload = { business_name };
    if (license_number !== undefined) profilePayload.license_number = license_number;
    const profRes = await upsertProProfile(reg.body.token, profilePayload);
    expect(profRes.status).toBe(200);

    const credRes = await uploadProCredentials(reg.body.token, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'coi.pdf', contentType: 'application/pdf' },
    });
    expect(credRes.status).toBe(200);

    const adminToken = mintAdminToken();
    const verRes = await verifyPro(adminToken, reg.body.user.id, true);
    expect(verRes.status).toBe(200);
    expect(verRes.body.profile.verified).toBe(true);

    return {
      user: reg.body.user,
      token: reg.body.token,
      profile: verRes.body.profile,
    };
  }

  return {
    server,
    start,
    close,
    api,
    cleanupUploads,
    trackUploadPath,
    trackUploadsFromResponse,
    registerUser,
    loginUser,
    getServices,
    createJob,
    upsertProProfile,
    uploadProCredentials,
    verifyPro,
    submitQuote,
    acceptQuote,
    completeJob,
    submitReview,
    createVerifiedPro,
  };
}

module.exports = {
  BACKEND_ROOT,
  UPLOADS_DIR,
  NON_EXISTENT_UUID,
  SAMPLE_PDF_BUFFER,
  SAMPLE_PNG_BUFFER,
  SAMPLE_JPEG_BUFFER,
  ensureUploadsDir,
  mintAdminToken,
  createE2EHarness,
};
