let isCheckedIn = false;
let alertTriggered = false;
let isEnabled = true;
let currentStatus = 'Inactive';
let debugBadge = null;
let alarmInterval = null;
let beepCount = 0;
let currentAudio = null;

// Direct Sound URLs mapping
const SOUNDS = {
  digital: 'https://commondatastorage.googleapis.com/codeskulptor-assets/Collision8-Bit.ogg',
  watch: 'https://actions.google.com/sounds/v1/alarms/digital_watch_alarm_long.ogg',
  classic: 'https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg',
  chime: 'https://actions.google.com/sounds/v1/alerts/notification.ogg'
};

// Determine if this tab is the primary SSMS Controller Tab (where we actively monitor checkin buttons)
const isControllerTab = window.location.href.includes('ssms.saranv.in');

// Safe storage wrapper to prevent crashes if extension has not been reloaded
function safeGetStorage(keys, callback) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(keys, callback);
    } else {
      callback({});
    }
  } catch (e) {
    console.error('[SSMS Monitor] Storage get error:', e);
    callback({});
  }
}

function safeSetStorage(data) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set(data);
    }
  } catch (e) {
    console.error('[SSMS Monitor] Storage set error:', e);
  }
}

// Injects or updates the tiny visual debug pill at the TOP-RIGHT corner of the page
function updateDebugBadge(state, enabled) {
  try {
    // If running in a nested frame with tiny viewport, don't show the badge
    if (window.innerHeight < 200 || window.innerWidth < 200) return;

    if (!document.body) {
      window.addEventListener('DOMContentLoaded', () => updateDebugBadge(state, enabled));
      return;
    }

    if (!enabled) {
      // Hide badge completely if disabled
      if (debugBadge) {
        debugBadge.style.display = 'none';
      }
      return;
    }

    if (!debugBadge) {
      debugBadge = document.createElement('div');
      debugBadge.id = 'ssms-debug-badge';
      debugBadge.style.cssText = `
        position: fixed;
        top: 16px;
        right: 16px;
        padding: 8px 14px;
        background: rgba(15, 23, 42, 0.95);
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #e2e8f0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 11px;
        font-weight: 600;
        border-radius: 100px;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        gap: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.4);
        pointer-events: none;
        letter-spacing: 0.3px;
        transition: all 0.3s ease;
      `;
      document.body.appendChild(debugBadge);
    }

    // Make sure it is visible
    debugBadge.style.display = 'flex';

    let color = '#94a3b8'; 
    let dotColor = '#64748b';
    let text = 'SSMS Alert: Inactive';
    let pulseAnim = '';

    if (state === 'Active') {
      color = '#34d399'; 
      dotColor = '#10b981';
      text = 'SSMS Alert: Active';
      pulseAnim = 'animation: ssms-pulse 1.5s infinite;';
    }

    if (!document.getElementById('ssms-badge-style')) {
      const style = document.createElement('style');
      style.id = 'ssms-badge-style';
      style.textContent = `
        @keyframes ssms-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.85); }
        }
      `;
      document.head.appendChild(style);
    }

    debugBadge.innerHTML = `
      <span style="width: 7px; height: 7px; border-radius: 50%; background-color: ${dotColor}; box-shadow: 0 0 6px ${dotColor}; ${pulseAnim}"></span>
      <span style="color: ${color}">${text}</span>
    `;
  } catch (e) {
    console.error('[SSMS Monitor] Error updating debug badge:', e);
  }
}

// Load initial states from storage
safeGetStorage(['enabled', 'status'], (data) => {
  isEnabled = data.enabled !== false; // defaults to true
  currentStatus = data.status || 'Inactive';
  updateDebugBadge(currentStatus, isEnabled);
  
  if (isControllerTab && isEnabled) {
    checkTimerState();
  }
});

// Watch for toggle state changes or status changes in real time (updates badge across tabs)
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.enabled) {
        isEnabled = changes.enabled.newValue;
        if (!isEnabled) {
          isCheckedIn = false;
          alertTriggered = false;
          if (isControllerTab) {
            setStatus('Inactive');
          } else {
            currentStatus = 'Inactive';
          }
          stopBeepingDirect();
        } else if (isControllerTab) {
          checkTimerState();
        }
      }
      if (changes.status) {
        currentStatus = changes.status.newValue;
      }
      updateDebugBadge(currentStatus, isEnabled);
    });
  }
} catch (e) {
  console.error('[SSMS Monitor] Failed to bind storage change listener:', e);
}

