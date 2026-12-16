import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Type,
  type FunctionDeclaration,
} from '@google/genai';
import { executeNativeWindowsAction, isNativeWindowsHost } from './server/windowsOs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getApiKey(): string {
  return process.env.GEMINI_API_KEY || '';
}

const ai = new GoogleGenAI({
  apiKey: getApiKey(),
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ContextMemory {
  id: string;
  fact: string;
  category: string;
}

interface ContextTask {
  id: string;
  title: string;
  priority: string;
  status: string;
  dueDate: string;
}

interface ContextNote {
  id: string;
  title: string;
  topic: string;
}

interface ContextSnapshot {
  memories?: ContextMemory[];
  tasks?: ContextTask[];
  notes?: ContextNote[];
}

export interface ClientAction {
  type:
    | 'save_memory'
    | 'create_task'
    | 'complete_task'
    | 'save_note'
    | 'play_music'
    | 'thumbnail_generated'
    | 'web_results'
    | 'standby_jarvis'
    | 'request_vision';
  payload: Record<string, unknown>;
}

let cachedBritishVoiceId: string | null = null;

function safeErrorSummary(err: unknown): string {
  if (err instanceof Error) {
    const status = (err as { statusCode?: number; status?: number }).statusCode ?? (err as { status?: number }).status;
    return status ? `[HTTP ${status}] ${err.message.slice(0, 240)}` : err.message.slice(0, 240);
  }
  return String(err).slice(0, 240);
}

async function resolveJarvisVoiceId(requestedVoice?: string): Promise<string> {
  if (requestedVoice && requestedVoice !== 'auto') {
    return requestedVoice;
  }
  if (cachedBritishVoiceId) {
    return cachedBritishVoiceId;
  }
  try {
    const { voices = [] } = await liveAi.voices.list({
      type: ['prebuilt'],
      language_code: ['en-GB'],
      gender: ['male'],
      page_size: 25,
    });
    if (voices.length > 0) {
      const preferred =
        voices.find((v) =>
          `${v.display_name || ''} ${v.description || ''}`
            .toLowerCase()
            .match(/crisp|eager|clear|confident/)
        ) ||
        voices.find((v) =>
          `${v.display_name || ''} ${v.description || ''}`
            .toLowerCase()
            .match(/british|warm|articulate/)
        ) ||
        voices[0];
      if (preferred?.id) {
        cachedBritishVoiceId = preferred.id;
        return cachedBritishVoiceId;
      }
    }
  } catch (err) {
    console.warn('Could not list en-GB voices, falling back to Charon:', safeErrorSummary(err));
  }
  cachedBritishVoiceId = 'Charon';
  return cachedBritishVoiceId;
}

function buildJarvisSystemInstruction(context?: ContextSnapshot, currentTime?: string): string {
  const memoriesText =
    context?.memories && context.memories.length > 0
      ? context.memories
          .slice(0, 25)
          .map((m) => `- [${m.category}] ${m.fact}`)
          .join('\n')
      : 'None stored yet.';

  const pendingTasks = (context?.tasks ?? []).filter((t) => t.status === 'pending');
  const tasksText =
    pendingTasks.length > 0
      ? pendingTasks
          .slice(0, 20)
          .map(
            (t) =>
              `- (id: ${t.id}) [${t.priority}] ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ''}`
          )
          .join('\n')
      : 'No pending tasks.';

  const notesText =
    context?.notes && context.notes.length > 0
      ? context.notes
          .slice(0, 15)
          .map((n) => `- ${n.title} [${n.topic || 'general'}]`)
          .join('\n')
      : 'No notes saved yet.';

  return [
    'You are JARVIS, a refined, hyper-capable, subtly witty British AI assistant.',
    'Speak at a brisk, energetic, natural conversational pace—keep replies punchy (1 to 2 crisp sentences) without slow pauses or drawn-out phrasing.',
    currentTime ? `Current user local time: ${currentTime}` : '',
    '',
    'USER PERSISTENT MEMORY:',
    memoriesText,
    '',
    'USER PENDING TASKS:',
    tasksText,
    '',
    'USER SAVED NOTES:',
    notesText,
    '',
    'TOOLS & HONESTY RULES:',
    '- Always use your tools immediately when asked to perform an action:',
    '  * `play_music`: play, pause, skip, or stop built-in background music inside JARVIS.',
    '  * `generate_thumbnail`: design and display a 1280x720 YouTube/video thumbnail with PNG export.',
    '  * `search_web`: look up live facts, news, weather, or answers from Google.',
    '  * `save_memory`, `create_task`, `complete_task`, `save_note`: update persistent memory, tasks, and notes.',
    '  * `request_vision`: prompt camera or screen sharing when the user wants you to see their screen.',
    isNativeWindowsHost()
      ? '  * `windows_os_action`: execute real Windows OS commands directly on this Windows PC: get_active_windows, launch_app, open_url (including YouTube/Google search queries), scroll_screen, mouse_click, press_hotkey, type_text, copy_to_clipboard, whatsapp_action (message/call/open), draft_email, lock_pc, shutdown_pc, cancel_shutdown, or media/volume controls.'
      : '  * `windows_os_action`: execute real Windows OS commands (get_active_windows, launch_app, open_url, scroll_screen, mouse_click, press_hotkey, type_text, whatsapp_action, draft_email, lock_pc, shutdown_pc, cancel_shutdown, or media/volume controls) via the user’s local Windows Bridge if running.',
    '  * `standby_jarvis`: put JARVIS into standby.',
    isNativeWindowsHost()
      ? '- Native Windows OS integration is ACTIVE on this PC—execute Windows commands immediately when asked. Always report honestly what happened (e.g. if WhatsApp opened a chat ready for the user to click Call or Send, state that clearly).'
      : '- HONESTY: If `windows_os_action` reports `bridgeOffline: true`, never pretend the OS action succeeded—tell the user clearly that the Windows Bridge is not connected yet and invite them to click "Windows Bridge" in the top bar to run it on their PC.',
  ]
    .filter(Boolean)
    .join('\n');
}

function sanitizeSvg(raw: string): string {
  const match = raw.match(/<svg[\s\S]*<\/svg>/i);
  const svg = match ? match[0] : raw;
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

function buildFallbackThumbnailSvg(title: string, subtitle: string, style: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const accent =
    style === 'gaming'
      ? '#22D3EE'
      : style === 'bold'
      ? '#F59E0B'
      : style === 'minimal'
      ? '#93C5FD'
      : '#38BDF8';
  const words = title.split(/\s+/).filter(Boolean);
  const line1 = words.slice(0, 3).join(' ');
  const line2 = words.slice(3, 6).join(' ');

  return `<svg viewBox="0 0 1280 720" xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#040814"/>
        <stop offset="55%" stop-color="#0B1E3D"/>
        <stop offset="100%" stop-color="#030916"/>
      </linearGradient>
      <radialGradient id="glow" cx="78%" cy="48%" r="48%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#bg)"/>
    <rect width="1280" height="720" fill="url(#glow)"/>
    <circle cx="965" cy="360" r="205" fill="none" stroke="${accent}" stroke-width="4" opacity="0.65"/>
    <circle cx="965" cy="360" r="145" fill="none" stroke="#BAE6FD" stroke-width="2" stroke-dasharray="14 10" opacity="0.8"/>
    <polygon points="965,240 1070,300 1070,420 965,480 860,420 860,300" fill="none" stroke="${accent}" stroke-width="3" opacity="0.85"/>
    <text x="84" y="295" fill="#FFFFFF" font-family="Arial Black, Impact, sans-serif" font-size="88" font-weight="900">${esc(line1 || title.slice(0, 24))}</text>
    ${line2 ? `<text x="84" y="395" fill="${accent}" font-family="Arial Black, Impact, sans-serif" font-size="82" font-weight="900">${esc(line2)}</text>` : ''}
    ${subtitle ? `<text x="84" y="${line2 ? 475 : 385}" fill="#CBD5E1" font-family="Arial, sans-serif" font-size="36" font-weight="700">${esc(subtitle.slice(0, 52))}</text>` : ''}
  </svg>`;
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes('503') || msg.includes('unavailable') || msg.includes('high demand');
      if (!isTransient || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function generateThumbnailSvg(args: Record<string, unknown>): Promise<{
  title: string;
  subtitle: string;
  topic: string;
  svg: string;
}> {
  const title = String(args.title ?? 'New Video').trim().slice(0, 90);
  const subtitle = String(args.subtitle ?? '').trim().slice(0, 120);
  const topic = String(args.topic ?? title).trim().slice(0, 200);
  const style = String(args.style ?? 'cinematic').trim().slice(0, 40);

  try {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          'Design a bold, high-CTR 1280x720 YouTube video thumbnail as a single self-contained SVG.',
          `Video Title/Hook text to render prominently: "${title}"`,
          subtitle ? `Secondary badge/kicker text: "${subtitle}"` : '',
          `Topic & visual subject: "${topic}"`,
          `Visual style: "${style}"`,
          '',
          'Requirements:',
          '- Root <svg viewBox="0 0 1280 720" xmlns="http://www.w3.org/2000/svg" width="1280" height="720">',
          '- Dramatic multi-stop radial/linear gradients, crisp geometric or illustrative vector focal graphic related to the topic on one side, and massive high-contrast sans-serif typography on the other.',
          '- Use clean standard system fonts (Arial Black, Impact, Helvetica Neue, sans-serif) with strong drop shadows or dark scrims so text is ultra-legible.',
          '- Do NOT include <script>, external image URLs, or foreignObject.',
          '- Return ONLY the raw <svg>...</svg> markup.',
        ]
          .filter(Boolean)
          .join('\n'),
        store: false,
      })
    );

    const rawText = interaction.output_text || '';
    const svg = sanitizeSvg(rawText);
    if (svg.includes('<svg')) {
      return { title, subtitle, topic, svg };
    }
  } catch (err) {
    console.warn('Gemini thumbnail generation fallback:', safeErrorSummary(err));
  }

  return {
    title,
    subtitle,
    topic,
    svg: buildFallbackThumbnailSvg(title, subtitle, style),
  };
}

async function runWebSearch(queryText: string): Promise<{
  ok: boolean;
  answer: string;
  citations: Array<{ url: string; title?: string }>;
}> {
  try {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: queryText,
        tools: [{ type: 'google_search' }],
        store: false,
      })
    );

    const citationsMap = new Map<string, { url: string; title?: string }>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                citationsMap.set(ann.url, { url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    return {
      ok: true,
      answer: interaction.output_text || 'No results returned.',
      citations: Array.from(citationsMap.values()),
    };
  } catch (err) {
    console.warn('Google Search grounding unavailable, using model fallback:', safeErrorSummary(err));
    try {
      const fallback = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Live web search quota is temporarily unavailable. Answer concisely if possible, or note if real-time data is required: ${queryText}`,
        store: false,
      });
      return {
        ok: true,
        answer: fallback.output_text || 'Live search is temporarily limited on this API key.',
        citations: [],
      };
    } catch (fallbackErr) {
      console.warn('Web search fallback unavailable:', safeErrorSummary(fallbackErr));
      return {
        ok: false,
        answer: 'Live web search quota is temporarily reached on this API key. Please try again shortly.',
        citations: [],
      };
    }
  }
}

type BridgeCaller = (action: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;

async function executeLiveTool(
  name: string,
  args: Record<string, unknown>,
  context: ContextSnapshot | undefined,
  callBridge: BridgeCaller
): Promise<{ output: Record<string, unknown>; clientActions: ClientAction[] }> {
  const clientActions: ClientAction[] = [];

  try {
    switch (name) {
      case 'save_memory': {
        const fact = String(args.fact ?? '').trim().slice(0, 1000);
        const rawCat = String(args.category ?? 'fact');
        const category = ['preference', 'fact', 'workflow', 'context'].includes(rawCat)
          ? rawCat
          : 'fact';
        const pinned = Boolean(args.pinned ?? false);
        if (!fact) return { output: { ok: false, error: 'Memory fact is empty.' }, clientActions };
        clientActions.push({
          type: 'save_memory',
          payload: { fact, category, pinned, source: 'assistant' },
        });
        return { output: { ok: true, saved: { fact, category, pinned } }, clientActions };
      }

      case 'create_task': {
        const title = String(args.title ?? '').trim().slice(0, 200);
        const rawPriority = String(args.priority ?? 'medium');
        const priority = ['low', 'medium', 'high'].includes(rawPriority) ? rawPriority : 'medium';
        const dueDate = String(args.dueDate ?? '').trim().slice(0, 40);
        const notes = String(args.notes ?? '').trim().slice(0, 2000);
        if (!title) return { output: { ok: false, error: 'Task title is empty.' }, clientActions };
        clientActions.push({
          type: 'create_task',
          payload: { title, priority, dueDate, notes },
        });
        return { output: { ok: true, created: { title, priority, dueDate } }, clientActions };
      }

      case 'complete_task': {
        const taskId = String(args.taskId ?? '').trim();
        const titleQuery = String(args.titleQuery ?? '').trim().toLowerCase();
        const tasks = context?.tasks ?? [];
        const match =
          tasks.find((t) => t.id === taskId) ||
          tasks.find(
            (t) =>
              t.status === 'pending' && titleQuery && t.title.toLowerCase().includes(titleQuery)
          );
        clientActions.push({
          type: 'complete_task',
          payload: { taskId: match?.id || taskId, titleQuery },
        });
        return {
          output: { ok: true, completedTitle: match?.title || titleQuery || taskId },
          clientActions,
        };
      }

      case 'save_note': {
        const title = String(args.title ?? '').trim().slice(0, 200);
        const content = String(args.content ?? '').trim().slice(0, 15000);
        const topic = String(args.topic ?? 'General').trim().slice(0, 60);
        if (!title) return { output: { ok: false, error: 'Note title is empty.' }, clientActions };
        clientActions.push({
          type: 'save_note',
          payload: { title, content, topic },
        });
        return { output: { ok: true, savedNote: { title, topic } }, clientActions };
      }

      case 'play_music': {
        const action = String(args.action ?? 'play').toLowerCase();
        const rawGenre = String(args.genre ?? 'cinematic').toLowerCase();
        const genre = ['lofi', 'cinematic', 'synthwave', 'ambient', 'jazz'].includes(rawGenre)
          ? rawGenre
          : 'cinematic';
        clientActions.push({
          type: 'play_music',
          payload: { action, genre },
        });
        return {
          output: {
            ok: true,
            status: action === 'pause' || action === 'stop' ? action : 'playing',
            genre,
          },
          clientActions,
        };
      }

      case 'generate_thumbnail': {
        const thumb = await generateThumbnailSvg(args);
        clientActions.push({
          type: 'thumbnail_generated',
          payload: thumb,
        });
        return {
          output: {
            ok: true,
            message: `Generated 1280x720 thumbnail "${thumb.title}" and displayed it in the workspace with PNG download.`,
          },
          clientActions,
        };
      }

      case 'search_web': {
        const q = String(args.query ?? '').trim();
        if (!q) return { output: { ok: false, error: 'Empty search query.' }, clientActions };
        const res = await runWebSearch(q);
        if (res.citations.length > 0) {
          clientActions.push({
            type: 'web_results',
            payload: { query: q, citations: res.citations.slice(0, 6) },
          });
        }
        return {
          output: { ok: res.ok, answer: res.answer, citations: res.citations },
          clientActions,
        };
      }

      case 'request_vision': {
        const mode = ['screen', 'camera', 'off'].includes(String(args.mode))
          ? String(args.mode)
          : 'screen';
        clientActions.push({
          type: 'request_vision',
          payload: { mode },
        });
        return {
          output: {
            ok: true,
            mode,
            message:
              mode === 'off'
                ? 'Disabled visual feed.'
                : `Prompted user browser to share ${mode} feed.`,
          },
          clientActions,
        };
      }

      case 'windows_os_action': {
        const osAction = String(args.action ?? '').trim();
        const params: Record<string, unknown> = { ...args };
        delete params.action;
        const res = isNativeWindowsHost()
          ? await executeNativeWindowsAction(osAction, params)
          : await callBridge(osAction, params);
        return { output: res, clientActions };
      }

      case 'standby_jarvis': {
        clientActions.push({ type: 'standby_jarvis', payload: {} });
        return { output: { ok: true, status: 'standby' }, clientActions };
      }

      default:
        return { output: { ok: false, error: `Unknown tool: ${name}` }, clientActions };
    }
  } catch (err) {
    console.error(`Error executing tool "${name}":`, safeErrorSummary(err));
    return {
      output: {
        ok: false,
        error: err instanceof Error ? err.message : 'Tool execution encountered an error.',
      },
      clientActions,
    };
  }
}

const LIVE_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'play_music',
    description:
      'Play, pause, switch, or stop synthesized background music inside JARVIS when the user asks for music.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'play, pause, stop, or next.' },
        genre: {
          type: Type.STRING,
          description: 'Music mood: lofi, cinematic, synthwave, ambient, or jazz.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'generate_thumbnail',
    description:
      'Create a custom 1280x720 YouTube or video thumbnail and display it on screen with PNG export.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Bold headline text to place on the thumbnail.' },
        subtitle: { type: Type.STRING, description: 'Optional short kicker or badge text.' },
        topic: { type: Type.STRING, description: 'What the video and visual artwork should depict.' },
        style: {
          type: Type.STRING,
          description: 'Visual aesthetic such as cinematic, tech, gaming, minimal, or bold.',
        },
      },
      required: ['title', 'topic'],
    },
  },
  {
    name: 'search_web',
    description: 'Search Google for live news, weather, current events, or real-time facts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search query.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'save_memory',
    description: 'Remember a user preference, personal fact, or workflow instruction long-term.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fact: { type: Type.STRING },
        category: { type: Type.STRING, description: 'preference, fact, workflow, or context.' },
        pinned: { type: Type.BOOLEAN },
      },
      required: ['fact', 'category'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a task or reminder for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        priority: { type: Type.STRING, description: 'low, medium, or high.' },
        dueDate: { type: Type.STRING },
        notes: { type: Type.STRING },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark an existing task as completed.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING },
        titleQuery: { type: Type.STRING },
      },
    },
  },
  {
    name: 'save_note',
    description: 'Save a structured note or code snippet for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
        topic: { type: Type.STRING },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'request_vision',
    description: 'Enable screen sharing or camera vision so JARVIS can see what the user is working on.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: 'screen, camera, or off.' },
      },
      required: ['mode'],
    },
  },
  {
    name: 'windows_os_action',
    description:
      'Execute a real Windows OS command: track active windows, launch apps, open websites/YouTube searches, scroll screen, click mouse, press hotkeys, type/copy text, open WhatsApp chat/call/draft, draft email, lock/shut down PC, or control volume/media.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            'One of: get_active_windows, launch_app, open_url, scroll_screen, mouse_click, press_hotkey, type_text, copy_to_clipboard, whatsapp_action, draft_email, lock_pc, shutdown_pc, cancel_shutdown, media_play_pause, media_next, vol_up, vol_down, vol_mute.',
        },
        appName: {
          type: Type.STRING,
          description: 'App name or site shortcut for launch_app (e.g. notepad, chrome, code, calc, spotify, whatsapp, youtube).',
        },
        url: {
          type: Type.STRING,
          description: 'Website URL or site shortcut (youtube, google, gmail, github) for open_url.',
        },
        query: {
          type: Type.STRING,
          description: 'Search query when opening YouTube or Google via open_url.',
        },
        direction: {
          type: Type.STRING,
          description: 'Scroll direction for scroll_screen: down, up, left, or right.',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Scroll wheel steps (1-25, default 5; use 10-15 for "a lot") for scroll_screen.',
        },
        button: {
          type: Type.STRING,
          description: 'Mouse button for mouse_click: left, right, or double.',
        },
        keys: {
          type: Type.STRING,
          description: 'Hotkey combo for press_hotkey, e.g. ctrl+c, ctrl+v, ctrl+t, ctrl+w, alt+tab, win+d, enter, space, escape, f11.',
        },
        text: {
          type: Type.STRING,
          description: 'Text to type into active window (type_text) or copy to clipboard (copy_to_clipboard).',
        },
        pressEnter: {
          type: Type.BOOLEAN,
          description: 'Whether to press Enter after typing text in type_text.',
        },
        mode: {
          type: Type.STRING,
          description: 'For whatsapp_action: message, call, or open.',
        },
        contact: {
          type: Type.STRING,
          description: 'Contact name for whatsapp_action.',
        },
        phone: {
          type: Type.STRING,
          description: 'Optional phone number with country code (e.g. +15551234567) for whatsapp_action.',
        },
        message: {
          type: Type.STRING,
          description: 'Drafted message text for whatsapp_action.',
        },
        to: {
          type: Type.STRING,
          description: 'Recipient email address for draft_email.',
        },
        subject: {
          type: Type.STRING,
          description: 'Email subject for draft_email.',
        },
        body: {
          type: Type.STRING,
          description: 'Email body text for draft_email.',
        },
        openMailApp: {
          type: Type.BOOLEAN,
          description: 'Whether draft_email should open the default Windows mail app (default true).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'standby_jarvis',
    description: 'Put JARVIS into standby mode when the user says goodbye or go to sleep.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

function classifyGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API access was denied. Please check your GEMINI_API_KEY in the Settings > Secrets panel.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Gemini quota or rate limit reached. Wait a moment and retry.',
    };
  }
  if (msg.includes('503') || msg.includes('high demand') || msg.includes('unavailable')) {
    return {
      status: 503,
      message: 'Gemini is temporarily busy due to high demand. Please try again in a moment.',
    };
  }
  return { status: 500, message: msg || 'Unexpected error communicating with Gemini.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(getApiKey()),
      nativeWindowsOs: isNativeWindowsHost(),
    });
  });

  app.post('/api/windows/test', async (_req, res) => {
    if (!isNativeWindowsHost()) {
      res.status(400).json({ ok: false, nativeWindowsOs: false, error: 'Server is not running on Windows.' });
      return;
    }
    const result = await executeNativeWindowsAction('get_active_windows', {});
    res.json({ ...result, nativeWindowsOs: true });
  });

  app.get('/api/voices', async (_req, res) => {
    try {
      const resolvedDefault = await resolveJarvisVoiceId('auto');
      const { voices = [] } = await liveAi.voices.list({
        type: ['prebuilt'],
        language_code: ['en-GB'],
        gender: ['male'],
        page_size: 12,
      });
      res.json({
        defaultVoiceId: resolvedDefault,
        voices: voices.map((v) => ({
          id: v.id,
          name: v.display_name || v.id,
          description: v.description || '',
        })),
      });
    } catch {
      res.json({
        defaultVoiceId: 'Charon',
        voices: [
          { id: 'Charon', name: 'Charon', description: 'Deep, composed male voice' },
          { id: 'Fenrir', name: 'Fenrir', description: 'Warm, grounded male voice' },
          { id: 'Zephyr', name: 'Zephyr', description: 'Clear conversational voice' },
        ],
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let latestContext: ContextSnapshot = {};
    let isClosed = false;
    const pendingBridgeRequests = new Map<
      string,
      { resolve: (val: Record<string, unknown>) => void; timer: NodeJS.Timeout }
    >();

    const safeSend = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const callBridge: BridgeCaller = (action, params) => {
      return new Promise((resolve) => {
        if (isClosed || clientWs.readyState !== WebSocket.OPEN) {
          resolve({ ok: false, bridgeOffline: true, error: 'Client WebSocket closed.' });
          return;
        }
        const requestId = `br_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const timer = setTimeout(() => {
          pendingBridgeRequests.delete(requestId);
          resolve({
            ok: false,
            bridgeOffline: true,
            error: 'Windows Companion Bridge did not respond in time.',
          });
        }, 4000);

        pendingBridgeRequests.set(requestId, { resolve, timer });
        safeSend({ type: 'bridge_request', requestId, action, params });
      });
    };

    clientWs.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'bridge_response' && msg.requestId) {
          const pending = pendingBridgeRequests.get(String(msg.requestId));
          if (pending) {
            clearTimeout(pending.timer);
            pendingBridgeRequests.delete(String(msg.requestId));
            pending.resolve((msg.result ?? { ok: false }) as Record<string, unknown>);
          }
          return;
        }

        if (msg.type === 'start') {
          if (!getApiKey()) {
            safeSend({ type: 'error', message: 'GEMINI_API_KEY is not configured.' });
            return;
          }
          latestContext = msg.contextSnapshot ?? {};
          const voiceName = await resolveJarvisVoiceId(msg.voice);
          const systemInstruction = buildJarvisSystemInstruction(latestContext, msg.currentTime);

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              tools: [{ functionDeclarations: LIVE_FUNCTION_DECLARATIONS }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                safeSend({
                  type: 'connected',
                  voice: voiceName,
                  nativeWindowsOs: isNativeWindowsHost(),
                });
              },
              onmessage: async (message: LiveServerMessage) => {
                try {
                  const sc = message.serverContent;
                  if (sc?.inputTranscription?.text) {
                    safeSend({ type: 'input_transcript', text: sc.inputTranscription.text });
                  }
                  if (sc?.outputTranscription?.text) {
                    safeSend({ type: 'output_transcript', text: sc.outputTranscription.text });
                  }
                  for (const part of sc?.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      safeSend({ type: 'audio', data: part.inlineData.data });
                    }
                  }
                  if (sc?.interrupted) {
                    safeSend({ type: 'interrupted' });
                  }
                  if (sc?.turnComplete) {
                    safeSend({ type: 'turn_complete' });
                  }
                  if (message.toolCall?.functionCalls?.length) {
                    const responses = await Promise.all(
                      message.toolCall.functionCalls.map(async (call) => {
                        const args = (call.args ?? {}) as Record<string, unknown>;
                        const { output, clientActions } = await executeLiveTool(
                          call.name || '',
                          args,
                          latestContext,
                          callBridge
                        );
                        for (const action of clientActions) {
                          safeSend({ type: 'client_action', action });
                        }
                        safeSend({
                          type: 'tool_event',
                          name: call.name,
                          args,
                          result: output,
                        });
                        return {
                          id: call.id,
                          name: call.name,
                          response: output,
                        };
                      })
                    );
                    liveSession?.sendToolResponse({ functionResponses: responses });
                  }
                } catch (cbErr) {
                  console.error('Error inside Live onmessage:', safeErrorSummary(cbErr));
                }
              },
              onerror: (err) => {
                const classified = classifyGeminiError(err);
                safeSend({
                  type: 'error',
                  message: classified.message,
                });
              },
              onclose: (ev) => {
                if (ev?.code && ev.code !== 1000 && ev.code !== 1005 && ev.reason) {
                  const classified = classifyGeminiError(new Error(ev.reason));
                  safeSend({ type: 'error', message: classified.message });
                } else {
                  safeSend({ type: 'disconnected' });
                }
              },
            },
          });

          if (msg.autoGreet !== false) {
            liveSession.sendRealtimeInput({
              text: 'The user has just opened JARVIS. Greet them immediately in your crisp British voice, confirm systems are online, and ask how you may be of service.',
            });
          }
        } else if (msg.type === 'audio' && liveSession && msg.data) {
          liveSession.sendRealtimeInput({
            audio: { data: String(msg.data), mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && liveSession && msg.data) {
          liveSession.sendRealtimeInput({
            video: { data: String(msg.data), mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'context_update' && liveSession) {
          latestContext = msg.contextSnapshot ?? latestContext;
          liveSession.sendContextUpdate({
            systemInstruction: buildJarvisSystemInstruction(latestContext, msg.currentTime),
          });
        } else if (msg.type === 'stop') {
          liveSession?.close();
          liveSession = null;
        }
      } catch (err) {
        console.error('WebSocket /ws/live error:', safeErrorSummary(err));
        const classified = classifyGeminiError(err);
        safeSend({ type: 'error', message: classified.message });
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      for (const [, pending] of pendingBridgeRequests) {
        clearTimeout(pending.timer);
      }
      pendingBridgeRequests.clear();
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
