// Provider interfaces and factory configuration
// Designed to keep mock implementations isolated and API-ready for real production adapters.

class ComplianceProvider {
  /**
   * @param {string} phone
   * @returns {Promise<{result: 'CLEARED'|'BLOCKED'|'REVIEW_REQUIRED', flags: object, reason: string, provider: string}>}
   */
  async screen(phone) {
    throw new Error('ComplianceProvider.screen() must be implemented');
  }
}

class CustomerLookupProvider {
  /**
   * @param {string} phone
   * @param {object} screeningContext
   * @returns {Promise<{found: boolean, candidates: Array<object>, count: number, customer?: object, error?: string, is_partial?: boolean}>}
   */
  async lookup(phone, screeningContext) {
    throw new Error('CustomerLookupProvider.lookup() must be implemented');
  }
}

class DestinationProvider {
  /**
   * @param {string} targetId
   * @param {object} canonicalLead
   * @param {number} attempt
   * @returns {Promise<{status: 'DELIVERED'|'FAILED', receipt?: string, error?: string, mapped_data?: object}>}
   */
  async deliver(targetId, canonicalLead, attempt) {
    throw new Error('DestinationProvider.deliver() must be implemented');
  }
}

class ConsentProvider {
  /**
   * @param {object} leadInput
   * @returns {Promise<{attested: boolean, method: string, timestamp: string, verified: boolean}>}
   */
  async verify(leadInput) {
    throw new Error('ConsentProvider.verify() must be implemented');
  }
}

class QAProvider {
  /**
   * @param {object} submission
   * @param {object} screening
   * @returns {Promise<object>}
   */
  async createCase(submission, screening) {
    throw new Error('QAProvider.createCase() must be implemented');
  }
}

// Current provider configuration (Default: MOCK)
const PROVIDER_MODE = process.env.ONEFORM_PROVIDER_MODE || 'MOCK';

module.exports = {
  ComplianceProvider,
  CustomerLookupProvider,
  DestinationProvider,
  ConsentProvider,
  QAProvider,
  PROVIDER_MODE
};
