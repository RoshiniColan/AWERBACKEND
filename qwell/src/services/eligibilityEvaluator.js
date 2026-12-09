const ACTIVE_STATUS_CODES = new Set(['1', '2', '3', '4']);
const PENDING_STATUSES = new Set(['in progress', 'pending', 'queued', 'submitted']);

function isDateWithinRange(checkDateStr, startDateStr, endDateStr) {
  if (!checkDateStr) return true;
  const checkTime = Date.parse(checkDateStr);
  if (Number.isNaN(checkTime)) return true;

  if (startDateStr) {
    const startTime = Date.parse(startDateStr);
    if (!Number.isNaN(startTime) && checkTime < startTime) {
      return false;
    }
  }

  if (endDateStr) {
    const endTime = Date.parse(endDateStr);
    if (!Number.isNaN(endTime) && checkTime > endTime) {
      return false;
    }
  }

  return true;
}

function isPlanActive(plan) {
  if (!plan || typeof plan !== 'object') return false;
  if (plan.statusCode && ACTIVE_STATUS_CODES.has(String(plan.statusCode).trim())) {
    return true;
  }
  const statusText = String(plan.status || '').toLowerCase();
  if (statusText.includes('inactive') || statusText.includes('terminated')) {
    return false;
  }
  return statusText.includes('active');
}

function extractCoverageSummary(coverageData, primaryPlan) {
  return {
    payerId: coverageData?.payer?.payerId || null,
    payerName: coverageData?.payer?.name || null,
    memberId: coverageData?.patient?.memberId || coverageData?.subscriber?.memberId || null,
    planName: primaryPlan?.description || primaryPlan?.planName || null,
    planNumber: primaryPlan?.planNumber || null,
    groupNumber: primaryPlan?.groupNumber || null,
    planStatus: primaryPlan?.status || null,
    planStatusCode: primaryPlan?.statusCode || null,
    coverageStartDate:
      primaryPlan?.coverageStartDate || primaryPlan?.eligibilityStartDate || null,
    coverageEndDate:
      primaryPlan?.coverageEndDate || primaryPlan?.eligibilityEndDate || null,
    availityStatus: coverageData?.status || null,
  };
}

export function evaluateEligibility(coverageData, options = {}) {
  const insuranceNumber =
    options.insuranceNumber ||
    coverageData?.patient?.memberId ||
    coverageData?.subscriber?.memberId ||
    null;
  const appointmentDate =
    options.appointmentDate || coverageData?.asOfDate || new Date().toISOString().slice(0, 10);
  const availityCoverageId = coverageData?.id || null;
  const checkedAt = new Date().toISOString();

  const validationMessages = Array.isArray(coverageData?.validationMessages)
    ? coverageData.validationMessages
    : [];

  if (validationMessages.length > 0) {
    const firstMsg = validationMessages[0]?.errorMessage || 'Insurance validation failed.';
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'INELIGIBLE',
      reason: firstMsg,
      insuranceNumber,
      availityCoverageId,
      validationMessages,
      coverage: extractCoverageSummary(coverageData, null),
      checkedAt,
    };
  }

  const overallStatus = String(coverageData?.status || '').toLowerCase();
  if (PENDING_STATUSES.has(overallStatus)) {
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'PENDING',
      reason: 'Availity eligibility check is still in progress. Retry with the coverage ID.',
      insuranceNumber,
      availityCoverageId,
      coverage: extractCoverageSummary(coverageData, null),
      checkedAt,
    };
  }

  if (overallStatus.includes('error') || overallStatus.includes('rejected')) {
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'ERROR',
      reason: `Availity returned status "${coverageData?.status}". Insurance cannot be verified for billing.`,
      insuranceNumber,
      availityCoverageId,
      coverage: extractCoverageSummary(coverageData, null),
      checkedAt,
    };
  }

  const plans = Array.isArray(coverageData?.plans) ? coverageData.plans : [];
  if (plans.length === 0) {
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'INELIGIBLE',
      reason: 'No insurance plans were returned for this insurance number.',
      insuranceNumber,
      availityCoverageId,
      coverage: extractCoverageSummary(coverageData, null),
      checkedAt,
    };
  }

  const activePlans = plans.filter(isPlanActive);
  if (activePlans.length === 0) {
    const firstPlan = plans[0];
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'INELIGIBLE',
      reason: `Insurance plan is not active (status: ${firstPlan?.status || 'Unknown'}).`,
      insuranceNumber,
      availityCoverageId,
      coverage: extractCoverageSummary(coverageData, firstPlan),
      checkedAt,
    };
  }

  const validActivePlan = activePlans.find((plan) =>
    isDateWithinRange(
      appointmentDate,
      plan.coverageStartDate || plan.eligibilityStartDate,
      plan.coverageEndDate || plan.eligibilityEndDate
    )
  );

  if (!validActivePlan) {
    const firstActive = activePlans[0];
    return {
      eligibleForBilling: false,
      canBookAppointment: false,
      status: 'INELIGIBLE',
      reason: `Insurance coverage is not valid for the appointment date (${appointmentDate}).`,
      insuranceNumber,
      availityCoverageId,
      coverage: extractCoverageSummary(coverageData, firstActive),
      checkedAt,
    };
  }

  return {
    eligibleForBilling: true,
    canBookAppointment: true,
    status: 'ELIGIBLE',
    reason: 'Active insurance coverage verified for billing.',
    insuranceNumber,
    availityCoverageId,
    coverage: extractCoverageSummary(coverageData, validActivePlan),
    checkedAt,
  };
}