// Listen for status query or stop messages from popup/background
try {
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'getStatus') {
        sendResponse({
          status: isControllerTab ? (isCheckedIn ? 'Active' : 'Inactive') : currentStatus,
          enabled: isEnabled
        });
      } else if (message.action === 'stopAlarm') {
        console.log('[SSMS Monitor] Stopping alarm beeping...');
        stopBeepingDirect();
      }
      return true;
    });
  }
} catch (e) {
  console.error('[SSMS Monitor] Failed to bind message query listener:', e);
}

// Helper to write status to storage only when it actually changes (Controller tab only)
function setStatus(newStatus) {
  if (currentStatus !== newStatus) {
    currentStatus = newStatus;
    safeSetStorage({ status: newStatus });
    console.log(`[SSMS Monitor] Status changed to: ${newStatus}`);
    updateDebugBadge(newStatus, isEnabled);
  }
}

// ==========================================
// Controller Tab Specific Logic (SSMS Portal)
// ==========================================
if (isControllerTab) {
  // Determines the check-in state based on dashboard buttons and elements
  function getCheckInState() {
    const buttons = Array.from(document.querySelectorAll('button'));
    
    // Only look at active (non-disabled) buttons
    const activeButtons = buttons.filter(btn => !btn.disabled);
    
    // Case-insensitive check for button text content
    const hasCheckOut = activeButtons.some(btn => btn.textContent.toLowerCase().includes('check out'));
    const hasCheckIn = activeButtons.some(btn => btn.textContent.toLowerCase().includes('check in'));

    if (hasCheckOut) {
      return 'CheckedIn';
    }
    if (hasCheckIn) {
      return 'CheckedOut';
    }
    
    // Fallback to checking the pulse element in the header
    const pulseElement = document.querySelector('.animate-pulse');
    if (pulseElement) {
      return 'CheckedIn';
    }
    
    return 'Unknown';
  }

  function checkTimerState() {
    if (!isEnabled) {
      return;
    }

    const state = getCheckInState();

    if (state === 'CheckedIn') {
      setStatus('Active');
      if (!isCheckedIn) {
        console.log('[SSMS Monitor] Checked-in state detected. Monitoring session...');
        isCheckedIn = true;
        alertTriggered = false;
      }
    } else if (state === 'CheckedOut') {
      setStatus('Inactive');
      if (isCheckedIn && !alertTriggered) {
        console.log('[SSMS Monitor] Transition to Checked-Out detected! Triggering alarm...');
        triggerAlert('Checkout state detected.');
      }
    }
  }

  function triggerAlert(reason) {
    alertTriggered = true;
    isCheckedIn = false;
    setStatus('Inactive');
    
    safeGetStorage(['alarmSound'], (data) => {
      const soundKey = data.alarmSound || 'digital';
      const audioUrl = SOUNDS[soundKey] || SOUNDS.digital;
      
      // Play sound directly inside the active SSMS tab
      startBeepingDirect(audioUrl);
      
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({
            action: 'triggerAlert',
            reason: reason,
            audioUrl: audioUrl
          });
        }
      } catch (e) {
        console.error('[SSMS Monitor] Failed to send message to background worker:', e);
      }
    });
  }

  // Watch for DOM changes
  const observer = new MutationObserver(() => {
    checkTimerState();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });

  // Regular periodic check every second
  setInterval(checkTimerState, 1000);
}

// ==========================================
// Alarm direct play utility functions
// ==========================================
function startBeepingDirect(url) {
  stopBeepingDirect(); // Clear any active interval first
  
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
          console.log('[SSMS Monitor] Direct page alarm beep played.');
        })
        .catch((err) => {
          console.warn('[SSMS Monitor] Direct page playback blocked by browser gesture:', err);
        });
    } catch (err) {
      console.error('[SSMS Monitor] Direct audio creation failed:', err);
    }
  };

  play();
  beepCount = 1;

  alarmInterval = setInterval(() => {
    beepCount++;
    if (beepCount > 10) {
      stopBeepingDirect();
    } else {
      play();
    }
  }, 2000);
}

function stopBeepingDirect() {
  if (alarmInterval) {
    clearInterval(alarmInterval);
    alarmInterval = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
    console.log('[SSMS Monitor] Local alarm beeping stopped.');
  }
}
