/**
 * Canonical Lead Schema & Portal Adapters
 *
 * Defines the shared canonical format and individual field-mapping transformers
 * for each of the four local clone portals:
 * - portal_alpha: SmartBrains Portal (/demo/portal-alpha)
 * - portal_beta: Partner Intake Portal (/demo/portal-beta)
 * - portal_gamma: Sales Registry Portal (/demo/portal-gamma)
 * - portal_delta: Compliance Archive Portal (/demo/portal-delta)
 */

function toCanonicalLead(input, screening) {
  return {
    canonical_version: '1.0',
    lead_id: input.id || null,
    screening_id: screening.id,
    phone: screening.phone,
    phone_masked: screening.phone_masked,
    candidate_id: input.candidate_id || null,
    address_id: input.address_id || null,
    verification: {
      verified_by_agent: Boolean(input.verified_by_agent),
      verified_at: input.verified_at || new Date().toISOString(),
      agent_identity: String(input.agent_name || '').trim(),
      manual_corrections: input.manual_corrections || {},
      field_origins: input.field_origins || {}
    },
    customer: {
      first_name: String(input.first_name || '').trim(),
      last_name: String(input.last_name || '').trim(),
      full_name: `${String(input.first_name || '').trim()} ${String(input.last_name || '').trim()}`.trim(),
      age: input.age !== undefined && input.age !== '' ? Number(input.age) : null,
      email: String(input.email || '').trim(),
      address: String(input.address || '').trim(),
      city: String(input.city || '').trim(),
      state: String(input.state || '').trim(),
      zip: String(input.zip || '').trim()
    },
    agent: {
      agent_name: String(input.agent_name || '').trim(),
      agent_id: String(input.agent_id || '').trim()
    },
    campaign: {
      name: String(input.campaign || 'Medicare • DEMO').trim(),
      call_reference: String(input.call_reference || '').trim(),
      transfer_line: String(input.transfer_line || 'General Intake').trim()
    },
    compliance: {
      screening_id: screening.id,
      screening_result: screening.result,
      provider: screening.provider,
      flags: screening.flags,
      checked_at: screening.checked_at,
      consent_attested: Boolean(input.consent_attested)
    },
    metadata: {
      environment: 'DEMO ONLY',
      created_at: new Date().toISOString()
    }
  };
}

/**
 * Adapter 1: SmartBrains Portal (Alpha)
 * Field style: snake_case, flattened contact and producer info
 */
function mapToPortalAlpha(canonical) {
  return {
    portal_id: 'portal_alpha',
    portal_name: 'SmartBrains Portal',
    portal_route: '/demo/portal-alpha',
    payload: {
      sb_lead_id: canonical.lead_id,
      applicant_first_name: canonical.customer.first_name,
      applicant_last_name: canonical.customer.last_name,
      applicant_phone_masked: canonical.phone_masked,
      applicant_email: canonical.customer.email,
      residential_address: canonical.customer.address,
      residential_city: canonical.customer.city,
      residential_state: canonical.customer.state,
      residential_zip: canonical.customer.zip,
      producer_name: canonical.agent.agent_name,
      producer_npr_id: canonical.agent.agent_id,
      marketing_campaign: canonical.campaign.name,
      telephony_session_ref: canonical.campaign.call_reference,
      pre_screen_ref: canonical.compliance.screening_id,
      compliance_status: canonical.compliance.screening_result
    }
  };
}

/**
 * Adapter 2: Partner Intake Portal (Beta)
 * Field style: camelCase, nested customer and broker nodes
 */
