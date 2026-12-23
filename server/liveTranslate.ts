import type http from 'node:http';
import { GoogleGenAI, Modality, type LiveConnectConfig } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { SUPPORTED_LANGUAGES, normalizeLanguageCode } from '../src/lib/languages.ts';

export const LIVE_TRANSLATE_MODEL = 'gemini-4-live-translate';
export const LIVE_TRANSLATE_WS_PATH = '/api/live-translate';

const MAX_WS_PAYLOAD_BYTES = 256 * 1024;
const MAX_AUDIO_BASE64_LENGTH = 160 * 1024;

export interface TargetLanguageOption {
  code: string;
  label: string;
}

export const SUPPORTED_TARGET_LANGUAGES: readonly TargetLanguageOption[] =
  SUPPORTED_LANGUAGES.map((item) => ({
    code: item.code,
    label: item.label,
  }));

export const PRESET_VOICES = [
  'Zephyr',
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Aoede',
] as const;

export type PresetVoice = (typeof PRESET_VOICES)[number];

const ALLOWED_PRESET_VOICES = new Set<string>(PRESET_VOICES);

const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';

// Dedicated v1beta Live API client created once at module scope.
const liveAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export function isLiveTranslateConfigured(): boolean {
  return apiKey.length > 0;
}

export function normalizeTargetLanguage(raw: string | null | undefined): string | null {
  return normalizeLanguageCode(raw, 'hi');
}

export function normalizePresetVoice(raw: string | null | undefined): PresetVoice | undefined | null {
  if (!raw || raw.trim() === '' || raw.trim().toLowerCase() === 'mirror') {
    return undefined;
  }
  const trimmed = raw.trim();
  return ALLOWED_PRESET_VOICES.has(trimmed) ? (trimmed as PresetVoice) : null;
}

export interface TranslateConfigInput {
  targetLanguageCode: string;
  voiceName?: PresetVoice;
  echoTargetLanguage?: boolean;
}

export function buildTranslateConfig(input: TranslateConfigInput): LiveConnectConfig {
  const config: LiveConnectConfig = {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    translationConfig: {
      targetLanguageCode: input.targetLanguageCode,
      echoTargetLanguage: Boolean(input.echoTargetLanguage),
    },
  };

  if (input.voiceName) {
    config.speechConfig = {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: input.voiceName,
        },
      },
    };
  }

  return config;
}

function isOriginAllowed(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const rawForwarded = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
  const hostHeader = req.headers.host;

  const allowedHosts = new Set<string>();
  if (rawForwarded) {
    for (const part of rawForwarded.split(',')) {
      const candidate = part.trim().toLowerCase();
      if (candidate) allowedHosts.add(candidate);
    }
  }
  if (hostHeader) {
    allowedHosts.add(hostHeader.trim().toLowerCase());
  }

  return allowedHosts.has(originHost);
}

function safeSendJson(socket: WebSocket, payload: Record<string, unknown>): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

interface IncomingAudioPayload {
  audio?: unknown;
}

function isValidBase64Chunk(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > MAX_AUDIO_BASE64_LENGTH) return false;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export function attachLiveTranslateWebSocket(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      pathname = url.pathname;
    } catch {
      return;
    }

    // Only intercept our live-translate WebSocket path; let other upgrades pass through.
    if (pathname !== LIVE_TRANSLATE_WS_PATH) {
      return;
    }

    if (!isOriginAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientSocket: WebSocket, req: http.IncomingMessage) => {
    if (!isLiveTranslateConfigured()) {
      safeSendJson(clientSocket, {
        error: 'Live translation is not configured on the server.',
      });
      clientSocket.close(1011, 'Not configured');
      return;
    }

    const requestUrl = new URL(req.url ?? LIVE_TRANSLATE_WS_PATH, 'http://localhost');
    const targetLanguageCode = normalizeTargetLanguage(requestUrl.searchParams.get('target'));
    if (!targetLanguageCode) {
      safeSendJson(clientSocket, { error: 'Unsupported target language.' });
      clientSocket.close(1008, 'Invalid target language');
      return;
    }

    const voiceName = normalizePresetVoice(requestUrl.searchParams.get('voice'));
    if (voiceName === null) {
      safeSendJson(clientSocket, { error: 'Unsupported voice selection.' });
      clientSocket.close(1008, 'Invalid voice');
      return;
    }

    const echoTargetLanguage = requestUrl.searchParams.get('echo') === '1';

    let closed = false;
    let sentReady = false;
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const sendReadyOnce = () => {
      if (closed || sentReady) return;
      sentReady = true;
      safeSendJson(clientSocket, { ready: true, targetLanguageCode });
    };

    const teardown = () => {
      if (closed) return;
      closed = true;
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close race on already-terminated session.
        }
        session = null;
      }
      if (
        clientSocket.readyState === WebSocket.OPEN ||
        clientSocket.readyState === WebSocket.CONNECTING
      ) {
        clientSocket.close();
      }
    };

    clientSocket.on('close', teardown);
    clientSocket.on('error', teardown);

    try {
      const config = buildTranslateConfig({
        targetLanguageCode,
        voiceName,
        echoTargetLanguage,
      });

      session = await liveAi.live.connect({
        model: LIVE_TRANSLATE_MODEL,
        config,
        callbacks: {
          onopen: () => {
            sendReadyOnce();
          },
          onmessage: (message) => {
            if (closed) return;
            const serverContent = message.serverContent;
            if (!serverContent) return;

            const inputTranscript = serverContent.inputTranscription?.text;
            if (inputTranscript) {
              safeSendJson(clientSocket, { inputTranscript });
            }

            const outputTranscript = serverContent.outputTranscription?.text;
            if (outputTranscript) {
              safeSendJson(clientSocket, { outputTranscript });
            }

            const parts = serverContent.modelTurn?.parts;
            if (Array.isArray(parts)) {
              for (const part of parts) {
                const audioData = part.inlineData?.data;
                if (typeof audioData === 'string' && audioData.length > 0) {
                  safeSendJson(clientSocket, { audio: audioData });
                }
              }
            }

            if (serverContent.interrupted) {
              safeSendJson(clientSocket, { interrupted: true });
            }
          },
          onerror: (event) => {
            if (closed) return;
            const msg =
              event && typeof event === 'object' && 'message' in event && typeof event.message === 'string'
                ? event.message
                : 'Translation stream encountered an error.';
            safeSendJson(clientSocket, { error: msg });
            teardown();
          },
          onclose: () => {
            teardown();
          },
        },
      });

      if (closed) {
        try {
          session.close();
        } catch {
          // Ignore close race.
        }
        return;
      }

      // Send ready signal in case onopen fired synchronously before handler return.
      sendReadyOnce();

      clientSocket.on('message', (rawData, isBinary) => {
        if (closed || !session || isBinary) return;

        let parsed: IncomingAudioPayload;
        try {
          const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
          parsed = JSON.parse(text) as IncomingAudioPayload;
        } catch {
          safeSendJson(clientSocket, { error: 'Invalid audio message format.' });
          return;
        }

        if (!isValidBase64Chunk(parsed.audio)) {
          return;
        }

        try {
          session.sendRealtimeInput({
            audio: {
              data: parsed.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          safeSendJson(clientSocket, { error: 'Failed to forward audio to translator.' });
          teardown();
        }
      });
    } catch (err) {
      if (!closed) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to start live translation session.';
        safeSendJson(clientSocket, { error: message });
        teardown();
      }
    }
  });

  return wss;
}
