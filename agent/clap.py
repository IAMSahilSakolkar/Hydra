import numpy as np

class Claps:
    """Feed 20 ms blocks. Returns 'single', 'double' or None."""
    def __init__(self, sensitivity=0.25):
        self.threshold, self.floor = sensitivity, 0.01
        self.t = self.cooldown = 0.0
        self.candidate = None   # (time, peak, blocks seen)
        self.first = None       # time of a confirmed first clap

    def feed(self, x, dt=0.02):
        self.t += dt
        peak, rms = float(np.max(np.abs(x))), float(np.sqrt(np.mean(x * x)))
        if self.candidate:
            start, top, n = self.candidate
            if n < 4:
                self.candidate = (start, top, n + 1)
            else:
                self.candidate = None
                if rms < top * 0.08:  # a clap dies away fast; speech and music do not
                    if self.first is not None and 0.15 <= start - self.first <= 0.7:
                        self.first, self.cooldown = None, self.t + 1.0
                        return "double"
                    self.first = start
        elif self.t >= self.cooldown and peak > self.threshold and peak > self.floor * 12:
            zcr = np.mean(np.abs(np.diff(np.signbit(x).astype(int))))
            if zcr > 0.12 and peak > rms * 2.5:  # sharp and broadband
                self.candidate = (self.t, peak, 0)
        self.floor = 0.98 * self.floor + 0.02 * rms
        if self.first is not None and not self.candidate and self.t - self.first > 0.75:
            self.first, self.cooldown = None, self.t + 0.5
            return "single"
