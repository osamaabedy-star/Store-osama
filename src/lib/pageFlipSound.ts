const FLIP_AUDIO_PATHS = [
  '/sounds/page-flip-1.mp3',
  '/sounds/page-flip-2.mp3',
  '/sounds/page-flip-3.mp3',
] as const;

let audioCtx: AudioContext | null = null;
const decodedBuffers: Array<AudioBuffer | null> = [null, null, null];
const htmlAudioPool: Array<HTMLAudioElement | null> = [null, null, null];
let preloadStarted = false;
let lastClipIndex = -1;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Preloads studio-recorded real book page-flip audio clips so turns play instantaneously.
 */
export function prewarmPageFlipSounds(): void {
  if (typeof window === 'undefined' || preloadStarted) return;
  preloadStarted = true;

  FLIP_AUDIO_PATHS.forEach((src, index) => {
    // Prepare HTMLAudio fallback for browsers before AudioContext unlock
    try {
      const audio = new Audio(src);
      audio.preload = 'auto';
      audio.volume = 0.85;
      htmlAudioPool[index] = audio;
    } catch {
      // Ignore audio element issues
    }

    // Fetch & decode into Web Audio buffer for crisp zero-latency overlapping playback
    fetch(src)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then(async (arr) => {
        if (!arr) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;
        const buf = await ctx.decodeAudioData(arr.slice(0));
        decodedBuffers[index] = buf;
      })
      .catch(() => {
        // Fallback to HTMLAudio remains ready
      });
  });
}

function pickNextClipIndex(): number {
  const candidates = [0, 1, 2].filter((idx) => idx !== lastClipIndex);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
  lastClipIndex = chosen;
  return chosen;
}

/**
 * Plays an authentic recorded book page-turning sound.
 */
export function playPageFlipSound(_direction: 'next' | 'prev' = 'next'): void {
  if (typeof window === 'undefined') return;
  prewarmPageFlipSounds();

  const clipIdx = pickNextClipIndex();

  try {
    const ctx = ensureAudioContext();
    const buffer = decodedBuffers[clipIdx];
    if (ctx && buffer) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      // Slight natural pitch variation (+/- 4%) so consecutive flips feel organic
      source.playbackRate.value = 0.96 + Math.random() * 0.08;

      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(0.88, ctx.currentTime);

      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start(0);
      return;
    }
  } catch {
    // Fall through to HTMLAudio fallback
  }

  try {
    const baseAudio = htmlAudioPool[clipIdx] || new Audio(FLIP_AUDIO_PATHS[clipIdx]);
    const instance = baseAudio.cloneNode(true) as HTMLAudioElement;
    instance.volume = 0.85;
    instance.play().catch(() => {});
  } catch {
    // Ignore autoplay errors silently
  }
}
