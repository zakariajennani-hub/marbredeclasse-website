/* MARBRE DE CLASSE CRM background push service worker. No customer data cached. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  let payload={title:"MARBRE DE CLASSE",body:"Nouvelle notification commerciale.",link:"/admin/sales"};
  try{if(event.data)payload={...payload,...event.data.json()};}catch{}
  const link=typeof payload.link==="string"&&payload.link.startsWith("/admin/")?payload.link:"/admin/sales";
  const tag=String(payload.tag||"marbre-crm").slice(0,200);
  event.waitUntil(self.registration.showNotification(String(payload.title||"MARBRE DE CLASSE").slice(0,100),{
    body:String(payload.body||"").slice(0,220),
    icon:"/favicon.ico",
    badge:"/favicon.ico",
    tag,
    renotify:true,
    data:{url:link},
    requireInteraction:false
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const path=event.notification.data?.url||"/admin/sales";
  const dest=new URL(path,self.location.origin).href;
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const same=tabs.find(c=>c.url.startsWith(self.location.origin)&&c.url.includes(path));
    if(same){await same.focus();return;}
    await self.clients.openWindow(dest);
  })());
});
