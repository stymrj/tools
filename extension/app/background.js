// Pressing the icon opens the sidebar for this tab. The press is also what gives access to the tab.
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.setOptions({ tabId: tab.id, path: 'sidebar.html?tab=' + tab.id, enabled: true });
  chrome.sidePanel.open({ tabId: tab.id });
  // A sidebar that is already open for this tab continues from here.
  chrome.runtime.sendMessage({ pressed: tab.id }).catch(() => {});
});
