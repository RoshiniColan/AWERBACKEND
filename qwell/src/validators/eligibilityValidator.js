const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const NPI_REGEX = /^\d{10}$/;

export function validateEligibilityRequest(body, availityConfig = {}) {
  const errors = [];

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      valid: false,
      errors: ['Request body must be a JSON object.'],
    };
  }

  const rawInsuranceNumber = body.insuranceNumber ?? body.memberId;
  const insuranceNumber =
    typeof rawInsuranceNumber === 'string' ? rawInsuranceNumber.trim() : '';

  if (!insuranceNumber) {
    errors.push('insuranceNumber (or memberId) is required and must be a non-empty string.');
  }

  const payerId =
    typeof body.payerId === 'string' && body.payerId.trim()
      ? body.payerId.trim()
      : availityConfig.defaultPayerId || '';

  if (!payerId && !availityConfig.mockMode) {
    errors.push(
      'payerId is required (provide it in the request body or set AVAILITY_DEFAULT_PAYER_ID).'
    );
  }

  const providerNpi =
    typeof body.providerNpi === 'string' && body.providerNpi.trim()
      ? body.providerNpi.trim()
      : availityConfig.defaultProviderNpi || '';

  if (providerNpi && !NPI_REGEX.test(providerNpi)) {
    errors.push('providerNpi must be a 10-digit National Provider Identifier (NPI).');
  }

  const appointmentDate =
    typeof body.appointmentDate === 'string' && body.appointmentDate.trim()
      ? body.appointmentDate.trim()
      : undefined;

  if (appointmentDate && !ISO_DATE_REGEX.test(appointmentDate)) {
    errors.push('appointmentDate must be formatted as YYYY-MM-DD.');
  }

  const patient = body.patient && typeof body.patient === 'object' ? body.patient : undefined;
  if (patient?.birthDate && !ISO_DATE_REGEX.test(String(patient.birthDate).trim())) {
    errors.push('patient.birthDate must be formatted as YYYY-MM-DD.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    data: {
      insuranceNumber,
      payerId: payerId || 'MOCK_PAYER',
      providerNpi: providerNpi || undefined,
      providerFirstName:
        typeof body.providerFirstName === 'string' ? body.providerFirstName.trim() : undefined,
      providerLastName:
        typeof body.providerLastName === 'string' ? body.providerLastName.trim() : undefined,
      appointmentDate,
      serviceType:
        typeof body.serviceType === 'string' && body.serviceType.trim()
          ? body.serviceType.trim()
          : availityConfig.defaultServiceType || '30',
      patient: patient
        ? {
            firstName:
              typeof patient.firstName === 'string' ? patient.firstName.trim() : undefined,
            lastName:
              typeof patient.lastName === 'string' ? patient.lastName.trim() : undefined,
            birthDate:
              typeof patient.birthDate === 'string' ? patient.birthDate.trim() : undefined,
            gender: typeof patient.gender === 'string' ? patient.gender.trim() : undefined,
          }
        : undefined,
    },
  };
}
