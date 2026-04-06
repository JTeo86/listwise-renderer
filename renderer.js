require('dotenv').config({
  path: '/Users/jarvis/Documents/Live Projects/ListWise/.env'
});

const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');
const { execSync } = require('child_process');

const DRIVE_ROOT = "/Users/jarvis/My Drive/Live Projects/ListWise/ListWise Growth Engine";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const GEMINI_IMAGE_MODEL_PRIMARY = 'gemini-3.1-flash-image-preview';
const GEMINI_IMAGE_MODEL_FALLBACK = 'gemini-2.5-flash-image';

const BRAND_URL = 'www.trylistwise.com';
const BRAND_NAME = 'ListWise';

if (!GEMINI_API_KEY) {
  throw new Error('Missing GEMINI_API_KEY in /Users/jarvis/Documents/Live Projects/ListWise/.env');
}

const JOBS_DIR = path.join(DRIVE_ROOT, '01 Render Jobs');
const IG_DIR = path.join(DRIVE_ROOT, '02 Ready - Instagram');
const TT_DIR = path.join(DRIVE_ROOT, '03 Ready - TikTok');
const YT_DIR = path.join(DRIVE_ROOT, '04 Ready - YouTube');
const BG_DIR = path.join(DRIVE_ROOT, '06 Generated Backgrounds');
const TMP_DIR = path.join(DRIVE_ROOT, '_tmp_render');

if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });
if (!fs.existsSync(BG_DIR)) fs.mkdirSync(BG_DIR, { recursive: true });

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function firstExistingPath(paths) {
  for (const p of paths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

const FONT_PATH = firstExistingPath([
  '/System/Library/Fonts/Helvetica.ttc',
  '/System/Library/Fonts/Supplemental/Helvetica.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf'
]);

function fontClause() {
  if (FONT_PATH) return `fontfile='${FONT_PATH}'`;
  return `font='Helvetica Neue'`;
}

function wrapText(text, maxLen = 20) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (test.length > maxLen) {
      if (line) lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }

  if (line) lines.push(line);
  return lines;
}

function escapeDrawText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\\\'")
    .replace(/,/g, '\\,')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/%/g, '\\%')
    .replace(/\n/g, '\\n');
}

function deriveTag(job) {
  const pillar = String(job.pillar || '').toLowerCase();
  const topic = String(job.topic || '').toLowerCase();
  const angle = String(job.angle || '').toLowerCase();

  if (pillar.includes('seo') || topic.includes('seo') || angle.includes('seo')) return 'SEO TIP';
  if (pillar.includes('mistake') || topic.includes('mistake') || angle.includes('mistake')) return 'HOST MISTAKE';
  if (pillar.includes('optim') || topic.includes('optim') || angle.includes('optim')) return 'LISTING FIX';
  if (pillar.includes('audit') || topic.includes('audit')) return 'MINI AUDIT';

  return 'AIRBNB TIP';
}

function buildSafeCta() {
  return 'Get your free audit';
}

function normalizeScenes(job) {
  let scenes = Array.isArray(job.on_screen_text) ? [...job.on_screen_text] : [];

  scenes = scenes
    .map(s => String(s || '').replace(/\*/g, '').replace(/\|/g, '').trim())
    .filter(Boolean)
    .slice(0, 5);

  if (!scenes.length && job.hook) {
    scenes.push(String(job.hook).trim());
  }

  // Force a clean CTA as the final scene
  scenes.push('Get your free audit');

  return scenes;
}

function buildSceneTimings(scenes) {
  const timings = [];
  let currentStart = 0;

  scenes.forEach((scene, index) => {
    const isFirst = index === 0;
    const isLast = index === scenes.length - 1;

    let duration = 2.0;
    if (isFirst) duration = 2.8;
    if (isLast) duration = 3.8;

    timings.push({
      text: scene,
      start: currentStart,
      end: currentStart + duration,
      isFirst,
      isLast
    });

    currentStart += duration;
  });

  return timings;
}

