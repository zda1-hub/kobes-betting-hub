(async()=>{
 const button=document.querySelector('#open-pass');
 if(!button||!['kobesbettinghub.com','www.kobesbettinghub.com'].includes(location.hostname))return;
 const url='https://bettinghub-publisher.kobedirwin.workers.dev/api/board-pass';
 try{
   if(!(await (await fetch(url)).json()).enabled)return;
   button.hidden=false;
   const dialog=document.createElement('dialog');
   dialog.id='board-pass';
   dialog.innerHTML=`<form>
     <strong>See tonight’s board once</strong>
     <p>Short writeups, top expert records and one day of trend search. No card required.</p>
     <label>Send by <select name="channel"><option value="email">Email</option><option value="sms">Text</option></select></label>
     <input aria-label="Email address" name="contact" type="email" required maxlength="254">
     <label><input type="checkbox" required> I’m 21+ and betting is permitted where I live.</label>
     <label><input type="checkbox" required> Send me the pass and two promotional follow ups by the method I selected. No purchase required. Message and data rates may apply. Reply STOP to texts or unsubscribe by email.</label>
     <a href="/privacy">Privacy policy</a><button type="submit">Request my pass</button>
     <span role="status"></span><button type="button">Close</button></form>`;
   document.body.append(dialog);
   const form=dialog.querySelector('form'),{contact,channel}=form.elements;
   channel.onchange=()=>{
     contact.type=channel.value==='sms'?'tel':'email'; contact.value='';
     contact.placeholder=contact.type==='tel'?'+1 followed by 10 digits':'Email address';
     contact.setAttribute('aria-label',contact.placeholder);
     form.querySelectorAll('input[type=checkbox]').forEach(el=>el.checked=false);
   };
   const show=()=>{if(!dialog.open&&!document.querySelector('dialog[open]'))dialog.showModal()};
   button.onclick=show;
   dialog.querySelector('[type=button]').onclick=()=>dialog.close();
   form.onsubmit=async event=>{
     event.preventDefault();
     const submit=form.querySelector('[type=submit]'),status=form.querySelector('[role=status]');
     submit.disabled=true;
     try{
       const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channel:channel.value,contact:contact.value,age:true,consent:true})});
       if(!r.ok)throw Error();
       status.textContent='Request received. Check your inbox for next steps.';
       form.reset();
     }catch{submit.disabled=false;status.textContent='Check your email or US phone number and try again.'}
   };
   const trigger=()=>{
     if(sessionStorage.getItem('kbh-pass')||location.pathname!=='/'||document.activeElement.matches('input,textarea'))return;
     sessionStorage.setItem('kbh-pass','1');show();
   };
   document.addEventListener('mouseleave',e=>{if(e.clientY<=0)trigger()});
   window.addEventListener('scroll',()=>{if(window.scrollY>(document.documentElement.scrollHeight-innerHeight)*.7)trigger()},{passive:true});
 }catch{/* An unavailable offer never blocks the free pick. */}
})();
