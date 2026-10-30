/**
 * Asynchronous Background Delivery Worker & Outbox Processor
 *
 * Implements:
 * - Queue-based delivery distribution to 4 local clone portals
 * - BullMQ queue processing backed by Redis
 * - Exponential backoff retry handling
 * - Persistent receipt logging
 * - Graceful fallback to outbox scanning when BullMQ is not connected
 */

const { Worker, Queue } = require('bullmq');
const IORedis = require('ioredis');
const { processDeliveries, readDB, writeDB } = require('./lib');

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6381';
const QUEUE_NAME = 'oneform-deliveries';

let deliveryQueue = null;
let deliveryWorker = null;
let redisConnection = null;

function getRedisConnection() {
  if (!redisConnection) {
    try {
      redisConnection = new IORedis(REDIS_URL, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        retryStrategy(times) {
          if (times > 3) return null;
          return Math.min(times * 100, 1000);
        }
      });
      redisConnection.on('error', (err) => {
        // Suppress unhandled crash if Redis is unavailable
      });
    } catch (e) {
      redisConnection = null;
    }
  }
  return redisConnection;
}

function getDeliveryQueue() {
  if (!deliveryQueue) {
    const conn = getRedisConnection();
    if (conn) {
      deliveryQueue = new Queue(QUEUE_NAME, {
        connection: conn,
        defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 1000
          },
          removeOnComplete: false,
          removeOnFail: false
        }
      });
    }
  }
  return deliveryQueue;
}

async function enqueueDeliveryJob(submissionId, targetId = null) {
  if (process.env.NODE_ENV === 'test') {
    return { queued: true, bullmq: false };
  }
  try {
    const queue = getDeliveryQueue();
    if (queue) {
      const jobId = targetId ? `${submissionId}-${targetId}` : `${submissionId}-all`;
      const job = await queue.add('deliver', { submissionId, targetId }, { jobId });
      console.log(`[BullMQ] Enqueued delivery job ${job.id} for submission ${submissionId}`);
      return { queued: true, jobId: job.id, bullmq: true };
    }
  } catch (err) {
    console.warn(`[BullMQ] Queue enqueue fallback: ${err.message}`);
  }
  return { queued: true, bullmq: false };
}

function startBullWorker() {
  const conn = getRedisConnection();
  if (!conn) return null;

  try {
    deliveryWorker = new Worker(
      QUEUE_NAME,
      async (job) => {
        const { submissionId, targetId } = job.data;
        console.log(`[BullMQ:Worker] Processing job ${job.id} (Submission: ${submissionId}, Target: ${targetId || 'ALL'})...`);
        const result = await processDeliveries(submissionId, targetId);
        return result;
      },
      {
        connection: conn,
        concurrency: 2
      }
    );

    deliveryWorker.on('completed', (job, returnvalue) => {
      console.log(`[BullMQ:Worker] Job ${job.id} completed successfully`);
    });

    deliveryWorker.on('failed', (job, err) => {
      console.error(`[BullMQ:Worker] Job ${job?.id} failed:`, err.message);
    });

    return deliveryWorker;
  } catch (err) {
    console.warn(`[BullMQ:Worker] Could not initialize BullMQ worker: ${err.message}`);
    return null;
  }
}

async function processOutboxQueue() {
  const db = readDB();
  const pendingDeliveries = db.submissions.filter(s => 
    s.deliveries.some(d => d.status === 'QUEUED' || d.status === 'RETRYING')
  );

  for (const submission of pendingDeliveries) {
    try {
      console.log(`[Worker] Processing delivery queue for submission ${submission.id}...`);
      await processDeliveries(submission.id);
    } catch (err) {
      console.error(`[Worker] Error processing submission ${submission.id}:`, err.message);
    }
  }
}

if (require.main === module) {
  console.log('[Worker] OneForm background delivery worker starting with BullMQ & Outbox fallback...');
  startBullWorker();
  setInterval(processOutboxQueue, 3000);
}

module.exports = {
  processOutboxQueue,
  enqueueDeliveryJob,
  startBullWorker,
  getDeliveryQueue
};


