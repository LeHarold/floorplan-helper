"use strict";
if("serviceWorker" in navigator && window.isSecureContext){
  window.addEventListener("load",async ()=>{
    try{
      await navigator.serviceWorker.register("./sw.js");
      await navigator.serviceWorker.ready;
      document.documentElement.dataset.offlineReady="true";
    }catch(error){
      console.warn("Service worker registration failed",error);
    }
  });
}
