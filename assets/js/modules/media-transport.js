import { claimMediaFocus, onMediaFocus } from "./media-focus.js";

const SEEK_MAX = 1000;

export function createProgressTicker({ media, target, onFrame }) {
  let frame = 0;
  let inView = true;

  const stop = () => {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const step = () => {
    frame = 0;
    if (media.paused || media.ended || !inView || document.hidden) return;
    onFrame();
    frame = requestAnimationFrame(step);
  };

  const sync = () => {
    if (!media.paused && !media.ended && inView && !document.hidden) {
      if (!frame) frame = requestAnimationFrame(step);
    } else {
      stop();
    }
  };

  if ("IntersectionObserver" in window && target) {
    const observer = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      if (inView) onFrame();
      sync();
    });
    observer.observe(target);
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) onFrame();
    sync();
  });

  for (const type of ["playing", "pause", "ended", "waiting", "error", "emptied"]) {
    media.addEventListener(type, sync);
  }

  return { sync, stop };
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export function enhance(root, media) {
  media.removeAttribute("controls");
  root.querySelector("[data-controls]")?.removeAttribute("hidden");
  for (const b of root.querySelectorAll("[data-play]")) b.removeAttribute("hidden");
  root.classList.add("is-enhanced");
  return bindTransport({ root, media });
}

export function bindTransport({ root, media }) {
  const playButtons = [...root.querySelectorAll("[data-play]")];
  const seek = root.querySelector("[data-seek]");
  const current = root.querySelector("[data-current]");
  const duration = root.querySelector("[data-duration]");
  let seeking = false;
  let seekFrame = 0;
  let lastCurSec = -1;
  let lastDurSec = -1;
  let lastSeekVal = "";

  const setState = (name, on) => root.classList.toggle(name, on);

  const renderPlay = () => {
    const playing = !media.paused && !media.ended;
    setState("is-playing", playing);
    for (const button of playButtons) {
      button.setAttribute("aria-pressed", String(playing));
      const label = playing ? button.dataset.labelPause : button.dataset.labelPlay;
      if (label) button.setAttribute("aria-label", label);
    }
  };

  const target = () => (Number(seek.value) / SEEK_MAX) * media.duration;

  const renderTime = (forceText = false) => {
    const total = media.duration;
    const now = seeking && Number.isFinite(total) ? target() : media.currentTime;
    const curSec = Number.isFinite(now) ? Math.floor(now) : -1;
    const durSec = Number.isFinite(total) ? Math.floor(total) : -1;
    const textChanged = forceText || curSec !== lastCurSec || durSec !== lastDurSec;
    if (textChanged) {
      lastCurSec = curSec;
      lastDurSec = durSec;
      if (current) current.textContent = formatTime(now);
      if (duration && Number.isFinite(total)) duration.textContent = formatTime(total);
    }
    if (seek) {
      const ratio = Number.isFinite(total) && total > 0 ? Math.min(1, Math.max(0, now / total)) : 0;
      const pct = seeking ? (Number(seek.value) / SEEK_MAX) * 100 : ratio * 100;
      if (!seeking) {
        const nextVal = String(Math.round(ratio * SEEK_MAX));
        if (nextVal !== lastSeekVal) {
          seek.value = nextVal;
          lastSeekVal = nextVal;
        }
      }
      seek.style.setProperty("--progress", `${pct.toFixed(3)}%`);
      if (textChanged) seek.setAttribute("aria-valuetext", `${formatTime(now)} / ${formatTime(total)}`);
    }
  };

  const renderBuffered = () => {
    if (!seek || !Number.isFinite(media.duration) || media.duration <= 0) return;
    const ranges = media.buffered;
    const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
    seek.style.setProperty("--buffered", `${(end / media.duration) * 100}%`);
  };

  const toggle = () => {
    if (media.paused || media.ended) play();
    else media.pause();
  };

  const play = async () => {
    try {
      await media.play();
    } catch (error) {
      if (error?.name !== "AbortError" && error?.name !== "NotAllowedError") setState("has-error", true);
      return error?.name;
    }
  };

  for (const button of playButtons) button.addEventListener("click", toggle);

  const retry = root.querySelector("[data-retry]");
  retry?.addEventListener("click", () => {
    setState("has-error", false);
    media.load();
    play();
  });

  if (seek) {
    seek.max = String(SEEK_MAX);
    const seekTo = (exact) => {
      seekFrame = 0;
      if (!Number.isFinite(media.duration)) return;
      if (exact || !media.fastSeek) media.currentTime = target();
      else media.fastSeek(target());
    };
    seek.addEventListener("input", () => {
      seeking = true;
      if (!seekFrame) seekFrame = requestAnimationFrame(() => seekTo(false));
      renderTime(true);
    });
    seek.addEventListener("change", () => {
      cancelAnimationFrame(seekFrame);
      seekTo(true);
      seeking = false;
      lastSeekVal = seek.value;
      renderTime(true);
    });
  }

  media.addEventListener("play", () => {
    setState("has-started", true);
    setState("is-ended", false);
    if (!media.muted) claimMediaFocus(media);
    renderPlay();
  });
  media.addEventListener("volumechange", () => {
    if (!media.muted && !media.paused) claimMediaFocus(media);
  });
  media.addEventListener("pause", renderPlay);
  media.addEventListener("ended", () => {
    setState("is-ended", true);
    renderPlay();
  });
  for (const type of ["loadstart", "playing"]) {
    media.addEventListener(type, () => setState("has-error", false));
  }
  media.addEventListener("waiting", () => setState("is-loading", true));
  for (const type of ["playing", "canplay", "pause", "error"]) {
    media.addEventListener(type, () => setState("is-loading", false));
  }
  media.addEventListener("error", () => {
    setState("has-error", true);
    renderPlay();
  });
  media.addEventListener("timeupdate", () => renderTime(false));
  for (const type of ["durationchange", "loadedmetadata", "seeked"]) {
    media.addEventListener(type, () => renderTime(true));
  }
  media.addEventListener("progress", renderBuffered);
  media.addEventListener("loadedmetadata", renderBuffered);

  const ticker = createProgressTicker({
    media,
    target: seek ?? root,
    onFrame: () => {
      if (!seeking) renderTime(false);
    },
  });

  onMediaFocus((owner) => {
    if (owner !== media && !media.paused && !media.muted) media.pause();
  });

  if (!media.paused) setState("has-started", true);
  renderPlay();
  renderTime(true);
  ticker.sync();
  return { play, toggle, media };
}
