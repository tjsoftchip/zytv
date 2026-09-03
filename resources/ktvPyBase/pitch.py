"""Lightweight per-word pitch (f0) estimation for pitch scoring.

Reference pitch for each transcribed word is estimated from the vocals audio
with a zero-crossing/autocorrelation hybrid on the word's time window, using
numpy only (no extra model download). The result is attached to each word dict
as ``pitch`` (nearest midi note, fractional), consumed by the renderer for
real-time pitch comparison against the microphone input.

Kept deliberately small and defensive: any failure returns the transcript
unchanged so analysis never breaks because of pitch annotation.
"""

import math

import numpy as np

# ── f0 estimation ─────────────────────────────────────────────────────────

def _autocorr_f0(frame: np.ndarray, sr: int) -> float:
    """Return f0 (Hz) via normalized autocorrelation, or 0.0 if inaudible."""
    if len(frame) < 64:
        return 0.0
    # remove DC
    frame = frame - frame.mean()
    rms = float(np.sqrt(np.mean(frame * frame)))
    if rms < 1e-4:
        return 0.0

    # autocorrelation over a bounded lag window (40Hz..1000Hz)
    min_lag = max(2, int(sr / 1000.0))
    max_lag = min(len(frame) - 1, int(sr / 40.0))
    if max_lag <= min_lag:
        return 0.0

    x = frame[: len(frame)]
    n = len(x)
    corr = np.correlate(x, x, mode="full")[n - 1 :]
    if corr.size == 0:
        return 0.0
    if corr[0] <= 0:
        return 0.0

    norm = corr / corr[0]
    lag_range = norm[min_lag : max_lag + 1]
    if lag_range.size == 0:
        return 0.0
    peak_idx = int(np.argmax(lag_range))
    lag = min_lag + peak_idx
    if lag <= 0 or lag_range[peak_idx] < 0.35:
        return 0.0

    # parabolic interpolation around the peak for sub-sample accuracy
    if 0 < peak_idx < lag_range.size - 1:
        a = lag_range[peak_idx - 1]
        b = lag_range[peak_idx]
        c = lag_range[peak_idx + 1]
        denom = a - 2 * b + c
        if abs(denom) > 1e-9:
            delta = 0.5 * (a - c) / denom
            lag += delta

    f0 = sr / float(lag)
    if f0 < 40.0 or f0 > 1000.0:
        return 0.0
    return f0


def _hz_to_midi(f0: float) -> float:
    if f0 <= 0.0:
        return 0.0
    return 69.0 + 12.0 * math.log2(f0 / 440.0)


def annotate_word_pitch(segments: list[dict], audio: np.ndarray, sr: int = 16000) -> list[dict]:
    """Attach ``pitch`` (fractional midi note) to every word with a time window.

    ``segments`` follow the transcript layout: each has ``words`` of
    ``{"word","start","end", ...}``. Returns the same list (mutated in place).
    """
    if audio is None or len(audio) == 0:
        return segments

    win = int(0.08 * sr)  # 80ms analysis window hop
    for seg in segments:
        for w in seg.get("words", []):
            if w.get("pitch"):
                continue
            start = float(w.get("start", -1))
            end = float(w.get("end", -1))
            if start < 0 or end <= start:
                continue
            s = max(0, int(start * sr))
            e = min(len(audio), int(end * sr))
            if e - s < sr // 20:  # < 50ms: not enough signal
                continue

            f0s: list[float] = []
            for pos in range(s, e, win):
                f0 = _autocorr_f0(audio[pos : min(pos + win, e)], sr)
                if f0 > 0.0:
                    f0s.append(f0)

            if not f0s:
                continue
            median = float(np.median(f0s))
            midi = _hz_to_midi(median)
            if midi > 0.0:
                w["pitch"] = round(midi, 2)

    return segments
