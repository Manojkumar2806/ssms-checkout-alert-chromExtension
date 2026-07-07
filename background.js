console.log('[SSMS Monitor] Background service worker loaded.');

let creatingPromise = null;

// Function to play sound using Offscreen API
async function playAlarmSound(audioUrl) {
  try {
    // If the creation promise is active, wait for it
    if (creatingPromise) {
      await creatingPromise;
    } else {
      creatingPromise = new Promise(async (resolve) => {
        try {
          // Attempt to create the offscreen document
          await chrome.offscreen.createDocument({
            url: 'offscreen.html',
            reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
            justification: 'Play alarm notification sound when SSMS timer stops.'
          });
          resolve();
        } catch (error) {
          if (error.message && error.message.includes('already exists')) {
            resolve();
          } else {
            console.error('[SSMS Monitor] Failed to create offscreen document:', error);
            creatingPromise = null;
            resolve();
          }
        }
      });
      await creatingPromise;
    }

    // Send play audio message to the offscreen document
    chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'playAudio',
      audioUrl: audioUrl || 'https://commondatastorage.googleapis.com/codeskulptor-assets/Collision8-Bit.ogg'
    });

  } catch (error) {
    console.error('[SSMS Monitor] Error playing alarm sound:', error);
  }
}

// Propagates a stop signal to all alarm players (both offscreen and tab content scripts)
function stopAllAlarms() {
  console.log('[SSMS Monitor] Stopping all alarms...');
  
  // 1. Stop offscreen audio
  try {
    chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'stopAudio'
    });
  } catch (e) {
    console.warn('[SSMS Monitor] Offscreen document not active to stop:', e);
  }

  // 2. Stop tab-local audio in content scripts
  try {
    chrome.tabs.query({ url: 'https://ssms.saranv.in/*' }, (tabs) => {
      if (tabs) {
        tabs.forEach((tab) => {
          chrome.tabs.sendMessage(tab.id, { action: 'stopAlarm' });
        });
      }
    });
  } catch (e) {
    console.error('[SSMS Monitor] Error broadcasting stopAlarm to tabs:', e);
  }
}

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'triggerAlert') {
    console.log('[SSMS Monitor] Received alert trigger from content script. Reason:', message.reason);
    
    // a) Create Chrome notification
    const notificationId = 'ssms-session-alert-' + Date.now();
    chrome.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: 'icon.png',
      title: 'Session Alert',
      message: 'Your session has gone off/timer has stopped!',
      priority: 2,
      requireInteraction: true // Keep notification active until user clicks it
    });
    
    // b) Play audio sound
    playAlarmSound(message.audioUrl);
  }
  return true;
});

// Stop alarms when the user clicks the notification card
chrome.notifications.onClicked.addListener((notificationId) => {
  console.log('[SSMS Monitor] Notification clicked. Stopping sound.');
  stopAllAlarms();
  chrome.notifications.clear(notificationId);
});

// Stop alarms when the user closes the notification card
chrome.notifications.onClosed.addListener((notificationId) => {
  console.log('[SSMS Monitor] Notification closed. Stopping sound.');
  stopAllAlarms();
});

// Automatically stop all alarms if monitoring is toggled off globally
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.enabled && changes.enabled.newValue === false) {
        stopAllAlarms();
      }
    });
  }
} catch (e) {
  console.error('[SSMS Monitor] Failed to bind storage listener in background:', e);
}