function mapToPortalBeta(canonical) {
  return {
    portal_id: 'portal_beta',
    portal_name: 'Partner Intake',
    portal_route: '/demo/portal-beta',
    payload: {
      partnerTrackingId: canonical.lead_id,
      consumer: {
        givenName: canonical.customer.first_name,
        familyName: canonical.customer.last_name,
        contactEmail: canonical.customer.email,
        phoneMasked: canonical.phone_masked,
        postalLocation: {
          street: canonical.customer.address,
          city: canonical.customer.city,
          stateCode: canonical.customer.state,
          postalCode: canonical.customer.zip
        }
      },
      brokerAffiliation: {
        representativeName: canonical.agent.agent_name,
        representativeId: canonical.agent.agent_id
      },
      sourceCampaign: canonical.campaign.name,
      inboundTransferLine: canonical.campaign.transfer_line,
      screeningToken: canonical.compliance.screening_id
    }
  };
}

/**
 * Adapter 3: Sales Registry Portal (Gamma)
 * Field style: uppercase keys, sales pipeline nomenclature
 */
function mapToPortalGamma(canonical) {
  return {
    portal_id: 'portal_gamma',
    portal_name: 'Sales Registry',
    portal_route: '/demo/portal-gamma',
    payload: {
      SALES_OPP_ID: canonical.lead_id,
      PROSPECT_FULL_NAME: canonical.customer.full_name,
      PROSPECT_FIRST: canonical.customer.first_name,
      PROSPECT_LAST: canonical.customer.last_name,
      PROSPECT_PHONE: canonical.phone_masked,
      PROSPECT_EMAIL: canonical.customer.email,
      LOCATION_STREET: canonical.customer.address,
      LOCATION_CITY: canonical.customer.city,
      LOCATION_STATE: canonical.customer.state,
      LOCATION_ZIP: canonical.customer.zip,
      ASSIGNED_REP_NAME: canonical.agent.agent_name,
      ASSIGNED_REP_CODE: canonical.agent.agent_id,
      PROGRAM_NAME: canonical.campaign.name,
      CALL_REF_ID: canonical.campaign.call_reference,
      MOCK_DNC_CLEARANCE: canonical.compliance.screening_result === 'CLEARED' ? 'VERIFIED_MOCK' : 'UNVERIFIED'
    }
  };
}

/**
 * Adapter 4: Compliance Archive Portal (Delta)
 * Field style: enterprise compliance & evidentiary archive format
 */
function mapToPortalDelta(canonical) {
  return {
    portal_id: 'portal_delta',
    portal_name: 'Compliance Archive',
    portal_route: '/demo/portal-delta',
    payload: {
      archive_record_id: `ARC-${canonical.lead_id}`,
      original_lead_ref: canonical.lead_id,
      subject_identity: {
        first_name: canonical.customer.first_name,
        last_name: canonical.customer.last_name,
        masked_ani: canonical.phone_masked,
        email_hash_or_val: canonical.customer.email || 'N/A',
        jurisdiction_zip: canonical.customer.zip,
        jurisdiction_state: canonical.customer.state
      },
      intake_officer: {
        name: canonical.agent.agent_name,
        identifier: canonical.agent.agent_id
      },
      evidentiary_audit: {
        dnc_screening_id: canonical.compliance.screening_id,
        dnc_mock_result: canonical.compliance.screening_result,
        dnc_mock_provider: canonical.compliance.provider,
        dnc_checked_timestamp: canonical.compliance.checked_at,
        dnc_flags: canonical.compliance.flags,
        attestation_confirmed: canonical.compliance.consent_attested
      },
      archived_at: (canonical.metadata && canonical.metadata.created_at) || (canonical.meta && canonical.meta.created_at) || new Date().toISOString()
    }
  };
}

const ADAPTERS = {
  portal_alpha: mapToPortalAlpha,
  portal_beta: mapToPortalBeta,
  portal_gamma: mapToPortalGamma,
  portal_delta: mapToPortalDelta
};

function mapToDestination(targetId, canonicalLead) {
  const adapter = ADAPTERS[targetId];
  if (!adapter) throw new Error(`Unknown destination target: ${targetId}`);
  return adapter(canonicalLead);
}

module.exports = {
  toCanonicalLead,
  mapToPortalAlpha,
  mapToPortalBeta,
  mapToPortalGamma,
  mapToPortalDelta,
  mapToDestination,
  ADAPTERS
};
