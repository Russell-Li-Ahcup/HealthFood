const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("healthfoodDesktop", {
  webdavRequest(payload) {
    return ipcRenderer.invoke("healthfood:webdav-request", payload);
  },
});
