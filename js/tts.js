const TTS = (() => {
  let cachedVoices = [];

  function refreshVoices() {
    try {
      if ('speechSynthesis' in window) {
        cachedVoices = window.speechSynthesis.getVoices() || [];
      }
    } catch (e) {
      cachedVoices = [];
    }
  }

  try {
    if ('speechSynthesis' in window) {
      refreshVoices();
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices, { once: true });
    }
  } catch (e) {
    // no-op
  }

  function speak(text, rate = 0.9) {
    try {
      if (!('speechSynthesis' in window)) return;
      if (!text) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voice = cachedVoices.find(v => v.lang && v.lang.startsWith('ja'));
      if (voice) {
        utter.voice = voice;
      } else {
        utter.lang = 'ja-JP';
      }
      utter.rate = rate;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      // no-op, feature not available
    }
  }

  return { speak };
})();
