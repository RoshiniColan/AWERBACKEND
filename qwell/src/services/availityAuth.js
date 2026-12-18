import axios from 'axios';

const EXPIRY_BUFFER_MS = 60 * 1000;

export class AvailityAuthError extends Error {
  constructor(message, statusCode = 502, details = null) {
    super(message);
    this.name = 'AvailityAuthError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class AvailityAuthService {
  constructor(availityConfig, httpClient = axios) {
    this.config = availityConfig;
    this.http = httpClient;
    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  invalidateToken() {
    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  async getAccessToken(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.cachedToken && now < this.tokenExpiresAt - EXPIRY_BUFFER_MS) {
      return this.cachedToken;
    }

    if (!this.config.clientId || !this.config.clientSecret) {
      throw new AvailityAuthError(
        'Availity credentials are not configured. Set AVAILITY_CLIENT_ID and AVAILITY_CLIENT_SECRET.',
        500
      );
    }

    const params = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      scope: this.config.scope || 'healthcare-hipaa-transactions healthcare-hipaa-transactions-demo',
    });

    try {
      const response = await this.http.post(this.config.tokenUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        timeout: this.config.requestTimeoutMs,
      });

      const { access_token: accessToken, expires_in: expiresIn } = response.data || {};
      if (!accessToken) {
        throw new AvailityAuthError('Availity token response did not include an access_token.', 502);
      }

      const ttlSeconds = Number(expiresIn) > 0 ? Number(expiresIn) : 300;
      this.cachedToken = accessToken;
      this.tokenExpiresAt = Date.now() + ttlSeconds * 1000;

      return this.cachedToken;
    } catch (error) {
      if (error instanceof AvailityAuthError) {
        throw error;
      }
      const status = error.response?.status || 502;
      const details = error.response?.data || error.message;
      throw new AvailityAuthError(
        `Failed to obtain Availity OAuth access token (HTTP ${status}).`,
        status >= 400 && status < 500 ? 502 : status,
        details
      );
    }
  }
}
