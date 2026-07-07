// DOM Elements
const statusBadge = document.getElementById('statusBadge');
const statusText = document.getElementById('statusText');
const enableToggle = document.getElementById('enableToggle');
const soundCards = document.querySelectorAll('.sound-card input');

// Direct Sound URLs mapping
const SOUNDS = {
  digital: 'https://commondatastorage.googleapis.com/codeskulptor-assets/Collision8-Bit.ogg',
  watch: 'https://actions.google.com/sounds/v1/alarms/digital_watch_alarm_long.ogg',
  classic: 'https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg',
  chime: 'https://actions.google.com/sounds/v1/alerts/notification.ogg'
};

let previewAudio = null;

// Safe storage wrapper to prevent extension errors
function safeGetStorage(keys, callback) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(keys, callback);
    } else {
      callback({});
    }
  } catch (e) {
    console.error('[SSMS Popup] Storage get error:', e);
    callback({});
  }
}

function safeSetStorage(data) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set(data);
    }
  } catch (e) {
    console.error('[SSMS Popup] Storage set error:', e);
  }
}

// Queries the active tab directly to ask the content script what the live state is
function queryTabStatus() {
  try {
    const isEnabled = enableToggle ? enableToggle.checked : true;
    if (!isEnabled) {
      updateStatusUI('Inactive');
      return;
    }

    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs && tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, { action: 'getStatus' }, (response) => {
            if (chrome.runtime.lastError) {
              fallbackToStorage();
              return;
            }
            if (response) {
              if (enableToggle) enableToggle.checked = response.enabled;
              updateStatusUI(response.enabled ? response.status : 'Inactive');
            }
          });
        } else {
          fallbackToStorage();
        }
      });
    } else {
      fallbackToStorage();
    }
  } catch (e) {
    console.error('[SSMS Popup] Error querying tab status:', e);
    fallbackToStorage();
  }
}

// Fallback to storage state if not on the active tab page
function fallbackToStorage() {
  safeGetStorage(['enabled', 'status'], (data) => {
    const isEnabled = data.enabled !== false;
    if (enableToggle) enableToggle.checked = isEnabled;
    updateStatusUI(isEnabled ? (data.status || 'Inactive') : 'Inactive');
  });
}

// Load initial states (enabled switch, active status, and selected sound)
safeGetStorage(['enabled', 'status', 'alarmSound'], (data) => {
  const isEnabled = data.enabled !== false;
  if (enableToggle) enableToggle.checked = isEnabled;
  updateStatusUI(isEnabled ? (data.status || 'Inactive') : 'Inactive');
  
  // Set selected sound (default to 'digital')
  const savedSound = data.alarmSound || 'digital';
  soundCards.forEach(card => {
    if (card.value === savedSound) {
      card.checked = true;
    }
  });
});

// Perform initial status fetch on open
queryTabStatus();

// Watch for toggle changes
if (enableToggle) {
  enableToggle.addEventListener('change', () => {
    const isEnabled = enableToggle.checked;
    safeSetStorage({ enabled: isEnabled });
    
    if (!isEnabled) {
      safeSetStorage({ status: 'Inactive' });
      updateStatusUI('Inactive');
      
      // Stop all active alarms immediately
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ action: 'stopAlarm' });
        }
      } catch (e) {
        console.error('[SSMS Popup] Error sending stop signal:', e);
      }
    } else {
      setTimeout(queryTabStatus, 100);
    }
  });
}

// Watch for sound changes, save choice, and play preview beep
soundCards.forEach(card => {
  card.addEventListener('change', () => {
    if (card.checked) {
      const soundKey = card.value;
      safeSetStorage({ alarmSound: soundKey });
      console.log('[SSMS Popup] Sound changed to:', soundKey);
      
      // Play a short preview of the selected sound
      playPreview(soundKey);
    }
  });
});

// Plays a 1.5s preview of the selected sound
function playPreview(soundKey) {
  try {
    if (previewAudio) {
      previewAudio.pause();
      previewAudio = null;
    }
    const url = SOUNDS[soundKey];
    previewAudio = new Audio(url);
    previewAudio.volume = 0.8;
    previewAudio.play()
      .then(() => {
        // Auto-pause after 1.5 seconds so classic alarms don't ring indefinitely
        setTimeout(() => {
          if (previewAudio) {
            previewAudio.pause();
            previewAudio = null;
          }
        }, 1500);
      })
      .catch(err => console.warn('[SSMS Popup] Preview blocked by Chrome policy:', err));
  } catch (err) {
    console.error('[SSMS Popup] Error playing preview:', err);
  }
}

// Listen to storage changes in case content script writes changes in background
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(() => {
      queryTabStatus();
    });
  }
} catch (e) {
  console.error('[SSMS Popup] Failed to bind storage change listener:', e);
}

function updateStatusUI(status) {
  if (!statusBadge || !statusText) return;
  const isEnabled = enableToggle ? enableToggle.checked : true;
  
  if (status === 'Active' && isEnabled) {
    statusBadge.className = 'status-value active';
    statusText.textContent = 'Active';
  } else {
    statusBadge.className = 'status-value inactive';
    statusText.textContent = 'Inactive';
  }
}
