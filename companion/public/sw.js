self.addEventListener('push',event=>{
 const {title,body,url,tag}=event.data.json()
 event.waitUntil(self.registration.showNotification(title,{body,tag,icon:'/icon192.png',data:{url}}))
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 const to=new URL(event.notification.data.url||'/',self.location.origin)
 if(to.origin===self.location.origin)event.waitUntil(clients.openWindow(to.href))
})
