/**
 * Self-contained Visual & WCAG AA Contrast QA runner for @open-webui/workbench.
 * Uses a built-in HTTP server + realistic mock API (never touches production)
 * and drives headless Chrome over CDP with zero extra npm dependencies.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = path.join(appRoot, 'dist');
const chromePath = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const cdpPort = 9334;
const serverPort = 4199;

const mimeMap = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
};

const nowSec = Math.floor(Date.now() / 1000);
const mockData = {
  user: { id: 'u-admin', name: 'bbben', email: 'admin@local.dev', role: 'admin' },
  notes: [
    {
      id: 'note-1',
      title: '知识工作台重构计划',
      data: { content: { md: '# 重构目标\n\n- 统一配置源\n- 去除多层毛玻璃\n- 保证 **WCAG AA** 对比度\n\n> 简洁、清晰、可维护' } },
      is_pinned: true,
      updated_at: nowSec - 300,
      created_at: nowSec - 3600,
      tags: [{ id: 't1', name: '架构' }],
      access_grants: [],
      excerpt: '统一配置源，去除多层毛玻璃，保证 WCAG AA 对比度',
    },
    {
      id: 'note-2',
      title: '语音转写联调记录',
      data: { content: { md: '本地 ASR 模型 `qwen3-asr-1.7b` 在局域网运行正常。' } },
      is_pinned: false,
      updated_at: nowSec - 7200,
      created_at: nowSec - 86400,
      tags: [{ id: 't2', name: '语音' }],
      excerpt: '本地 ASR 模型 qwen3-asr-1.7b 运行正常',
    },
  ],
  knowledge: [
    {
      id: 'kb-1',
      name: '核心技术文档',
      description: '收录架构规范、接口契约与部署手册',
      updated_at: nowSec - 1200,
      created_at: nowSec - 86400,
      file_count: 35,
      access_grants: [],
      data: { file_ids: ['f-1', 'f-2'] },
    },
    {
      id: 'kb-2',
      name: '日常阅读摘录',
      description: '书籍笔记与技术博客总结',
      updated_at: nowSec - 14400,
      created_at: nowSec - 172800,
      data: { file_ids: ['f-3'] },
    },
  ],
  files: [
    { id: 'f-1', filename: 'architecture.md', directory_id: 'dir-1', directory_path: '设计文档', meta: { size: 4096, content_type: 'text/markdown' } },
    ...Array.from({ length: 33 }, (_, i) => ({
      id: `f-${i + 2}`,
      filename: `doc-${i + 2}.md`,
      directory_id: null,
      directory_path: '',
      meta: { size: 1024, content_type: 'text/markdown' },
    })),
    { id: 'f-35', filename: 'serial.c', directory_id: 'dir-1', directory_path: '设计文档', meta: { size: 2048, content_type: 'text/x-c' } },
  ],
  dirs: [{ id: 'dir-1', name: '设计文档', parent_id: null }],
  recordings: [
    {
      id: 'rec-1',
      title: '架构评审会议',
      filename: 'meeting-20261220.webm',
      state: 'completed',
      status: 'completed',
      duration_seconds: 185,
      size_bytes: 2450000,
      has_audio: true,
      note_id: 'note-2',
      summary: '确定采用 React + TS + Vite 重构前端，保留 Android APK 打包链。',
      segments: [
        { id: 1, start: 0, speaker: 'S1', text: '今天确认下知识工作台的重构方案。' },
        { id: 2, start: 12, speaker: 'S2', text: '后端收敛配置，前端用 React 重写并兼容深链接。' },
      ],
      created_at: nowSec - 1800,
      updated_at: nowSec - 1500,
    },
    {
      id: 'rec-2',
      title: '灵感速记音频',
      filename: 'idea.m4a',
      state: 'transcribing',
      status: 'transcribing',
      duration_seconds: 42,
      size_bytes: 620000,
      has_audio: true,
      created_at: nowSec - 120,
      updated_at: nowSec - 60,
    },
  ],
};

function json(res, body, code = 200) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function handleApi(req, res, url) {
  const p = url.pathname;
  if (p === '/api/v1/auths/') return json(res, mockData.user);
  if (p === '/api/v1/auths/api_key') return json(res, { api_key: 'sk-mock-preview-key' });
  if (p === '/api/v1/workbench/overview') {
    return json(res, {
      counts: { notes: 2, knowledge: 2, recordings: 2, recycle_bin: 1, active_transcriptions: 1 },
      recent_notes: mockData.notes,
      recent_knowledge: mockData.knowledge,
      recent_recordings: mockData.recordings,
      services_health: [
        { id: 'embedding', name: 'Embedding 服务', kind: 'embedding', phase: 'online', model: 'qwen3-embedding-0.6b' },
        { id: 'asr', name: '语音转写服务', kind: 'asr', phase: 'unknown', model: 'qwen3-asr-1.7b' },
      ],
      capabilities: { minimal: true, is_admin: true },
      user: mockData.user,
    });
  }
  if (p === '/api/v1/workbench/notes/note-1') {
    return json(res, {
      note: mockData.notes[0],
      tags: mockData.notes[0].tags,
      linked_knowledge: { links: [{ knowledge_id: 'kb-1', name: '核心技术文档', state: 'synced' }] },
    });
  }
  if (p === '/api/v1/workbench/settings') {
    return json(res, {
      schema: 1,
      models: {
        connections: [
          {
            id: 'c1',
            name: 'LM Studio (局域网)',
            family: 'openai_compatible',
            base_url: 'http://192.168.31.203:1234/v1',
            enabled: true,
            model_count: 2,
            enabled_model_count: 2,
            models: [{ id: 'm1', upstream_id: 'qwen3-embedding-0.6b', enabled: true, latency_ms: 42 }],
          },
        ],
        total_connections: 1,
        total_models: 2,
        enabled_models: 2,
        media_assignments: [
          { purpose: 'embedding', connection_id: 'c1', model_id: 'qwen3-embedding-0.6b', configured: true },
          { purpose: 'transcription', connection_id: '', model_id: '', configured: false },
        ],
      },
      retrieval: {
        effective_source: 'legacy_rag_config',
        warnings: ['已存在 Embedding 服务商指派，但当前引擎仍指向旧版配置，两者不一致。'],
        embedding: { engine: 'openai', model: 'text-embedding-qwen3-embedding-0.6b', base_url: 'http://192.168.31.203:1234/v1', api_key_configured: true, api_key_masked: 'lmst…ocal', provider_connection_id: '', batch_size: 8, async_embedding: true, concurrent_requests: 2 },
        search: { top_k: 5, top_k_reranker: 3, hybrid_search: true, relevance_threshold: 0, hybrid_bm25_weight: 0.5, reranking_engine: '', reranking_model: '', external_reranker_url: '', external_reranker_key_configured: false, chunk_size: 1000, chunk_overlap: 100, markdown_header_splitter: true },
      },
      transcription: {
        effective_source: 'unconfigured',
        warnings: [],
        stt: { engine: '', model: '', base_url: '', api_key_configured: false, api_key_masked: '', api_request_format: 'multipart', whisper_model: '', provider_connection_id: '' },
        recordings: { max_size_mb: 500, max_duration_seconds: 7200, response_format: 'json' },
      },
      services: {
        mcp: { url: 'http://192.168.31.60:3425/mcp/magpie/hub', token_configured: true, token_masked: 'abcd…1234', reachable: true, error: '' },
        items: [
          { id: 'embedding', name: 'Embedding 服务', kind: 'embedding', mcp_model: 'embedding', idle_seconds: 3600, auto_start: true, model: 'qwen3-embedding-0.6b', phase: 'online', endpoint_status: 200 },
          { id: 'asr', name: '语音转写服务', kind: 'asr', mcp_model: 'asr', idle_seconds: 180, auto_start: true, model: 'qwen3-asr-1.7b', phase: 'unknown', endpoint_status: 200 },
        ],
      },
    });
  }
  if (p === '/api/v1/workbench/users/summary') {
    return json(res, {
      counts: { admin: 1, user: 1, pending: 2 },
      total: 4,
      users: [
        mockData.user,
        { id: 'u2', name: 'member', email: 'member@local.dev', role: 'user' },
        { id: 'u3', name: 'probe-1', email: 'probe1@local.dev', role: 'pending' },
      ],
    });
  }
  if (p === '/api/v1/notes/') return json(res, mockData.notes);
  if (p === '/api/v1/notes/note-1/access/update') return json(res, { ...mockData.notes[0], access_grants: [] });
  if (p === '/api/v1/knowledge/') return json(res, { items: mockData.knowledge, total: 2 });
  if (p === '/api/v1/knowledge/kb-1') return json(res, { ...mockData.knowledge[0], files: mockData.files, directories: mockData.dirs });
  if (p === '/api/v1/knowledge/kb-1/access/update') return json(res, { ...mockData.knowledge[0], access_grants: [] });
  if (p === '/api/v1/knowledge/kb-1/files') {
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const dirId = url.searchParams.get('directory_id');
    const source = dirId
      ? mockData.files.filter((f) => f.directory_id === dirId)
      : mockData.files;
    const start = (page - 1) * 30;
    return json(res, {
      items: source.slice(start, start + 30),
      total: source.length,
      directories: dirId ? [] : mockData.dirs,
    });
  }
  if (p === '/api/v1/knowledge/kb-1/documents/f-1') return json(res, { file_id: 'f-1', filename: 'architecture.md', content: '# 架构设计\n\n干净的三栏知识库工作区。', version: 2, editable: true });
  if (p === '/api/v1/knowledge/kb-1/documents/f-35') return json(res, { file_id: 'f-35', filename: 'serial.c', content: '#include <reg51.h>\nvoid main() {}\n', version: 1, editable: false });
  if (p === '/api/v1/knowledge/kb-1/documents/f-1/versions') return json(res, { versions: [{ version: 2, created_at: nowSec - 600, summary: '更新布局说明' }, { version: 1, created_at: nowSec - 7200, summary: '初始版本' }] });
  if (p === '/api/v1/recordings/') {
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    return json(res, offset > 0 ? [] : mockData.recordings);
  }
  if (p === '/api/v1/recordings/rec-1') return json(res, mockData.recordings[0]);
  if (p === '/api/v1/resources/overview') return json(res, { total_bytes: 12582912, files: 488, recycled_count: 1, failed_tasks: 0 });
  if (p === '/api/v1/resources/recycle-bin') return json(res, { items: [{ id: 'rb1', resource_id: 'doc-old', type: 'note', title: '过期草稿', size_bytes: 1024, deleted_at: nowSec - 86400 }] });
  if (p === '/api/v1/providers/media-assignment') return json(res, { purposes: [{ purpose: 'embedding', connection_id: 'c1', model_id: 'qwen3-embedding-0.6b', configured: true }], candidates: { embedding: [{ connection_id: 'c1', connection_name: 'LM Studio', model_id: 'qwen3-embedding-0.6b' }] } });
  return json(res, {});
}

async function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', `http://127.0.0.1:${serverPort}`);
      if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
      let filePath = path.join(distDir, url.pathname === '/' ? 'index.html' : url.pathname);
      try {
        const stat = await fs.stat(filePath);
        if (stat.isDirectory()) filePath = path.join(distDir, 'index.html');
      } catch {
        filePath = path.join(distDir, 'index.html');
      }
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'content-type': mimeMap[ext] || 'application/octet-stream' });
      res.end(data);
    });
    server.listen(serverPort, '127.0.0.1', () => resolve(server));
  });
}

async function cdpCall(ws, method, params = {}, seq) {
  return new Promise((resolve, reject) => {
    const id = seq.value++;
    const handler = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id === id) {
        ws.removeEventListener('message', handler);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const AUDIT_SCRIPT = `(() => {
  const parseRgb = (s) => {
    if (!s) return null;
    const m = s.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  };
  const blend = (top, bot) => {
    const a = top[3];
    return [
      Math.round(top[0] * a + bot[0] * (1 - a)),
      Math.round(top[1] * a + bot[1] * (1 - a)),
      Math.round(top[2] * a + bot[2] * (1 - a)),
      1,
    ];
  };
  const lum = (rgb) => {
    const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const bgOf = (el) => {
    let cur = el;
    const stack = [];
    while (cur && cur.nodeType === 1) {
      const c = parseRgb(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0) stack.push(c);
      if (c && c[3] >= 0.999) break;
      cur = cur.parentElement;
    }
    let out = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
    return out;
  };
  const issues = [];
  let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.1) continue;
    if (el.closest('button:disabled, input:disabled, [aria-disabled="true"]')) continue;
    const fg = parseRgb(cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const cr = ratio(blend(fg, bg), bg);
    const size = parseFloat(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const minRatio = size >= 24 || (size >= 18.66 && weight >= 700) ? 3.0 : 4.5;
    checked++;
    if (cr < minRatio) {
      issues.push({
        text: node.nodeValue.trim().slice(0, 40),
        ratio: Number(cr.toFixed(2)),
        minRatio,
        fg: cs.color,
        bg: 'rgb(' + bg.slice(0, 3).join(',') + ')',
        tag: el.tagName.toLowerCase(),
      });
    }
  }
  const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
  return { checked, issues, overflowX };
})()`;

async function main() {
  const server = await startServer();
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    'about:blank',
  ]);

  let ws;
  try {
    let targetUrl;
    for (let i = 0; i < 100; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page) {
          targetUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!targetUrl) throw new Error('Chrome CDP target did not start');
    ws = new WebSocket(targetUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    const seq = { value: 1 };
    const errors = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params?.exceptionDetails?.text || 'exception');
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        errors.push((msg.params.args || []).map((a) => a.value || a.description).join(' '));
      }
    });

    await cdpCall(ws, 'Page.enable', {}, seq);
    await cdpCall(ws, 'Runtime.enable', {}, seq);

    const routes = ['/', '/notes/note-1', '/workspace/knowledge/kb-1?file=f-1', '/notes/recordings?id=rec-1', '/settings/models', '/settings/account'];
    const scenarios = [
      { name: 'paper-desktop', width: 1440, height: 900, preset: 'paper', scene: 'auto' },
      { name: 'sakura-desktop', width: 1440, height: 900, preset: 'sakura', scene: 'auto' },
      { name: 'sepia-desktop', width: 1440, height: 900, preset: 'sepia', scene: 'auto' },
      { name: 'editorial-desktop', width: 1440, height: 900, preset: 'editorial', scene: 'auto' },
      { name: 'aurora-desktop', width: 1440, height: 900, preset: 'aurora', scene: 'auto' },
      { name: 'ink-desktop', width: 1440, height: 900, preset: 'ink', scene: 'auto' },
      { name: 'forest-desktop', width: 1440, height: 900, preset: 'forest', scene: 'auto' },
      { name: 'espresso-desktop', width: 1440, height: 900, preset: 'espresso', scene: 'auto' },
      { name: 'cyber-desktop', width: 1440, height: 900, preset: 'cyber', scene: 'auto' },
      { name: 'jade-desktop', width: 1440, height: 900, preset: 'jade', scene: 'auto' },
      { name: 'palace-desktop', width: 1440, height: 900, preset: 'palace', scene: 'auto' },
      { name: 'lavender-desktop', width: 1440, height: 900, preset: 'lavender', scene: 'auto' },
      { name: 'ocean-desktop', width: 1440, height: 900, preset: 'ocean', scene: 'auto' },
      { name: 'oled-desktop', width: 1440, height: 900, preset: 'oled', scene: 'auto' },
      { name: 'auto-dawn-tablet', width: 768, height: 900, preset: 'auto-scene', scene: 'dawn' },
      { name: 'auto-dusk-mobile', width: 390, height: 844, preset: 'auto-scene', scene: 'dusk' },
      { name: 'auto-night-mobile', width: 390, height: 844, preset: 'auto-scene', scene: 'night' },
    ];

    const report = [];
    for (const sc of scenarios) {
      await cdpCall(ws, 'Emulation.setDeviceMetricsOverride', {
        width: sc.width, height: sc.height, deviceScaleFactor: 1, mobile: sc.width < 600,
      }, seq);
      await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}/` }, seq);
      await new Promise((r) => setTimeout(r, 350));
      await cdpCall(ws, 'Runtime.evaluate', {
        expression: `localStorage.setItem('workbench-preset', '${sc.preset}'); localStorage.setItem('wb-scene-override', '${sc.scene}'); localStorage.setItem('token', 'mock-jwt');`,
      }, seq);

      for (const route of routes) {
        await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}${route}` }, seq);
        await new Promise((r) => setTimeout(r, 500));
        const evalRes = await cdpCall(ws, 'Runtime.evaluate', { expression: AUDIT_SCRIPT, returnByValue: true }, seq);
        const result = evalRes.result?.value || { checked: 0, issues: [], overflowX: false };
        report.push({ scenario: sc.name, route, ...result });
      }
    }

    // Verify Fullscreen Zen mode + visible TOC + unclipped ReadingPopover
    await cdpCall(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false }, seq);
    for (const zenRoute of ['/notes/note-1', '/workspace/knowledge/kb-1?file=f-1']) {
      await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}${zenRoute}` }, seq);
      await new Promise((r) => setTimeout(r, 500));
      await cdpCall(ws, 'Runtime.evaluate', {
        expression: `document.querySelector('button[aria-label="全屏沉浸阅读"]')?.click()`,
      }, seq);
      await new Promise((r) => setTimeout(r, 200));
      const zenRes = await cdpCall(ws, 'Runtime.evaluate', {
        expression: `(() => {
          const section = document.querySelector('section.fixed.inset-0');
          return { ok: Boolean(section), exitBtn: Boolean(document.querySelector('button[aria-label="退出全屏"]')) };
        })()`,
        returnByValue: true,
      }, seq);
      if (!zenRes.result?.value?.ok || !zenRes.result?.value?.exitBtn) {
        errors.push(`Fullscreen Zen check failed on ${zenRoute}: ` + JSON.stringify(zenRes.result?.value));
      }
      // Open TOC inside Zen mode and verify it is visibly rendered inside viewport
      await cdpCall(ws, 'Runtime.evaluate', {
        expression: `Array.from(document.querySelectorAll('section.fixed.inset-0 button')).find(b => b.textContent?.includes('大纲'))?.click()`,
      }, seq);
      await new Promise((r) => setTimeout(r, 150));
      const tocRes = await cdpCall(ws, 'Runtime.evaluate', {
        expression: `(() => {
          const toc = Array.from(document.querySelectorAll('aside')).find(a => a.textContent?.includes('本页大纲'));
          const r = toc?.getBoundingClientRect();
          return { visible: Boolean(r && r.width > 120 && r.height > 100 && r.right <= window.innerWidth + 1) };
        })()`,
        returnByValue: true,
      }, seq);
      if (!tocRes.result?.value?.visible) {
        errors.push(`Zen TOC check failed on ${zenRoute}: ` + JSON.stringify(tocRes.result?.value));
      }
    }

    // Verify ReadingPopover is never clipped on Home Hero or Knowledge Detail header
    for (const popCheck of [
      { route: '/', label: '场景与排版' },
      { route: '/workspace/knowledge/kb-1?file=f-1', label: '主题与排版' },
    ]) {
      await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}${popCheck.route}` }, seq);
      await new Promise((r) => setTimeout(r, 450));
      await cdpCall(ws, 'Runtime.evaluate', {
        expression: `document.querySelector('button[aria-label="${popCheck.label}"]')?.click()`,
      }, seq);
      await new Promise((r) => setTimeout(r, 200));
      const popRes = await cdpCall(ws, 'Runtime.evaluate', {
        expression: `(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label="主题与阅读排版设置"]');
          if (!dlg) return { ok: false, reason: 'missing' };
          const r = dlg.getBoundingClientRect();
          return {
            ok: r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.height >= 260,
            rect: { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) },
          };
        })()`,
        returnByValue: true,
      }, seq);
      if (!popRes.result?.value?.ok) {
        errors.push(`ReadingPopover clipping check failed on ${popCheck.route}: ` + JSON.stringify(popRes.result?.value));
      }
    }

    // Verify Tailwind @layer components fix preserves pl-9/pl-8 padding on search inputs
    for (const sr of [
      { route: '/workspace/knowledge', minPad: 32 },
      { route: '/notes', minPad: 28 },
    ]) {
      await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}${sr.route}` }, seq);
      await new Promise((r) => setTimeout(r, 400));
      const padRes = await cdpCall(ws, 'Runtime.evaluate', {
        expression: `(() => {
          const inp = document.querySelector('input[type="search"]');
          return inp ? parseFloat(getComputedStyle(inp).paddingLeft) : 0;
        })()`,
        returnByValue: true,
      }, seq);
      if ((padRes.result?.value || 0) < sr.minPad) {
        errors.push(`Search input paddingLeft too small on ${sr.route}: ${padRes.result?.value} < ${sr.minPad}`);
      }
    }

    // Verify full pagination loads all 35 knowledge files and reveals page-2 serial.c inside 设计文档
    await cdpCall(ws, 'Page.navigate', { url: `http://127.0.0.1:${serverPort}/workspace/knowledge/kb-1?file=f-1` }, seq);
    await new Promise((r) => setTimeout(r, 550));
    const pageCountRes = await cdpCall(ws, 'Runtime.evaluate', {
      expression: `(() => {
        const allBtn = Array.from(document.querySelectorAll('aside button')).find(b => b.textContent?.includes('全部文件'));
        const dirBtn = Array.from(document.querySelectorAll('aside button')).find(b => b.textContent?.includes('设计文档'));
        dirBtn?.click();
        return { allText: allBtn?.textContent?.trim() || '', foundDir: Boolean(dirBtn) };
      })()`,
      returnByValue: true,
    }, seq);
    await new Promise((r) => setTimeout(r, 250));
    const serialRes = await cdpCall(ws, 'Runtime.evaluate', {
      expression: `(() => {
        const hasSerial = Array.from(document.querySelectorAll('aside li button')).some(b => b.textContent?.includes('serial.c'));
        const searchInp = document.querySelector('aside input[type="search"]');
        const padLeft = searchInp ? parseFloat(getComputedStyle(searchInp).paddingLeft) : 0;
        return { hasSerial, padLeft };
      })()`,
      returnByValue: true,
    }, seq);
    if (!pageCountRes.result?.value?.allText?.includes('35')) {
      errors.push(`Knowledge sidebar total mismatch: ${JSON.stringify(pageCountRes.result?.value)}`);
    }
    if (!serialRes.result?.value?.hasSerial) {
      errors.push(`Page-2 file serial.c missing in directory 设计文档: ${JSON.stringify(serialRes.result?.value)}`);
    }
    if ((serialRes.result?.value?.padLeft || 0) < 28) {
      errors.push(`Knowledge sidebar search input paddingLeft too small: ${serialRes.result?.value?.padLeft} < 28`);
    }

    const totalIssues = report.reduce((s, r) => s + r.issues.length, 0);
    const totalChecked = report.reduce((s, r) => s + r.checked, 0);
    const overflows = report.filter((r) => r.overflowX);
    console.log(JSON.stringify({ totalChecked, totalIssues, overflows: overflows.length, consoleErrors: errors, report }, null, 2));
    if (errors.length > 0 || overflows.length > 0 || totalIssues > 0) {
      process.exitCode = 1;
    }
  } finally {
    try { ws?.close(); } catch {}
    chrome.kill('SIGTERM');
    server.close();
  }
}

await main();
