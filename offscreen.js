console.log('[SSMS Monitor] Offscreen script loaded.');

let alarmInterval = null;
let beepCount = 0;
let currentAudio = null;

// Listen for message from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target === 'offscreen') {
    if (message.action === 'playAudio') {
      startBeeping(message.audioUrl);
    } else if (message.action === 'stopAudio') {
      stopBeeping();
    }
  }
  return true;
});

function startBeeping(url) {
  stopBeeping(); // Clear any active interval first
  
  const play = () => {
    try {
      if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
      }
      currentAudio = new Audio(url);
      currentAudio.volume = 1.0;
      currentAudio.play()
        .then(() => {
          console.log('[SSMS Monitor] Offscreen audio playing successfully.');
        })
        .catch((error) => {
          console.error('[SSMS Monitor] Offscreen playback failed:', error);
        });
    } catch (error) {
      console.error('[SSMS Monitor] Offscreen audio creation failed:', error);
    }
  };

  // Play the first beep immediately
  play();
  beepCount = 1;

  // Set interval to play every 2 seconds up to 10 times (20 seconds total)
  alarmInterval = setInterval(() => {
    beepCount++;
    if (beepCount > 10) {
      stopBeeping();
    } else {
      play();
    }
  }, 2000);
}

function stopBeeping() {
  if (alarmInterval) {
    clearInterval(alarmInterval);
    alarmInterval = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
    console.log('[SSMS Monitor] Offscreen alarm beeping stopped.');
  }
}
