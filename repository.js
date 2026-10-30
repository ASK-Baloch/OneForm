const { execFileSync } = require('node:child_process');

class PostgresRepository {
  constructor(options = {}) {
    this.container = options.container || 'oneform-postgres';
    this.user = options.user || 'oneform_user';
    this.database = options.database || 'oneform_production';
  }

  isAvailable() {
    try {
      const res = execFileSync('docker', ['exec', this.container, 'pg_isready', '-U', this.user, '-d', this.database], { encoding: 'utf8', stdio: 'pipe' });
      return res.includes('accepting connections');
    } catch (e) {
      return false;
    }
  }

  query(sql, params = []) {
    let formattedSql = sql;
    params.forEach((param, i) => {
      let val = param;
      if (typeof param === 'object' && param !== null) {
        val = `'${JSON.stringify(param).replace(/'/g, "''")}'::jsonb`;
      } else if (typeof param === 'string') {
        val = `'${param.replace(/'/g, "''")}'`;
      } else if (param === null || param === undefined) {
        val = 'NULL';
      } else if (typeof param === 'boolean') {
        val = param ? 'TRUE' : 'FALSE';
      }
      formattedSql = formattedSql.replace(`$${i + 1}`, val);
    });

    const output = execFileSync('docker', ['exec', this.container, 'psql', '-U', this.user, '-d', this.database, '-t', '-A', '-F|', '-c', formattedSql], { encoding: 'utf8' }).trim();
    if (!output) return [];
    return output.split('\n').filter(Boolean).map(row => row.split('|'));
  }

  async saveScreening(screening) {
    if (!this.isAvailable()) return null;
    const sql = `
      INSERT INTO compliance_checks (id, screening_id, phone, phone_masked, dnc_status, litigator_status, risk_score, result, reason, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (screening_id) DO UPDATE SET
        result = EXCLUDED.result,
        expires_at = EXCLUDED.expires_at;
    `;
    this.query(sql, [
      screening.id,
      screening.id,
      screening.phone,
      screening.phone_masked,
      screening.flags?.dnc || 'NO_MATCH',
      screening.flags?.litigator || 'NO_MATCH',
      screening.risk_score || 0,
      screening.result,
      screening.reason || '',
      screening.expires_at || new Date().toISOString()
    ]);
    return screening;
  }

  async saveSubmission(submission, screening) {
    if (!this.isAvailable()) return null;
    await this.saveScreening(screening);

    const subSql = `
      INSERT INTO submissions (
        id, lead_id, idempotency_key, screening_id, candidate_id, address_id,
        first_name, last_name, age, phone_masked, email, address, city, state, zip,
        agent_name, agent_id, campaign, consent_attested, verified_by_agent,
        verification_status, verified_at, is_mixed_source, field_selections,
        manual_corrections, customer_payload
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26
      ) ON CONFLICT (idempotency_key) DO UPDATE SET updated_at = NOW();
    `;

    this.query(subSql, [
      submission.id,
      submission.id,
      submission.idempotency_key,
      screening.id,
      submission.candidate_id || null,
      submission.address_id || null,
      submission.first_name,
      submission.last_name,
      submission.age || null,
      submission.phone_masked,
      submission.email || '',
      submission.address || '',
      submission.city || '',
      submission.state || '',
      submission.zip,
      submission.agent_name,
      submission.agent_id,
      submission.campaign || 'Medicare • DEMO',
      submission.consent_attested !== false,
      Boolean(submission.verified_by_agent),
      submission.verified_by_agent ? 'VERIFIED' : 'SELECTION_IN_PROGRESS',
      submission.verified_at || new Date().toISOString(),
      Boolean(submission.is_mixed_source),
      submission.field_selections || [],
      submission.manual_corrections || {},
      submission.canonical?.customer || {}
    ]);

    if (Array.isArray(submission.deliveries)) {
      for (const d of submission.deliveries) {
        const jobSql = `
          INSERT INTO delivery_jobs (id, submission_id, destination_id, status, attempts)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (submission_id, destination_id) DO NOTHING;
        `;
        this.query(jobSql, [`DJ-${submission.id}-${d.target_id}`, submission.id, d.target_id, d.status || 'QUEUED', d.attempts || 0]);
      }
    }

    const outboxSql = `
      INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, payload)
      VALUES ($1, $2, $3, $4, $5);
    `;
    this.query(outboxSql, [
      `OUT-${Date.now()}-${submission.id.slice(-4)}`,
      'SUBMISSION',
      submission.id,
      'LEAD_SUBMITTED',
      { submissionId: submission.id, leadId: submission.id }
    ]);

    return submission;
  }

  async updateDeliveryReceipt(submissionId, destinationId, receipt, status = 'DELIVERED') {
    if (!this.isAvailable()) return null;
    const sql = `
      UPDATE delivery_jobs
      SET receipt = $1, status = $2, delivered_at = NOW(), updated_at = NOW()
      WHERE submission_id = $3 AND destination_id = $4;
    `;
    this.query(sql, [receipt, status, submissionId, destinationId]);
    return true;
  }

  async saveQACase(qaCase) {
    if (!this.isAvailable()) return null;
    const sql = `
      INSERT INTO qa_cases (id, case_id, submission_id, status, provenance_breakdown)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (case_id) DO UPDATE SET
        status = EXCLUDED.status,
        updated_at = NOW();
    `;
    this.query(sql, [
      qaCase.id,
      qaCase.id,
      qaCase.submission_id,
      qaCase.status || 'PENDING',
      qaCase.verification || {}
    ]);
    return qaCase;
  }

  async getSubmission(leadId) {
    if (!this.isAvailable()) return null;
    const rows = this.query(`SELECT id, lead_id, first_name, last_name, phone_masked, zip, is_mixed_source FROM submissions WHERE lead_id = $1 LIMIT 1;`, [leadId]);
    if (!rows.length) return null;
    const [id, lead_id, first_name, last_name, phone_masked, zip, is_mixed] = rows[0];
    return { id, lead_id, first_name, last_name, phone_masked, zip, is_mixed_source: is_mixed === 't' };
  }
}

const postgresRepo = new PostgresRepository();

module.exports = {
  PostgresRepository,
  postgresRepo
};

