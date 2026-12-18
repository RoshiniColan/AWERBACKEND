import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { validateEligibilityRequest } from '../src/validators/eligibilityValidator.js';
import { evaluateEligibility } from '../src/services/eligibilityEvaluator.js';
import { AvailityAuthService } from '../src/services/availityAuth.js';
import { AvailityClient } from '../src/services/availityClient.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

describe('validateEligibilityRequest', () => {
  it('rejects missing insuranceNumber', () => {
    const result = validateEligibilityRequest({ payerId: 'BCBS' }, {});
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes('insuranceNumber')));
  });

  it('accepts memberId as an alias for insuranceNumber', () => {
    const result = validateEligibilityRequest(
      { memberId: 'MEM12345', payerId: 'BCBS', providerNpi: '1234567890' },
      {}
    );
    assert.equal(result.valid, true);
    assert.equal(result.data.insuranceNumber, 'MEM12345');
    assert.equal(result.data.payerId, 'BCBS');
    assert.equal(result.data.providerNpi, '1234567890');
  });

  it('rejects malformed providerNpi and appointmentDate', () => {
    const result = validateEligibilityRequest(
      { insuranceNumber: 'MEM12345', payerId: 'BCBS', providerNpi: '123', appointmentDate: '12/09/2026' },
      {}
    );
    assert.equal(result.valid, false);
    assert.equal(result.errors.length, 2);
  });
});

describe('evaluateEligibility', () => {
  it('marks active coverage within date range as eligible for billing', () => {
    const result = evaluateEligibility(
      {
        id: 'cov-1',
        status: 'Complete',
        payer: { payerId: 'BCBS', name: 'Blue Cross' },
        patient: { memberId: 'MEM999' },
        plans: [
          {
            status: 'Active Coverage',
            statusCode: '1',
            description: 'PPO Gold',
            groupNumber: 'GRP1',
            coverageStartDate: '2025-01-01',
            coverageEndDate: '2027-12-31',
          },
        ],
      },
      { insuranceNumber: 'MEM999', appointmentDate: '2026-12-09' }
    );

    assert.equal(result.eligibleForBilling, true);
    assert.equal(result.canBookAppointment, true);
    assert.equal(result.status, 'ELIGIBLE');
    assert.equal(result.coverage.payerName, 'Blue Cross');
  });

  it('marks inactive plan as ineligible', () => {
    const result = evaluateEligibility({
      id: 'cov-2',
      status: 'Complete',
      plans: [{ status: 'Inactive', statusCode: '6' }],
    });

    assert.equal(result.eligibleForBilling, false);
    assert.equal(result.canBookAppointment, false);
    assert.equal(result.status, 'INELIGIBLE');
  });

  it('marks active plan outside appointment date as ineligible', () => {
    const result = evaluateEligibility(
      {
        id: 'cov-3',
        status: 'Complete',
        plans: [
          {
            status: 'Active Coverage',
            statusCode: '1',
            coverageStartDate: '2024-01-01',
            coverageEndDate: '2025-12-31',
          },
        ],
      },
      { appointmentDate: '2026-12-09' }
    );

    assert.equal(result.eligibleForBilling, false);
    assert.equal(result.status, 'INELIGIBLE');
  });

  it('returns INELIGIBLE when Availity returns validationMessages', () => {
    const result = evaluateEligibility({
      id: 'cov-4',
      status: 'Request Error',
      validationMessages: [{ field: 'memberId', errorMessage: 'Invalid member ID' }],
      plans: [],
    });

    assert.equal(result.eligibleForBilling, false);
    assert.equal(result.status, 'INELIGIBLE');
    assert.equal(result.reason, 'Invalid member ID');
  });
});

describe('AvailityAuthService', () => {
  it('fetches and caches OAuth access tokens', async () => {
    let postCalls = 0;
    const fakeHttp = {
      post: async () => {
        postCalls += 1;
        return { data: { access_token: `tok-${postCalls}`, expires_in: 300 } };
      },
    };

    const auth = new AvailityAuthService(
      {
        clientId: 'cid',
        clientSecret: 'csec',
        tokenUrl: 'https://api.availity.com/availity/v1/token',
        scope: 'hipaa',
        requestTimeoutMs: 5000,
      },
      fakeHttp
    );

    const token1 = await auth.getAccessToken();
    const token2 = await auth.getAccessToken();
    const token3 = await auth.getAccessToken(true);

    assert.equal(token1, 'tok-1');
    assert.equal(token2, 'tok-1');
    assert.equal(token3, 'tok-2');
    assert.equal(postCalls, 2);
  });
});

describe('AvailityClient', () => {
  it('polls GET /coverages/:id when POST /coverages returns 202', async () => {
    let getCalls = 0;
    const fakeHttp = {
      post: async () => ({
        status: 202,
        data: { id: 'cov-async-1', status: 'In Progress' },
        headers: {},
      }),
      get: async () => {
        getCalls += 1;
        return {
          status: 200,
          data: {
            id: 'cov-async-1',
            status: 'Complete',
            plans: [{ status: 'Active Coverage', statusCode: '1' }],
          },
        };
      },
    };

    const fakeAuth = {
      getAccessToken: async () => 'fake-token',
      invalidateToken: () => {},
    };

    const client = new AvailityClient(
      {
        baseUrl: 'https://api.availity.com/availity/v1',
        pollIntervalMs: 1,
        pollMaxAttempts: 3,
        requestTimeoutMs: 5000,
        mockMode: false,
      },
      { httpClient: fakeHttp, authService: fakeAuth, sleep: async () => {} }
    );

    const data = await client.checkCoverage({
      insuranceNumber: 'MEM123',
      payerId: 'BCBS',
    });

    assert.equal(getCalls, 1);
    assert.equal(data.status, 'Complete');
    assert.equal(data.id, 'cov-async-1');
  });
});

describe('QWELL HTTP API (mock mode)', () => {
  let server;
  let baseUrl;

  before(async () => {
    const config = loadConfig({ AVAILITY_MOCK_MODE: 'true' });
    const app = createApp({ config });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('GET /health returns ok', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'qwell');
    assert.equal(body.mockMode, true);
  });

  it('POST /api/v1/eligibility/check returns eligible for active insurance number', async () => {
    const res = await fetch(`${baseUrl}/api/v1/eligibility/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        insuranceNumber: 'MEM123456789',
        payerId: 'BCBS',
        providerNpi: '1234567890',
        appointmentDate: '2026-12-15',
        patient: {
          firstName: 'John',
          lastName: 'Smith',
          birthDate: '1985-04-12',
        },
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.eligibleForBilling, true);
    assert.equal(body.canBookAppointment, true);
    assert.equal(body.status, 'ELIGIBLE');
    assert.equal(body.insuranceNumber, 'MEM123456789');
  });

  it('POST /api/v1/eligibility/check returns ineligible for inactive insurance number', async () => {
    const res = await fetch(`${baseUrl}/api/v1/eligibility/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        insuranceNumber: 'INACTIVE-001',
        payerId: 'BCBS',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.eligibleForBilling, false);
    assert.equal(body.canBookAppointment, false);
    assert.equal(body.status, 'INELIGIBLE');
  });

  it('POST /api/v1/eligibility/check returns 400 when insuranceNumber is missing', async () => {
    const res = await fetch(`${baseUrl}/api/v1/eligibility/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payerId: 'BCBS' }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'ValidationError');
  });
});
