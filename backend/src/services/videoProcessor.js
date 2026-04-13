/**
 * VideoProcessor Service
 *
 * Converts uploaded video to encrypted HLS using FFmpeg.
 *
 * SECURITY:
 * - Each segment is AES-128 encrypted with a unique key per video
 * - The key info file is written to a TEMP location, used by FFmpeg, then deleted
 * - The key URI in the .m3u8 playlist points to our protected /api/keys/:keyId
 *   endpoint — not to a file path — so the browser can never download the key
 *   without going through our auth middleware
 * - Segments are served by Express with token validation (not statically)
 */

const ffmpeg = require('fluent-ffmpeg');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { generateKey, getKeyHex } = require('./keyManager');

const VIDEOS_DIR = process.env.VIDEOS_DIR || path.join(__dirname, '../../uploads/videos');
const BASE_URL = process.env.BASE_URL || 'http://localhost:4000';

// Ensure video storage dir exists
if (!fs.existsSync(VIDEOS_DIR)) {
  fs.mkdirSync(VIDEOS_DIR, { recursive: true });
}

/**
 * Process an uploaded video file into encrypted HLS segments.
 *
 * @param {string} inputPath   - Absolute path to the raw uploaded file
 * @param {string} videoId     - MongoDB video ID (used as directory name)
 * @returns {Promise<{hlsPath, keyId, duration, resolution, bitrate}>}
 */
async function processVideo(inputPath, videoId) {
  // Output directory for this video's HLS segments
  const outputDir = path.join(VIDEOS_DIR, videoId);
  fs.mkdirSync(outputDir, { recursive: true });

  // Generate encryption key and write the FFmpeg key info file
  const keyId = generateKey();
  const keyHex = getKeyHex(keyId);

  // Key URI: the URL the HLS player will call to fetch the decryption key
  // SECURITY: This goes through our auth-protected endpoint
  const keyUri = `${BASE_URL}/api/keys/${keyId}`;

  // FFmpeg needs a "key info file" with format:
  //   Line 1: key URI (goes into .m3u8)
  //   Line 2: path to the actual key bytes file (local, for FFmpeg to read)
  //   Line 3: (optional) IV in hex
  const tempKeyInfoPath = path.join(os.tmpdir(), `${videoId}.keyinfo`);
  // Write a raw binary key file for FFmpeg (temp, deleted after processing)
  const tempKeyBinPath = path.join(os.tmpdir(), `${videoId}.key`);
  fs.writeFileSync(tempKeyBinPath, Buffer.from(keyHex, 'hex'), { mode: 0o600 });
  fs.writeFileSync(
    tempKeyInfoPath,
    `${keyUri}\n${tempKeyBinPath}\n`,
    { mode: 0o600 }
  );

  const hlsOutputPath = path.join(outputDir, 'master.m3u8');

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        '-codec: copy',              // copy codecs where possible (fast)
        '-vf scale=-2:720',          // normalize to 720p max
        '-hls_time 6',               // 6-second segments
        '-hls_playlist_type vod',    // VOD playlist (not live)
        '-hls_flags delete_segments+independent_segments',
        '-hls_segment_type mpegts',
        `-hls_key_info_file ${tempKeyInfoPath}`,  // AES-128 encryption!
        '-hls_segment_filename', path.join(outputDir, 'seg%04d.ts'),
        '-start_number 0',
      ])
      .output(hlsOutputPath)
      .on('start', cmd => console.log(`[FFmpeg] Started: ${cmd}`))
      .on('progress', p => console.log(`[FFmpeg] Progress: ${Math.round(p.percent || 0)}%`))
      .on('end', () => {
        // Clean up temp key material
        safeDelete(tempKeyInfoPath);
        safeDelete(tempKeyBinPath);

        // Probe the output to get metadata
        ffmpeg.ffprobe(inputPath, (err, metadata) => {
          if (err) {
            console.warn('[FFprobe] Could not probe file:', err.message);
          }
          const videoStream = metadata?.streams?.find(s => s.codec_type === 'video');
          const duration = metadata?.format?.duration;
          const bitrate = metadata?.format?.bit_rate;
          const resolution = videoStream
            ? `${videoStream.width}x${videoStream.height}`
            : undefined;

          resolve({
            hlsPath: path.join(videoId, 'master.m3u8'),
            keyId,
            duration: duration ? parseFloat(duration) : undefined,
            resolution,
            bitrate: bitrate ? parseInt(bitrate) : undefined,
            codec: videoStream?.codec_name,
          });
        });
      })
      .on('error', (err) => {
        safeDelete(tempKeyInfoPath);
        safeDelete(tempKeyBinPath);
        reject(new Error(`FFmpeg error: ${err.message}`));
      })
      .run();
  });
}

/**
 * Generate a thumbnail from a video at a given timestamp.
 */
async function generateThumbnail(inputPath, videoId, timestampSec = 3) {
  const thumbDir = path.join(VIDEOS_DIR, videoId);
  const thumbFile = 'thumb.jpg';

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .screenshots({
        timestamps: [timestampSec],
        filename: thumbFile,
        folder: thumbDir,
        size: '640x360',
      })
      .on('end', () => resolve(path.join(videoId, thumbFile)))
      .on('error', err => {
        console.warn('[FFmpeg thumbnail] Error:', err.message);
        resolve(null); // Non-fatal
      });
  });
}

/**
 * Delete the original uploaded file (after processing, it's no longer needed).
 * SECURITY: We don't want raw unencrypted originals lingering on disk.
 */
function deleteOriginal(filePath) {
  safeDelete(filePath);
}

function safeDelete(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (e) {
    console.warn(`Could not delete ${filePath}:`, e.message);
  }
}

module.exports = { processVideo, generateThumbnail, deleteOriginal };
