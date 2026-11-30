/**
 * Webcam face check that runs entirely in the browser with Google's open-source MediaPipe
 * face detector (Apache-2.0). No video or images are sent anywhere — only the resulting
 * "no face" / "multiple faces" events are reported.
 *
 * The WASM runtime and model are fetched from public CDNs by default. To self-host, set
 * NEXT_PUBLIC_MEDIAPIPE_WASM_URL and NEXT_PUBLIC_FACE_MODEL_URL.
 */
const WASM_URL =
  process.env.NEXT_PUBLIC_MEDIAPIPE_WASM_URL ?? 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const MODEL_URL =
  process.env.NEXT_PUBLIC_FACE_MODEL_URL ??
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

export interface FaceMonitorHandle {
  stop(): void;
}

export async function requestCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot access a camera');
  }
  return navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
    audio: false,
  });
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Counts faces once per second and calls `onFaces`. Calls `onCameraLost` if the camera stops
 * (unplugged, permission revoked). If the detector cannot load, the camera stays on but no face
 * events are produced — a student is never penalised for our download failing.
 */
export async function startFaceMonitor(
  video: HTMLVideoElement,
  stream: MediaStream,
  handlers: { onFaces: (count: number) => void; onCameraLost: () => void; onDetectorUnavailable?: () => void },
): Promise<FaceMonitorHandle> {
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let detector: { detectForVideo: (video: HTMLVideoElement, timestamp: number) => { detections: unknown[] }; close: () => void } | null =
    null;

  video.srcObject = stream;
  video.muted = true;
  await video.play().catch(() => undefined);
  stream.getVideoTracks().forEach((track) => {
    track.addEventListener('ended', () => {
      if (!stopped) handlers.onCameraLost();
    });
  });

  try {
    const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    detector = await FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.5,
    });
  } catch {
    handlers.onDetectorUnavailable?.();
  }

  if (detector && !stopped) {
    timer = setInterval(() => {
      if (stopped || !detector || video.readyState < 2) return;
      try {
        const result = detector.detectForVideo(video, performance.now());
        handlers.onFaces(result.detections.length);
      } catch {
        // A dropped frame is not evidence of anything; try again next tick.
      }
    }, 1_000);
  }

  return {
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      detector?.close();
      video.srcObject = null;
    },
  };
}
