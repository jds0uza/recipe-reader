/**
 * Local Development Server for Recipe Reader
 * Zero-dependency native Node.js HTTP server.
 * Serves static assets and provides an offline-safe recipe extraction endpoint.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractRecipeFromHtml, parseRecipeFromSchema, parseRecipeFromPlainText } from './src/core/recipe-parser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // API: Fetch & Parse Recipe from URL or JSON payload
  if (pathname === '/api/parse-recipe' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        let targetUrl = payload.url?.trim();
        const rawHtml = payload.html?.trim();

        // 1. If raw HTML provided directly
        if (rawHtml) {
          const recipe = extractRecipeFromHtml(rawHtml, targetUrl);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, recipe }));
          return;
        }

        if (!targetUrl) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'No URL provided' }));
          return;
        }

        // Normalize target URL (prepend https:// if missing)
        if (!/^https?:\/\//i.test(targetUrl)) {
          targetUrl = `https://${targetUrl}`;
        }

        // 2. Direct fetch with full browser-like headers
        try {
          const response = await fetch(targetUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9'
            }
          });

          if (response.ok) {
            const html = await response.text();
            try {
              const recipe = extractRecipeFromHtml(html, targetUrl);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, recipe }));
              return;
            } catch {
              // Try plain text extraction from the fetched HTML
              const recipe = parseRecipeFromPlainText(html, targetUrl);
              if (recipe && recipe.steps.length > 0) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, recipe }));
                return;
              }
            }
          }
          throw new Error(`Direct fetch returned HTTP ${response.status}`);
        } catch (directErr) {
          // 3. Fallback: Server-side Jina AI Reader gateway
          try {
            const jinaUrl = `https://r.jina.ai/${targetUrl}`;
            const jinaRes = await fetch(jinaUrl, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
              }
            });

            if (jinaRes.ok) {
              const jinaText = await jinaRes.text();
              let recipe;
              try {
                recipe = extractRecipeFromHtml(jinaText, targetUrl);
              } catch {
                recipe = parseRecipeFromPlainText(jinaText, targetUrl);
              }

              if (recipe && recipe.steps.length > 0) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, recipe }));
                return;
              }
            }
          } catch (jinaErr) {
            console.warn('Server Jina fallback error:', jinaErr.message);
          }

          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: false,
            error: `Failed to extract recipe from URL: ${directErr.message}. You can also paste the recipe text directly.`
          }));
        }
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // Static File Serving
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);

  // If path inside src/ is requested for ES module imports in browser
  if (pathname.startsWith('/src/')) {
    filePath = path.join(__dirname, pathname);
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`\n👨‍🍳 Recipe Reader Server running at: http://localhost:${PORT}`);
  console.log(`👉 Offline-ready deterministic state machine with SpeechSynthesis & SpeechRecognition\n`);
});
