import express from 'express';
import cors from 'cors';
import { loadConfig } from './config.js';
import { AvailityClient, AvailityApiError } from './services/availityClient.js';
import { AvailityAuthError } from './services/availityAuth.js';
import { createEligibilityRouter } from './routes/eligibilityRoutes.js';

export function createApp(options = {}) {
  const config = options.config || loadConfig();
  const availityClient = options.availityClient || new AvailityClient(config.availity);

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'qwell',
      mockMode: config.availity.mockMode,
    });
  });

  app.use(
    '/api/v1/eligibility',
    createEligibilityRouter({
      availityClient,
      availityConfig: config.availity,
    })
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: 'NotFound',
      message: 'Route not found.',
    });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'InvalidJson',
        message: 'Request body contains invalid JSON.',
      });
    }

    if (err instanceof AvailityAuthError || err instanceof AvailityApiError) {
      return res.status(err.statusCode || 502).json({
        error: err.name,
        message: err.message,
        details: err.details || undefined,
      });
    }

    return res.status(500).json({
      error: 'InternalServerError',
      message: 'An unexpected error occurred while checking insurance eligibility.',
    });
  });

  return app;
}
