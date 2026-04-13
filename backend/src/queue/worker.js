/**
 * Video Processing Queue — BullMQ
 *
 * Jobs are added when a video is uploaded.
 * A separate worker process handles the actual FFmpeg processing,
 * keeping the API server responsive.
 *
 * In production: run multiple worker processes for throughput.
 */

const { Queue, Worker, QueueEvents } = require('bullmq');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const Video = require('../models/Video');
const { processVideo, generateThumbnail, deleteOriginal } = require('../services/videoProcessor');

const REDIS_CONNECTION = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD,
};

// ─── QUEUE (used by API server to enqueue jobs) ───────────────────────────────
const videoQueue = new Queue('video-processing', {
  connection: REDIS_CONNECTION,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 50,
  },
});

/**
 * Enqueue a video processing job.
 */
async function enqueueVideoProcessing(videoId, filePath) {
  await videoQueue.add(
    'process-video',
    { videoId, filePath },
    { jobId: `video-${videoId}` }
  );
  console.log(`[Queue] Enqueued processing for video ${videoId}`);
}

// ─── WORKER (run as separate process: `npm run worker`) ───────────────────────
async function startWorker() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/securevid');
  console.log('✅ Worker: MongoDB connected');

  const worker = new Worker(
    'video-processing',
    async (job) => {
      const { videoId, filePath } = job.data;
      console.log(`[Worker] Processing video ${videoId}`);

      // Update status to processing
      await Video.findByIdAndUpdate(videoId, { status: 'processing' });

      try {
        // Run FFmpeg: produces encrypted HLS segments
        const result = await processVideo(filePath, videoId);

        // Generate thumbnail
        const thumbPath = await generateThumbnail(filePath, videoId);

        // Update video record with results
        await Video.findByIdAndUpdate(videoId, {
          status: 'ready',
          hlsPath: result.hlsPath,
          encryptionKeyId: result.keyId,
          duration: result.duration,
          resolution: result.resolution,
          bitrate: result.bitrate,
          codec: result.codec,
          thumbnailPath: thumbPath,
          processingError: null,
        });

        // SECURITY: Delete the original unencrypted file after successful processing
        deleteOriginal(filePath);
        console.log(`[Worker] ✅ Video ${videoId} processed successfully`);

        return { success: true, hlsPath: result.hlsPath };
      } catch (err) {
        console.error(`[Worker] ❌ Error processing video ${videoId}:`, err);
        await Video.findByIdAndUpdate(videoId, {
          status: 'error',
          processingError: err.message,
        });
        throw err; // BullMQ will retry
      }
    },
    {
      connection: REDIS_CONNECTION,
      concurrency: parseInt(process.env.WORKER_CONCURRENCY || '2'),
    }
  );

  worker.on('completed', job => {
    console.log(`[Worker] Job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed:`, err.message);
  });

  console.log('🎬 Video processing worker started');
}

// If this file is run directly (not required), start the worker
if (require.main === module) {
  startWorker().catch(err => {
    console.error('Worker startup error:', err);
    process.exit(1);
  });
}

module.exports = { videoQueue, enqueueVideoProcessing };
