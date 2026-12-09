import axios from 'axios';
import { AvailityAuthService } from './availityAuth.js';

const PENDING_STATUSES = new Set(['in progress', 'pending', 'queued', 'submitted']);

export class AvailityApiError extends Error {
  constructor(message, statusCode = 502, details = null) {
    super(message);
    this.name = 'AvailityApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildMockCoverageResponse(request) {
  const memberId = String(request.insuranceNumber || '').trim();
  const upper = memberId.toUpperCase();
  const asOfDate = request.appointmentDate || new Date().toISOString().slice(0, 10);

  if (upper.startsWith('INVALID')) {
    return {
      id: `mock-cov-${Date.now()}`,
      status: 'Request Error',
      statusCode: '72',
      validationMessages: [
        {
          field: 'memberId',
          errorMessage: 'Invalid or missing subscriber/insured ID.',
          code: '72',
        },
      ],
      payer: {
        payerId: request.payerId || 'MOCK_PAYER',
        name: 'Mock Health Plan',
      },
      patient: {
        memberId,
        firstName: request.patient?.firstName || 'Jane',
        lastName: request.patient?.lastName || 'Doe',
      },
      plans: [],
    };
  }

  if (upper.startsWith('INACTIVE')) {
    return {
      id: `mock-cov-${Date.now()}`,
      status: 'Complete',
      statusCode: '4',
      asOfDate,
      payer: {
        payerId: request.payerId || 'MOCK_PAYER',
        name: 'Mock Health Plan',
      },
      patient: {
        memberId,
        firstName: request.patient?.firstName || 'Jane',
        lastName: request.patient?.lastName || 'Doe',
      },
      plans: [
        {
          status: 'Inactive',
          statusCode: '6',
          description: 'Mock PPO Standard',
          groupNumber: 'GRP-000999',
          coverageStartDate: '2023-01-01',
          coverageEndDate: '2024-12-31',
        },
      ],
    };
  }

  return {
    id: `mock-cov-${Date.now()}`,
    status: 'Complete',
    statusCode: '4',
    asOfDate,
    payer: {
      payerId: request.payerId || 'MOCK_PAYER',
      name: 'Mock Health Plan',
    },
    patient: {
      memberId,
      firstName: request.patient?.firstName || 'Jane',
      lastName: request.patient?.lastName || 'Doe',
    },
    plans: [
      {
        status: 'Active Coverage',
        statusCode: '1',
        description: 'Mock PPO Gold',
        groupNumber: 'GRP-123456',
        planNumber: 'PLN-987654',
        coverageStartDate: '2025-01-01',
        coverageEndDate: '2027-12-31',
        benefits: [
          {
            type: '30',
            name: 'Health Benefit Plan Coverage',
            status: 'Active Coverage',
            statusCode: '1',
          },
          {
            type: '98',
            name: 'Professional (Physician) Visit - Office',
            status: 'Co-Payment',
            statusCode: 'B',
            amounts: {
              coPayment: {
                inNetwork: [{ amount: '25.00', units: 'USD' }],
              },
            },
          },
        ],
      },
    ],
  };
}

export class AvailityClient {
  constructor(availityConfig, options = {}) {
    this.config = availityConfig;
    this.http = options.httpClient || axios;
    this.authService = options.authService || new AvailityAuthService(availityConfig, this.http);
    this.sleep = options.sleep || defaultSleep;
  }

  buildCoverageFormParams(request) {
    const params = new URLSearchParams();
    params.set('payerId', request.payerId || this.config.defaultPayerId);
    params.set('memberId', request.insuranceNumber);
    params.set('serviceType', request.serviceType || this.config.defaultServiceType || '30');

    const providerNpi = request.providerNpi || this.config.defaultProviderNpi;
    if (providerNpi) params.set('providerNpi', providerNpi);
    if (request.providerFirstName) params.set('providerFirstName', request.providerFirstName);
    if (request.providerLastName) params.set('providerLastName', request.providerLastName);
    if (this.config.submitterId) params.set('submitterId', this.config.submitterId);

    const asOfDate = request.appointmentDate || new Date().toISOString().slice(0, 10);
    params.set('asOfDate', asOfDate);

    if (request.patient) {
      if (request.patient.firstName) params.set('patientFirstName', request.patient.firstName);
      if (request.patient.lastName) params.set('patientLastName', request.patient.lastName);
      if (request.patient.birthDate) params.set('patientBirthDate', request.patient.birthDate);
      if (request.patient.gender) params.set('patientGender', request.patient.gender);
    }

    return params;
  }

  async authorizedRequest(requestFn, retryOnUnauthorized = true) {
    const token = await this.authService.getAccessToken();
    try {
      return await requestFn(token);
    } catch (error) {
      if (retryOnUnauthorized && error.response?.status === 401) {
        this.authService.invalidateToken();
        const refreshedToken = await this.authService.getAccessToken(true);
        return await requestFn(refreshedToken);
      }
      throw error;
    }
  }

  async getCoverageById(coverageId) {
    if (this.config.mockMode) {
      return buildMockCoverageResponse({ insuranceNumber: coverageId });
    }

    try {
      const response = await this.authorizedRequest((token) =>
        this.http.get(`${this.config.baseUrl}/coverages/${encodeURIComponent(coverageId)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          timeout: this.config.requestTimeoutMs,
        })
      );
      return response.data;
    } catch (error) {
      const status = error.response?.status || 502;
      throw new AvailityApiError(
        `Failed to fetch Availity coverage ${coverageId} (HTTP ${status}).`,
        status,
        error.response?.data || error.message
      );
    }
  }

  async checkCoverage(request) {
    if (this.config.mockMode) {
      return buildMockCoverageResponse(request);
    }

    const params = this.buildCoverageFormParams(request);
    let response;

    try {
      response = await this.authorizedRequest((token) =>
        this.http.post(`${this.config.baseUrl}/coverages`, params.toString(), {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          timeout: this.config.requestTimeoutMs,
        })
      );
    } catch (error) {
      const status = error.response?.status || 502;
      throw new AvailityApiError(
        `Availity coverage eligibility request failed (HTTP ${status}).`,
        status,
        error.response?.data || error.message
      );
    }

    let coverageData = response.data || {};
    const statusLower = String(coverageData.status || '').toLowerCase();
    const needsPolling = response.status === 202 || PENDING_STATUSES.has(statusLower);

    if (!needsPolling) {
      return coverageData;
    }

    const coverageId = coverageData.id || extractIdFromLocation(response.headers?.location);
    if (!coverageId) {
      return coverageData;
    }

    for (let attempt = 0; attempt < this.config.pollMaxAttempts; attempt += 1) {
      await this.sleep(this.config.pollIntervalMs);
      coverageData = await this.getCoverageById(coverageId);
      const currentStatus = String(coverageData?.status || '').toLowerCase();
      if (!PENDING_STATUSES.has(currentStatus)) {
        return coverageData;
      }
    }

    return coverageData;
  }
}

function extractIdFromLocation(locationHeader) {
  if (!locationHeader || typeof locationHeader !== 'string') {
    return null;
  }
  const parts = locationHeader.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : null;
}
