import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Mic, MicOff, Trash2, Volume2 } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../lib/languages.ts';

const TARGET_LANGUAGES = SUPPORTED_LANGUAGES;

const PRESET_VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede'] as const;

type ConnectionState = 'idle' | 'connecting' | 'live' | 'disconnected';

interface ServerMessage {
  ready?: boolean;
  targetLanguageCode?: string;
  inputTranscript?: string;
  outputTranscript?: string;
  audio?: string;
  interrupted?: boolean;
  error?: string;
}

function float32ToPcm16Base64(input: Float32Array): string {
  const pcm16 = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const s = Math.max(-1, Math.min(1, input[i]));
    pcm16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function pcm24Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i += 1) {
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

function statusLabel(state: ConnectionState): string {
  if (state === 'connecting') return 'Connecting…';
  if (state === 'live') return 'Listening & translating';
  if (state === 'disconnected') return 'Disconnected';
  return 'Idle';
}

export function LiveTranslatePage() {
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [targetLang, setTargetLang] = useState<string>('hi');
  const [voiceName, setVoiceName] = useState<string>('mirror');
  const [echoTarget, setEchoTarget] = useState<boolean>(false);
  const [status, setStatus] = useState<ConnectionState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [originalText, setOriginalText] = useState<string>('');
  const [translatedText, setTranslatedText] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'original' | 'translated' | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionActiveRef = useRef<boolean>(false);
  const userStoppedRef = useRef<boolean>(false);

  const clearPlaybackQueue = useCallback(() => {
    for (const node of activeSourcesRef.current) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped audio nodes.
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const stopResources = useCallback(
    (nextState: ConnectionState) => {
      sessionActiveRef.current = false;
      clearPlaybackQueue();

      if (processorRef.current) {
        processorRef.current.onaudioprocess = null;
        try {
          processorRef.current.disconnect();
        } catch {
          // Ignore disconnect errors.
        }
        processorRef.current = null;
      }
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore disconnect errors.
        }
        sourceNodeRef.current = null;
      }
      if (gainRef.current) {
        try {
          gainRef.current.disconnect();
        } catch {
          // Ignore disconnect errors.
        }
        gainRef.current = null;
      }
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          track.stop();
        }
        mediaStreamRef.current = null;
      }
      if (micCtxRef.current) {
        const ctx = micCtxRef.current;
        micCtxRef.current = null;
        void ctx.close().catch(() => {});
      }
      if (playCtxRef.current) {
        const ctx = playCtxRef.current;
        playCtxRef.current = null;
        void ctx.close().catch(() => {});
      }
      if (wsRef.current) {
        const socket = wsRef.current;
        wsRef.current = null;
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
          socket.close();
        }
      }
      setStatus(nextState);
    },
    [clearPlaybackQueue],
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/live-translate/status')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Status unavailable'))))
      .then((data: { configured?: boolean }) => {
        if (!cancelled) {
          setServerConfigured(Boolean(data.configured));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerConfigured(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      userStoppedRef.current = true;
      stopResources('idle');
    };
  }, [stopResources]);

  const schedulePcm24Chunk = useCallback((base64Audio: string) => {
    const playCtx = playCtxRef.current;
    if (!playCtx || playCtx.state === 'closed') return;

    if (playCtx.state === 'suspended') {
      void playCtx.resume().catch(() => {});
    }

    const samples = pcm24Base64ToFloat32(base64Audio);
    if (samples.length === 0) return;

    const buffer = playCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);

    const source = playCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(playCtx.destination);

    const startAt = Math.max(nextStartTimeRef.current, playCtx.currentTime);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
    source.start(startAt);
  }, []);

  const handleStart = async () => {
    if (sessionActiveRef.current || status === 'connecting') return;
    if (serverConfigured === false) {
      setError('Live translation is not configured on the server yet.');
      return;
    }

    setError(null);
    userStoppedRef.current = false;
    setStatus('connecting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setError('Microphone access is not available in this browser.');
      setStatus('idle');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
    } catch {
      setError('Microphone permission was denied. Allow microphone access to start translating.');
      setStatus('idle');
      return;
    }

    mediaStreamRef.current = stream;

    try {
      const micCtx = new AudioContext({ sampleRate: 16000 });
      const playCtx = new AudioContext({ sampleRate: 24000 });
      micCtxRef.current = micCtx;
      playCtxRef.current = playCtx;
      nextStartTimeRef.current = 0;

      if (micCtx.state === 'suspended') {
        await micCtx.resume();
      }
      if (playCtx.state === 'suspended') {
        await playCtx.resume();
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        target: targetLang,
        echo: echoTarget ? '1' : '0',
      });
      if (voiceName !== 'mirror') {
        params.set('voice', voiceName);
      }

      const socket = new WebSocket(`${protocol}//${window.location.host}/api/live-translate?${params.toString()}`);
      wsRef.current = socket;
      sessionActiveRef.current = true;

      socket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        if (msg.ready) {
          setStatus('live');
        }
        if (typeof msg.inputTranscript === 'string' && msg.inputTranscript.length > 0) {
          setOriginalText((prev) => `${prev}${prev && !prev.endsWith(' ') && !msg.inputTranscript!.startsWith(' ') ? ' ' : ''}${msg.inputTranscript}`);
        }
        if (typeof msg.outputTranscript === 'string' && msg.outputTranscript.length > 0) {
          setTranslatedText((prev) => `${prev}${prev && !prev.endsWith(' ') && !msg.outputTranscript!.startsWith(' ') ? ' ' : ''}${msg.outputTranscript}`);
        }
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          schedulePcm24Chunk(msg.audio);
        }
        if (msg.interrupted) {
          clearPlaybackQueue();
        }
        if (typeof msg.error === 'string' && msg.error.length > 0) {
          setError(msg.error);
          stopResources('disconnected');
        }
      };

      socket.onerror = () => {
        if (!userStoppedRef.current) {
          setError('Could not maintain the live translation connection.');
          stopResources('disconnected');
        }
      };

      socket.onclose = () => {
        if (sessionActiveRef.current && !userStoppedRef.current) {
          stopResources('disconnected');
        }
      };

      const sourceNode = micCtx.createMediaStreamSource(stream);
      const processor = micCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = micCtx.createGain();
      silentGain.gain.value = 0;

      sourceNodeRef.current = sourceNode;
      processorRef.current = processor;
      gainRef.current = silentGain;

      processor.onaudioprocess = (audioEvent) => {
        const activeSocket = wsRef.current;
        if (!sessionActiveRef.current || !activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
          return;
        }
        const channelData = audioEvent.inputBuffer.getChannelData(0);
        const audio = float32ToPcm16Base64(channelData);
        activeSocket.send(JSON.stringify({ audio }));
      };

      sourceNode.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(micCtx.destination);
    } catch {
      setError('Could not initialize audio for live translation.');
      stopResources('disconnected');
    }
  };

  const handleStop = () => {
    userStoppedRef.current = true;
    stopResources('idle');
  };

  const handleCopy = async (key: 'original' | 'translated', text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      setError('Could not copy text to clipboard.');
    }
  };

  const isRunning = status === 'connecting' || status === 'live';
  const activeTargetLabel =
    TARGET_LANGUAGES.find((lang) => lang.code === targetLang)?.label ?? targetLang;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-10 pb-20"
    >
      <div className="max-w-3xl">
        <p className="text-xs text-ink-muted">
          Optional speech-to-speech translator · Audio is never saved by GranthSetu
        </p>
        <h1 className="mt-2 font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-ink">
          Live Translation
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted">
          Speak aloud from a passage or discussion and hear it translated in real time with live transcripts. Audio streams securely through our server only while you keep the microphone running.
        </p>
      </div>

      {serverConfigured === false && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-bronze/40 bg-bronze/10 px-4 py-3 text-sm text-ink"
        >
          Live translation is currently unavailable because the server translation key is not configured.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-bronze/45 bg-bronze/10 px-4 py-3 text-sm text-ink"
        >
          {error}
        </div>
      )}

      {/* Controls */}
      <section className="mt-8 border-y border-hairline py-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-muted">
            <span>Target language ({TARGET_LANGUAGES.length} supported)</span>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              disabled={isRunning}
              className="min-h-[44px] rounded-md border border-hairline bg-surface-elevated px-3 text-sm text-ink focus:border-lapis focus:outline-none disabled:opacity-60"
            >
              {TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-muted">
            <span>Output voice</span>
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              disabled={isRunning}
              className="min-h-[44px] rounded-md border border-hairline bg-surface-elevated px-3 text-sm text-ink focus:border-lapis focus:outline-none disabled:opacity-60"
            >
              <option value="mirror">Mirror speaker voice (default)</option>
              {PRESET_VOICES.map((voice) => (
                <option key={voice} value={voice}>
                  {voice}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2.5 sm:col-span-2 lg:col-span-1 lg:self-end min-h-[44px] rounded-md border border-hairline bg-surface-elevated px-3.5 text-xs font-medium text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={echoTarget}
              onChange={(e) => setEchoTarget(e.target.checked)}
              disabled={isRunning}
              className="h-4 w-4 accent-lapis"
            />
            <span>Echo speech already in {activeTargetLabel.split(' ')[0]}</span>
          </label>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {!isRunning ? (
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={serverConfigured === false}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-lapis px-5 text-sm font-medium text-white dark:text-[#0E0D0B] transition-colors hover:bg-lapis-hover disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>Start translating</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-bronze bg-bronze/15 px-5 text-sm font-medium text-ink transition-colors hover:bg-bronze/25 cursor-pointer"
            >
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setOriginalText('');
              setTranslatedText('');
              setError(null);
            }}
            disabled={!originalText && !translatedText && !error}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-surface-elevated px-4 text-xs font-medium text-ink-muted hover:text-ink hover:border-lapis disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear transcripts</span>
          </button>

          <span
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              status === 'live'
                ? 'text-lapis'
                : status === 'connecting'
                  ? 'text-bronze'
                  : 'text-ink-muted'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'live'
                  ? 'bg-lapis'
                  : status === 'connecting'
                    ? 'bg-bronze animate-pulse'
                    : 'bg-hairline'
              }`}
              aria-hidden="true"
            />
            {statusLabel(status)}
          </span>
        </div>
      </section>

      {/* Side-by-side transcripts */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="flex flex-col rounded-lg border border-hairline bg-surface-elevated p-5 min-h-[220px]">
          <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
            <h2 className="font-serif text-lg font-semibold text-ink">Original speech</h2>
            <button
              type="button"
              onClick={() => void handleCopy('original', originalText)}
              disabled={!originalText.trim()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded border border-hairline px-2.5 text-xs text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              {copiedKey === 'original' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-lapis" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <p className="mt-4 flex-1 whitespace-pre-wrap text-sm sm:text-base leading-relaxed text-ink">
            {originalText || (
              <span className="text-ink-muted">
                Your spoken words will appear here as you speak.
              </span>
            )}
          </p>
        </section>

        <section className="flex flex-col rounded-lg border border-hairline bg-surface-elevated p-5 min-h-[220px]">
          <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
            <h2 className="inline-flex items-center gap-2 font-serif text-lg font-semibold text-ink">
              <Volume2 className="h-4 w-4 text-lapis" aria-hidden="true" />
              <span>Translated speech</span>
            </h2>
            <button
              type="button"
              onClick={() => void handleCopy('translated', translatedText)}
              disabled={!translatedText.trim()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded border border-hairline px-2.5 text-xs text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              {copiedKey === 'translated' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-lapis" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <p className="mt-4 flex-1 whitespace-pre-wrap text-sm sm:text-base leading-relaxed text-ink">
            {translatedText || (
              <span className="text-ink-muted">
                The live translation in {activeTargetLabel} will play aloud and appear here.
              </span>
            )}
          </p>
        </section>
      </div>
    </motion.div>
  );
}
