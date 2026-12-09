// Verifies a recorded video in the browser (no ffprobe needed): container metadata, decoded
// frame count during real-time playback, and a JPEG still from the middle of the clip.
//   node scripts/probe-video.mjs <video.mp4|webm> [still.jpg]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser, GPU_ARGS } from './browser-path.mjs';

const [, , file, still] = process.argv;
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.goto(pathToFileURL(path.resolve(file)).href);
const r = await page.evaluate(async () => {
  const v = document.querySelector('video');
  v.muted = true;
  if (v.readyState < 1) await new Promise((res) => v.addEventListener('loadedmetadata', res, { once: true }));
  // MediaRecorder files may report Infinity until the end is known
  if (!Number.isFinite(v.duration)) {
    v.currentTime = 1e9;
    await new Promise((res) => v.addEventListener('seeked', res, { once: true }));
    v.currentTime = 0;
    await new Promise((res) => v.addEventListener('seeked', res, { once: true }));
  }
  let frames = 0;
  const count = () => {
    frames++;
    v.requestVideoFrameCallback(count);
  };
  v.requestVideoFrameCallback(count);
  await v.play();
  await new Promise((res) => v.addEventListener('ended', res, { once: true }));
  const q = v.getVideoPlaybackQuality?.();
  v.currentTime = v.duration / 2;
  await new Promise((res) => v.addEventListener('seeked', res, { once: true }));
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = Math.round((v.videoHeight / v.videoWidth) * 1600);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return { width: v.videoWidth, height: v.videoHeight, duration: v.duration, framesShown: frames, dropped: q?.droppedVideoFrames, total: q?.totalVideoFrames, still: c.toDataURL('image/jpeg', 0.9).split(',')[1] };
});
await browser.close();
if (still) fs.writeFileSync(still, Buffer.from(r.still, 'base64'));
delete r.still;
console.log(JSON.stringify(r));
