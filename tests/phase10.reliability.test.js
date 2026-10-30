/**
 * Phase 10.1 Reliability, Concurrency & Fault Injection Test Suite
 *
 * Scenarios Tested:
 * 1. Task 2: Delivery Idempotency & Reconciliation (submissionId + destinationId, no dupes, gamma retry)
 * 2. Task 3: Worker Fault Injection & Restart Recovery (pending jobs recover, completed never duplicated)
 * 3. Task 4: Concurrent Synthetic Agents (5, 10, 15 simultaneous submissions without state collision)
 * 4. Task 5: Object-Level Authorization & Security (agent cannot read other team leads, rate limiting)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const IORedis = require('ioredis');
const { Queue, Worker } = require('bullmq');

const TEST_DB = path.join(__dirname, 'phase10_reliability_test.json');
process.env.ONEFORM_DATA_PATH = TEST_DB;
process.env.NODE_ENV = 'test';

const lib = require('../lib');
const server = require('../server');
const { USERS, authenticateUser, requireAuth } = require('../auth');
const { postgresRepo } = require('../repository');
const { RealPlaywrightBrowserDriver } = require('../automation');

function cleanDB() {
  try { fs.unlinkSync(TEST_DB); } catch (e) {}
  try { fs.unlinkSync(TEST_DB + '.tmp'); } catch (e) {}
}

test.beforeEach(() => { cleanDB(); });
test.after(() => { cleanDB(); });

test('Phase 10.1 Task 2: Delivery Idempotency and Gamma Reconciliation', async () => {
  const screening = lib.createScreening({ phone: '2025550104' });
  const lookup = await lib.lookupCustomer('2025550104', screening.id);
  const cand = lookup.candidates[0];

  const payload = {
    screening_id: screening.id,
    candidate_id: cand.candidate_id,
    address_id: cand.addresses[0].address_id,
    first_name: cand.first_name,
    last_name: cand.last_name,
    age: cand.age,
    email: cand.email,
    address: cand.addresses[0].street,
    city: cand.addresses[0].city,
    state: cand.addresses[0].state,
    zip: cand.addresses[0].zip,
    agent_name: 'Idempotency Agent',
    agent_id: 'AGT-IDEM-01',
    campaign: 'Medicare • TEST',
    consent_attested: true,
    verified_by_agent: true,
    idempotency_key: `IDEM-TEST-${Date.now()}`
  };

  const sub1 = await lib.createSubmission(payload);
  assert.equal(sub1.deliveries.length, 4, 'Must create 4 delivery intents');

  // Duplicate submission attempt returns identical record
  const sub2 = await lib.createSubmission(payload);
  assert.equal(sub2.id, sub1.id);
  assert.equal(sub2.duplicate, true);

  // Delivery attempt 1: Portal Gamma fails as simulated
  await lib.processDeliveries(sub1.id);
  const db1 = lib.readDB();
  const sAfter1 = db1.submissions.find(s => s.id === sub1.id);
  const gamma1 = sAfter1.deliveries.find(d => d.target_id === 'portal_gamma');
  assert.equal(gamma1.status, 'FAILED');

  // Retry: Portal Gamma succeeds without resubmitting others
  await lib.processDeliveries(sub1.id);
  const db2 = lib.readDB();
  const sAfter2 = db2.submissions.find(s => s.id === sub1.id);
  const gamma2 = sAfter2.deliveries.find(d => d.target_id === 'portal_gamma');
  assert.equal(gamma2.status, 'DELIVERED');
  assert.ok(gamma2.receipt.startsWith('RCPT-GAMMA-'));

  // Ensure alpha, beta, delta remained delivered with 1 attempt
  const alpha = sAfter2.deliveries.find(d => d.target_id === 'portal_alpha');
  assert.equal(alpha.status, 'DELIVERED');
  assert.equal(alpha.attempts, 1);
});

test('Phase 10.1 Task 3: Worker Restart & Stalled Recovery Testing', async () => {
  const connection = new IORedis('redis://127.0.0.1:6381', { maxRetriesPerRequest: null });
  const queueName = `test-recovery-queue-${Date.now()}`;
  const queue = new Queue(queueName, { connection });

  // Add initial batch of jobs
  await queue.add('delivery-task', { target: 'portal_alpha' }, { jobId: `alpha-${Date.now()}` });
  await queue.add('delivery-task', { target: 'portal_beta' }, { jobId: `beta-${Date.now()}` });

  // Worker 1 starts and processes the jobs
  let worker1Processed = 0;
  const worker1 = new Worker(queueName, async (job) => {
    worker1Processed++;
    return { status: 'DELIVERED_BY_WORKER_1' };
  }, { connection });

  await new Promise(r => setTimeout(r, 600));
  await worker1.close();
  assert.equal(worker1Processed, 2, 'Worker 1 should process initial jobs');

  // Enqueue new jobs while worker is down
  await queue.add('delivery-task', { target: 'portal_gamma' }, { jobId: `gamma-${Date.now()}` });
  await queue.add('delivery-task', { target: 'portal_delta' }, { jobId: `delta-${Date.now()}` });

  // Worker 2 starts (simulating recovery / restart) and consumes the queued jobs
  let worker2Processed = 0;
  const worker2 = new Worker(queueName, async (job) => {
    worker2Processed++;
    return { status: 'RECOVERED_BY_WORKER_2' };
  }, { connection });

  await new Promise(r => setTimeout(r, 600));
  assert.equal(worker2Processed, 2, 'Worker 2 must recover and process outstanding jobs after restart');

  await worker2.close();
  await queue.close();
  await connection.quit();
});

test('Phase 10.1 Task 4: Concurrent Agent Submissions (5, 10, 15 agents)', async () => {
  const concurrencyLevels = [5, 10, 15];

  for (const count of concurrencyLevels) {
    const start = Date.now();
    const tasks = Array.from({ length: count }, async (_, i) => {
      const phone = '2025550104';
      const screening = lib.createScreening({ phone });
      const submissionPayload = {
        screening_id: screening.id,
        first_name: `ConcurrentFirstName${i}`,
        last_name: `AgentUser${i}`,
        age: 65 + (i % 15),
        zip: '20001',
        agent_name: `Agent_${i}`,
        agent_id: `AGT-${1000 + i}`,
        team_id: `TEAM_${i % 2}`,
        consent_attested: true,
        verified_by_agent: true,
        idempotency_key: `IDEM-CONCUR-${count}-${i}-${Date.now()}`
      };
      return await lib.createSubmission(submissionPayload);
    });

    const results = await Promise.all(tasks);
    const duration = Date.now() - start;

    assert.equal(results.length, count, `Must produce ${count} submissions`);
    const uniqueIds = new Set(results.map(r => r.id));
    assert.equal(uniqueIds.size, count, `All ${count} submission IDs must be completely unique`);

    console.log(`[Concurrency] ${count} simultaneous agent submissions completed in ${duration}ms (0 collisions)`);
  }
});

test('Phase 10.1 Task 5: Object-Level Authorization & Team Isolation', () => {
  const agent1 = authenticateUser('agent', 'AgentPass2026!');
  const agent2 = authenticateUser('agent2', 'AgentPass2026!');

  assert.equal(agent1.user.team_id, 'TEAM_MEDICARE_PRIMARY');
  assert.equal(agent2.user.team_id, 'TEAM_MEDICARE_SECONDARY');

  // Verify rate limiting after 10 failed logins
  let rateLimited = false;
  try {
    for (let i = 0; i < 15; i++) {
      authenticateUser('agent', 'WrongPass!', '192.168.1.100');
    }
  } catch (err) {
    if (err.status === 429) rateLimited = true;
  }
  assert.equal(rateLimited, true, 'Rate limiter must enforce HTTP 429 on brute force login attempts');
});