function dt(text, color, size, x, y, enableExpr) {
  let s = `drawtext=${fontClause()}:text='${escapeDrawText(text)}':fontcolor=${color}:fontsize=${size}:x=${x}:y=${y}`;
  if (enableExpr) s += `:enable='${enableExpr}'`;
  return s;
}

function buildTextFilters(sceneTimings, layout, totalDuration) {
  const filters = [];
  const { textBlockTopY, ctaY } = layout;

  sceneTimings.forEach(scene => {
    if (scene.isLast) {
      filters.push(
        dt('Get your free audit', 'white', 60, '(w-text_w)/2', `${ctaY}`, `between(t\\,${scene.start}\\,${totalDuration})`)
      );

      filters.push(
        dt(BRAND_URL, '0x00C26E', 44, '(w-text_w)/2', `${ctaY + 88}`, `between(t\\,${scene.start}\\,${totalDuration})`)
      );

      return;
    }

    const cleanText = String(scene.text || '')
      .replace(/'/g, '')
      .replace(/\|/g, '')
      .trim();

    const maxLen = scene.isFirst ? 16 : 22;
    const lines = wrapText(cleanText, maxLen);
    const fontSize = scene.isFirst ? 74 : 54;
    const lineGap = scene.isFirst ? 84 : 72;

    const blockHeight = (lines.length - 1) * lineGap;
    const baseY = scene.isFirst
      ? textBlockTopY
      : textBlockTopY + 20;

    lines.forEach((line, idx) => {
      const y = baseY + idx * lineGap;
      filters.push(
        dt(line, 'white', fontSize, '(w-text_w)/2', `${y}`, `between(t\\,${scene.start}\\,${scene.end})`)
      );
    });
  });

  return filters.join(',');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 120000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function tryGenerateBackgroundWithModel(job, modelName) {
  const prompt =
    job.background_prompt ||
    'Vertical premium Airbnb-style property scene, realistic photography, clean composition, no text';

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${GEMINI_API_KEY}`;

  const body = {
    contents: [
      {
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        aspectRatio: '9:16'
      }
    }
  };

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    120000
  );

  const data = await res.json();

  if (!res.ok) {
    throw new Error(`Gemini image generation failed [${modelName}]: ${res.status} ${JSON.stringify(data)}`);
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const inlineDataPart = parts.find(p => p.inlineData && p.inlineData.data);

  if (!inlineDataPart) {
    throw new Error(`No image returned from Gemini [${modelName}]: ${JSON.stringify(data)}`);
  }

  return Buffer.from(inlineDataPart.inlineData.data, 'base64');
}

async function generateBackgroundImage(job) {
  const outputPath = path.join(BG_DIR, `${job.post_id}.png`);

  if (fs.existsSync(outputPath)) {
    return outputPath;
  }

  const attempts = [
    { model: GEMINI_IMAGE_MODEL_PRIMARY, retries: 2 },
    { model: GEMINI_IMAGE_MODEL_FALLBACK, retries: 2 }
  ];

  let lastError = null;

  for (const attemptConfig of attempts) {
    for (let i = 1; i <= attemptConfig.retries; i++) {
      try {
        console.log(`Generating background for ${job.post_id} using ${attemptConfig.model} (attempt ${i}/${attemptConfig.retries})`);
        const imageBuffer = await tryGenerateBackgroundWithModel(job, attemptConfig.model);
        fs.writeFileSync(outputPath, imageBuffer);
        return outputPath;
      } catch (err) {
        lastError = err;
        console.warn(`Background generation failed with ${attemptConfig.model} on attempt ${i}: ${err.message}`);
        if (i < attemptConfig.retries) {
          await sleep(3000 * i);
        }
      }
    }
  }

  throw lastError || new Error('Background generation failed for unknown reason.');
}

function renderJob(jobFilePath, backgroundPath) {
  const raw = fs.readFileSync(jobFilePath, 'utf8');
  const job = JSON.parse(raw);

  const width = job.video.width || 1080;
  const height = job.video.height || 1920;
  const fps = job.video.fps || 30;

  const scenes = normalizeScenes(job);
  const sceneTimings = buildSceneTimings(scenes);
  const duration = sceneTimings.length
    ? sceneTimings[sceneTimings.length - 1].end + 0.5
    : 10;

  const tagText = deriveTag(job);

  const cardX = Math.floor(width * 0.07);
  const cardY = Math.floor(height * 0.15);
  const cardW = Math.floor(width * 0.86);
  const cardH = Math.floor(height * 0.50);

  const brandTextX = cardX + 36;
  const brandTextY = cardY + 48;

  const tagBoxW = 240;
  const tagBoxH = 50;
  const tagBoxX = cardX + cardW - tagBoxW - 36;
  const tagBoxY = cardY + 32;

  const dividerY = cardY + 104;

  const textBlockTopY = cardY + 300;
  const ctaY = cardY + 360;

  const drawtextChain = buildTextFilters(
    sceneTimings,
    { textBlockTopY, ctaY },
    duration
  );

  const totalFrames = Math.ceil(duration * fps);
  const zoomExpr = `1+0.03*min(n/${totalFrames}\\,1)`;

  const vf = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `scale=w='iw*(${zoomExpr})':h='ih*(${zoomExpr})':eval=frame`,
    `crop=${width}:${height}:x='(in_w-${width})/2':y='(in_h-${height})/2'`,
    'setsar=1',
    `drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${cardH}:color=0x09111A@0.46:t=fill`,
    `drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${cardH}:color=white@0.10:t=2`,
    `drawbox=x=${cardX + 36}:y=${dividerY}:w=${cardW - 72}:h=2:color=white@0.12:t=fill`,
    `drawbox=x=${tagBoxX}:y=${tagBoxY}:w=${tagBoxW}:h=${tagBoxH}:color=black@0.28:t=fill`,
    dt(BRAND_NAME, 'white', 30, `${brandTextX}`, `${brandTextY}`),
    dt(tagText, '0x00C26E', 22, `${tagBoxX + 24}`, `${tagBoxY + 14}`),
    drawtextChain
  ].join(',');

  const baseOutput = path.join(TMP_DIR, `${job.post_id}.mp4`);

  const cmd = [
    'ffmpeg -y',
    `-loop 1 -framerate ${fps} -i "${backgroundPath}"`,
    `-vf "${vf}"`,
    `-t ${duration}`,
    `-r ${fps}`,
    '-c:v libx264',
    '-pix_fmt yuv420p',
    '-movflags +faststart',
    `"${baseOutput}"`
  ].join(' ');

  execSync(cmd, { stdio: 'inherit' });

  const igFile = path.join(IG_DIR, `${job.post_id}-IG.mp4`);
  const ttFile = path.join(TT_DIR, `${job.post_id}-TT.mp4`);
  const ytFile = path.join(YT_DIR, `${job.post_id}-YT.mp4`);

  fs.copyFileSync(baseOutput, igFile);
  fs.copyFileSync(baseOutput, ttFile);
  fs.copyFileSync(baseOutput, ytFile);

  const donePath = jobFilePath.replace(/\.json$/, '.done.json');
  fs.renameSync(jobFilePath, donePath);

  console.log(`Rendered ${job.post_id}`);
}

async function processJob(jobFilePath) {
  const raw = fs.readFileSync(jobFilePath, 'utf8');
  const job = JSON.parse(raw);

  const backgroundPath = await generateBackgroundImage(job);
  renderJob(jobFilePath, backgroundPath);
}

async function run() {
  const files = fs.readdirSync(JOBS_DIR).filter(
    f => f.endsWith('.json') && !f.includes('.done.')
  );

  if (!files.length) {
    console.log('No render jobs found.');
    return;
  }

  for (const file of files) {
    const fullPath = path.join(JOBS_DIR, file);
    try {
      await processJob(fullPath);
    } catch (err) {
      console.error(`Failed on ${file}:`, err.message);
    }
  }
}

run();