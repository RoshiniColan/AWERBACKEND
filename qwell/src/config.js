import dotenv from 'dotenv';

dotenv.config();

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 3000,
    nodeEnv: env.NODE_ENV || 'development',
    availity: {
      clientId: env.AVAILITY_CLIENT_ID || '',
      clientSecret: env.AVAILITY_CLIENT_SECRET || '',
      scope: env.AVAILITY_SCOPE || 'healthcare-hipaa-transactions healthcare-hipaa-transactions-demo',
      baseUrl: (env.AVAILITY_BASE_URL || 'https://api.availity.com/availity/v1').replace(/\/+$/, ''),
      tokenUrl: env.AVAILITY_TOKEN_URL || 'https://api.availity.com/availity/v1/token',
      defaultPayerId: env.AVAILITY_DEFAULT_PAYER_ID || '',
      defaultProviderNpi: env.AVAILITY_DEFAULT_PROVIDER_NPI || '',
      submitterId: env.AVAILITY_SUBMITTER_ID || '',
      defaultServiceType: env.AVAILITY_DEFAULT_SERVICE_TYPE || '30',
      pollIntervalMs: Number(env.AVAILITY_POLL_INTERVAL_MS) || 1000,
      pollMaxAttempts: Number(env.AVAILITY_POLL_MAX_ATTEMPTS) || 10,
      requestTimeoutMs: Number(env.AVAILITY_REQUEST_TIMEOUT_MS) || 15000,
      mockMode: String(env.AVAILITY_MOCK_MODE).toLowerCase() === 'true',
    },
  };
}
