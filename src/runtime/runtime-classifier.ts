import type {
  PersistenceCheckResult,
  RuntimeClassification,
  RuntimeScenario,
  SanitizedNetworkEvent
} from '../types/runtime.js';

export interface ClassificationInput {
  scenario: RuntimeScenario;
  assertions: Array<{ assertion: string; passed: boolean; detail: string }>;
  networkEvents: SanitizedNetworkEvent[];
  persistenceResult?: PersistenceCheckResult;
  consoleErrors: string[];
  executionError?: string;
  allowIntentionalMocks?: boolean;
}

export function classifyScenarioOutcome(input: ClassificationInput): {
  classification: RuntimeClassification;
  reason: string;
} {
  const {
    scenario,
    assertions,
    networkEvents,
    persistenceResult,
    consoleErrors,
    executionError,
    allowIntentionalMocks
  } = input;

  if (executionError) {
    return {
      classification: 'RUNTIME_FAIL',
      reason: `Browser scenario failed during execution: ${executionError}`
    };
  }

  if (consoleErrors.length > 0 && assertions.some((a) => !a.passed)) {
    return {
      classification: 'RUNTIME_FAIL',
      reason: `Scenario encountered ${consoleErrors.length} console/page error(s) and failed assertions.`
    };
  }

  const mockedEvents = networkEvents.filter((e) => e.backendEvidence === 'MOCKED_RESPONSE');
  const nonInterceptedSuccess = networkEvents.filter(
    (e) =>
      e.backendEvidence === 'NON_INTERCEPTED_HTTP' &&
      e.status !== null &&
      e.status < 400
  );
  const networkUnavailableEvents = networkEvents.filter(
    (e) => e.backendEvidence === 'NETWORK_UNAVAILABLE'
  );
  const httpErrorEvents = networkEvents.filter(
    (e) => e.status === null || e.status >= 400
  );

  // 1. Mocked / intercepted / service-worker response handling
  if (mockedEvents.length > 0) {
    const mechanisms = [...new Set(mockedEvents.map((e) => e.interceptionMechanism))].join(', ');
    if (allowIntentionalMocks) {
      return {
        classification: 'RUNTIME_UNVERIFIED',
        reason: `Observed MOCKED_RESPONSE (${mechanisms}). Intentional mocks do not verify real backend behavior.`
      };
    }
    return {
      classification: 'RUNTIME_FAIL',
      reason: `Observed MOCKED_RESPONSE (${mechanisms}) instead of an unmocked backend response. Note: this may reflect intentional dev mocking, but real backend execution was not verified.`
    };
  }

  // 2. FILE_UPLOAD: must observe NON_INTERCEPTED_HTTP upload request AND persistence
  if (scenario.type === 'FILE_UPLOAD') {
    const hasUploadRequest = nonInterceptedSuccess.some((e) =>
      ['POST', 'PUT', 'PATCH'].includes(e.method.toUpperCase())
    );

    if (!hasUploadRequest) {
      return {
        classification: 'RUNTIME_FAIL',
        reason:
          'File selection produced no NON_INTERCEPTED_HTTP upload request (client-only preview or incomplete upload).'
      };
    }

    if (persistenceResult && persistenceResult.persisted === false) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: persistenceResult.notes
      };
    }
  }

  // 3. Persistence scenarios: never treat localStorage/UI-only state as backend persistence
  if (
    scenario.type === 'REFRESH_PERSISTENCE' ||
    scenario.type === 'DATA_PERSISTENCE' ||
    scenario.type === 'FORM_SUBMISSION'
  ) {
    if (persistenceResult?.attempted) {
      if (persistenceResult.browserStorageOnly) {
        return {
          classification: 'RUNTIME_FAIL',
          reason: `Persistence check classified as ${persistenceResult.evidenceLevel}: ${persistenceResult.notes}`
        };
      }
      if (persistenceResult.persisted === false) {
        return {
          classification: 'RUNTIME_FAIL',
          reason: `${persistenceResult.evidenceLevel}: ${persistenceResult.notes}`
        };
      }
      if (persistenceResult.persisted === null && nonInterceptedSuccess.length === 0) {
        return {
          classification: 'RUNTIME_UNVERIFIED',
          reason:
            'Persistence could not be verified after reload and no NON_INTERCEPTED_HTTP mutation request was observed.'
        };
      }
    }

    if (scenario.metadata?.expectedApiPath && nonInterceptedSuccess.length === 0) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: `Expected NON_INTERCEPTED_HTTP request to "${scenario.metadata.expectedApiPath}" was not observed.`
      };
    }
  }

  // 4. AUTHENTICATION: must observe NON_INTERCEPTED_HTTP response with status < 400
  if (scenario.type === 'AUTHENTICATION') {
    if (networkUnavailableEvents.length > 0 || httpErrorEvents.length > 0) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: 'Authentication request returned an HTTP error or NETWORK_UNAVAILABLE.'
      };
    }
    if (nonInterceptedSuccess.length === 0) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: 'Authentication interaction did not produce a NON_INTERCEPTED_HTTP request.'
      };
    }
  }

  // 5. NAVIGATION / API_RESPONSE
  if (scenario.type === 'NAVIGATION' || scenario.type === 'API_RESPONSE') {
    const failedNavigation = assertions.some((a) => !a.passed);
    if (failedNavigation) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: assertions
          .filter((a) => !a.passed)
          .map((a) => a.detail)
          .join('; ')
      };
    }

    const apiFetches = nonInterceptedSuccess.filter((e) => e.url.includes('/api/'));
    if (scenario.type === 'API_RESPONSE' && apiFetches.length === 0) {
      return {
        classification: 'RUNTIME_FAIL',
        reason: 'Expected NON_INTERCEPTED_HTTP API fetch did not occur during page load.'
      };
    }
    if (scenario.type === 'NAVIGATION' && apiFetches.length === 0) {
      return {
        classification: 'RUNTIME_UNVERIFIED',
        reason:
          'Page rendered without errors, but no live backend data API requests were observed (BACKEND_ORIGIN_UNVERIFIED).'
      };
    }
  }

  const failed = assertions.filter((a) => !a.passed);
  if (failed.length > 0) {
    return {
      classification: 'RUNTIME_FAIL',
      reason: failed.map((a) => a.detail).join('; ')
    };
  }

  if (networkUnavailableEvents.length > 0 || httpErrorEvents.length > 0) {
    return {
      classification: 'RUNTIME_FAIL',
      reason: 'A network request failed or returned an HTTP >= 400 status during scenario execution.'
    };
  }

  const persistenceSummary = persistenceResult
    ? ` Persistence level: ${persistenceResult.evidenceLevel}.`
    : '';

  return {
    classification: 'RUNTIME_PASS',
    reason: `Scenario assertions passed using NON_INTERCEPTED_HTTP observation in this environment.${persistenceSummary} Passing does not prove universal production correctness.`
  };
}
