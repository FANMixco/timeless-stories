// Stream the soundtrack without decoding the whole recording into Web Audio.
export function createBackgroundMusic({ createAudio, isEnabled, isHidden }) {
  let player = null;
  let activated = false;
  let request = 0;
  function pause() { request++; player?.pause(); }
  function sync(retry = true) {
    if (!activated || !isEnabled() || isHidden()) { pause(); return; }
    try {
      if (!player) {
        player = createAudio("memory-game/music/default.ogg");
        if (!player) return;
        player.loop = true;
        player.volume = 0.16;
      } else if (player.error) {
        player.load();
      }
      if (!player.paused) return;
      const current = ++request;
      const playing = player.play();
      playing?.catch(error => {
        // A late rejection from before a toggle must never restart the track.
        if (current !== request) return;
        if (retry && error.name === "AbortError") sync(false);
        // For autoplay restrictions, wait for the next gesture.
      });
    } catch { /* Playback restrictions or missing audio must not affect play. */ }
  }
  return { prepare() { activated = true; sync(); }, sync, pause };
}
