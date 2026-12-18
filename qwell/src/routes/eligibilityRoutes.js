import { Router } from 'express';
import { validateEligibilityRequest } from '../validators/eligibilityValidator.js';
import { evaluateEligibility } from '../services/eligibilityEvaluator.js';

export function createEligibilityRouter({ availityClient, availityConfig }) {
  const router = Router();

  router.post('/check', async (req, res, next) => {
    try {
      const validation = validateEligibilityRequest(req.body, availityConfig);
      if (!validation.valid) {
        return res.status(400).json({
          error: 'ValidationError',
          message: 'Invalid eligibility check request.',
          details: validation.errors,
        });
      }

      const requestData = validation.data;
      const coverageData = await availityClient.checkCoverage(requestData);
      const result = evaluateEligibility(coverageData, {
        insuranceNumber: requestData.insuranceNumber,
        appointmentDate: requestData.appointmentDate,
      });

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/:coverageId', async (req, res, next) => {
    try {
      const coverageId = String(req.params.coverageId || '').trim();
      if (!coverageId) {
        return res.status(400).json({
          error: 'ValidationError',
          message: 'coverageId path parameter is required.',
        });
      }

      const coverageData = await availityClient.getCoverageById(coverageId);
      const result = evaluateEligibility(coverageData);

      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
