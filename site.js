(() => {
  const pageName = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  const promote = !['/truck','/refer','/support','/terms','/privacy','/responsible-gambling','/cancel','/managemembership','/welcome','/member','/partner','/creator','/404','/admin-analytics'].includes(pageName);
  const longFormGuide = new Set(['/guides/how-to-read-betting-odds-and-line-movement', '/guides/bankroll-management-for-sports-betting', '/guides/what-a-sports-betting-writeup-should-include', '/guides/how-to-choose-a-sports-betting-discord', '/guides/sports-betting-arbitrage-explained']).has(pageName);
  const educationReadingPage = pageName === '/education' || pageName.startsWith('/education/');
  const main = document.querySelector('main');
  if (main) { main.id ||= 'main-content'; const skip = document.createElement('a'); skip.className='skip-link'; skip.href='#'+main.id; skip.textContent='Skip to content'; document.body.prepend(skip); }
  const localPreview = ['localhost','127.0.0.1','::1','[::1]'].includes(location.hostname) || location.protocol === 'file:';
  document.querySelectorAll('[data-year], #year').forEach(node => node.textContent = new Date().getFullYear());
  const tickerToggle = document.querySelector('[data-ticker-toggle]');
  tickerToggle?.addEventListener('click', () => {
    const ticker = tickerToggle.closest('.site-ticker');
    const paused = ticker.toggleAttribute('data-paused');
    tickerToggle.setAttribute('aria-pressed', String(paused));
    tickerToggle.setAttribute('aria-label', paused ? 'Play banner' : 'Pause banner');
    tickerToggle.querySelector('span').textContent = paused ? '▶' : 'Ⅱ';
  });
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.querySelector('[data-menu]');
  const closeMenu = () => { menu?.classList.remove('is-open'); toggle?.setAttribute('aria-expanded', 'false'); };
  toggle?.addEventListener('click', () => {
    const open = menu.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.header-social a').forEach(link => { const copy=link.cloneNode(true); copy.className='menu-social-link'; copy.textContent=link.getAttribute('aria-label'); menu?.append(copy); });
  menu?.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
  document.addEventListener('click', event => { if (!event.target.closest('[data-header]')) closeMenu(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu?.classList.contains('is-open')) { closeMenu(); toggle.focus(); }
  });
  if (localPreview) document.querySelectorAll('[data-preview-plan]').forEach(button => button.addEventListener('click', () => {
    document.querySelector('[data-checkout-message]').textContent = 'This is a local design preview. No checkout opened and no charge was made.';
  }));
  if (localPreview) document.querySelector('[data-email-form]')?.addEventListener('submit', event => {
    event.preventDefault();
    document.querySelector('[data-email-message]').textContent = 'Preview only — your email has not been submitted. The free-pick card above is available to browse.';
  });
  const referralBanner = document.createElement('a');
  referralBanner.className = 'referral-promo-banner';
  referralBanner.href = new URL('refer.html', document.currentScript?.src || location.href).href;
  referralBanner.setAttribute('aria-label', 'Earn $20 for each eligible paid referral. Get your referral link.');
  referralBanner.innerHTML = '<img src="/assets/referral/twenty-dollar-480.webp" srcset="/assets/referral/twenty-dollar-480.webp 480w, /assets/referral/twenty-dollar-960.webp 960w" sizes="(max-width:600px) calc(100vw - 32px), 560px" loading="lazy" decoding="async" alt="Twenty-dollar bill — earn $20 per eligible paid referral" width="1000" height="421"><span>Earn $20 per eligible paid referral →</span>';
  const landingIntro = document.querySelector('.home-page .landing-intro');
  if (landingIntro) {
    const memberCard = document.createElement('a');
    memberCard.className = 'membership-card-promo';
    memberCard.href = '/join';
    memberCard.setAttribute('aria-label', 'Kobe’s Betting Hub VIP membership — 2 days free, then $32.99 per month until canceled. View plans.');
    memberCard.innerHTML = '<img src="/assets/membership/kbh-vip-user-master-560.webp" srcset="/assets/membership/kbh-vip-user-master-560.webp 560w, /assets/membership/kbh-vip-user-master-1120.webp 1120w" sizes="(max-width:600px) calc(100vw - 32px), 560px" decoding="async" alt="Orange KBH VIP membership card — $32.99/month" width="4200" height="2448"><span>2 days free, then $32.99/month. View membership →</span>';
    landingIntro.after(memberCard, referralBanner);
  }
  else if (promote) {
    // Give visitors the answer, pick or pricing first. Keep the existing referral link in the same page.
    if (main?.hasAttribute('data-referral-after-content')) main.append(referralBanner);
    else main?.prepend(referralBanner);
  }
  const checkoutState = new URLSearchParams(location.search).has('checkout');
  let prompted = false;
  let exitDialog, exitOpener;
  const exitInert = new Map();
  const closeExitDialog = () => {
    if (!exitDialog) return;
    for (const [node, wasInert] of exitInert) node.inert = wasInert;
    exitInert.clear();
    exitDialog.remove();
    exitOpener?.focus({preventScroll:true});
    exitDialog = null;
    document.removeEventListener('keydown', onExitEscape);
  };
  const onExitEscape = event => {
    if(event.key==='Escape') { event.preventDefault(); closeExitDialog(); }
    if(event.key==='Tab' && exitDialog) { const focusable=[...exitDialog.querySelectorAll('button,a[href]')]; const first=focusable[0], last=focusable.at(-1); if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();} else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();} }
  };
  const showExitDialog = () => {
    if (document.querySelector('.membership-scene[data-open="true"]') || educationReadingPage || longFormGuide || !promote || prompted || checkoutState || !document.querySelector('.site-header')) return;
    try {
      if (sessionStorage.getItem('kbh.referral.exit.prompted')) return;
      sessionStorage.setItem('kbh.referral.exit.prompted', '1');
    } catch { /* One prompt per page load if storage is unavailable. */ }
    prompted = true;
    const joinUrl = new URL('join.html', referralBanner.href).href;
    exitDialog = document.createElement('div');
    exitDialog.className = 'october-offer-overlay';
    exitDialog.innerHTML = `<section class="october-offer-dialog bento" role="dialog" aria-modal="true" aria-labelledby="exit-referral-title"><button class="october-offer-close" type="button" aria-label="Close message">×</button><h2 id="exit-referral-title">Take a look before you go.</h2><p>Try VIP free for 2 days, then $32.99/month until canceled. With each eligible referral, you can make $20. How much money do you want to make?</p><p class="exit-referral-terms">Rewards follow the first paid month, a seven-day hold, and verification.</p><a class="button" href="${joinUrl}">See membership options →</a><a class="exit-referral-link" href="${referralBanner.href}">Get your referral link →</a></section>`;
    exitOpener = document.activeElement;
    for (const node of document.body.children) { if(node.tagName==='SCRIPT')continue; exitInert.set(node,node.inert); node.inert=true; }
    document.body.append(exitDialog);
    exitDialog.querySelector('button').addEventListener('click', closeExitDialog);
    exitDialog.addEventListener('click', event => { if (event.target === exitDialog) closeExitDialog(); });
    document.addEventListener('keydown', onExitEscape);
    exitDialog.querySelector('button').focus();
  };
  if (localPreview && new URLSearchParams(location.search).get('preview_exit') === '1') showExitDialog();
  document.addEventListener('mouseout', event => {
    if (!event.relatedTarget && event.clientY <= 8 && matchMedia('(pointer: fine)').matches) showExitDialog();
  });
  let highWater = 0;
  let lastScroll = { y: scrollY, time: performance.now() };
  addEventListener('scroll', () => {
    if (!matchMedia('(pointer: coarse)').matches || prompted) return;
    const now = performance.now();
    highWater = Math.max(highWater, scrollY);
    if (highWater > 900 && lastScroll.y - scrollY > 320 && now - lastScroll.time < 600) showExitDialog();
    if (now - lastScroll.time > 600 || scrollY >= lastScroll.y) lastScroll = { y: scrollY, time: now };
  }, { passive: true });
})();

// Animate disclosure height in both directions without a closing snap.
document.querySelectorAll('details:not([data-pick-disclosure]):not([data-native-disclosure])').forEach(details => {
  const summary = details.querySelector(':scope > summary');
  if (!summary) return;
  let animation, expanded = details.open;
  summary.addEventListener('click', event => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    const from = details.getBoundingClientRect().height;
    animation?.cancel(); expanded = !expanded;
    details.style.height = ''; details.style.overflow = 'hidden';
    details.open = true;
    const to = expanded ? details.getBoundingClientRect().height : summary.getBoundingClientRect().height;
    animation = details.animate([{height:`${from}px`},{height:`${to}px`}], {duration:expanded?400:350,easing:'cubic-bezier(.22,1,.36,1)'});
    animation.onfinish = () => { details.open = expanded; details.style.height = ''; details.style.overflow = ''; animation = null; };
  });
});

// Free Board changes grid span as well as height. Commit that layout once and
// let snapshots bridge the old/new geometry instead of animating live reflow.
(() => {
  const card = document.querySelector('[data-pick-disclosure]');
  if (!card) return;
  const summary = card.querySelector(':scope > summary');
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const localAudit = ['localhost','127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('motionAudit');
  let transition, revision=0, target=card.open, motions=[];
  const probe = () => {
    if (!localAudit) return () => {};
    let last, active=true, frames=[];
    const tick = time => {if(!active)return;if(last!==undefined)frames.push(time-last);last=time;requestAnimationFrame(tick);};
    requestAnimationFrame(tick);
    return () => {active=false;card.setAttribute('data-pick-motion',JSON.stringify({frames:frames.length,max:Math.max(0,...frames),over25:frames.filter(n=>n>25).length}));};
  };
  summary.addEventListener('click', event => {
    event.preventDefault();target=!target;const current=++revision;
    transition?.skipTransition();motions.forEach(a=>a.cancel());motions=[];
    const finishProbe=probe();card.dataset.pickPhase=target?'opening':'closing';
    const settle = () => {finishProbe();if(current!==revision)return;delete root.dataset.pickTransition;card.dataset.pickPhase=target?'open':'closed';transition=null;};
    const update = () => {if(current===revision)card.open=target;};
    if(reduced.matches){update();settle();return;}
    if(document.startViewTransition){
      root.dataset.pickTransition=target?'open':'close';
      card.dataset.pickMotionMode='snapshots';
      transition=document.startViewTransition(update);
      transition.ready.then(()=>{delete card.dataset.pickTransitionError;},error=>{card.dataset.pickTransitionError=error.message;});
      transition.finished.then(settle,settle);
      return;
    }
    // Older engines keep the same working details control, with short fades
    // and compositor movement of surrounding cards rather than blocked height.
    card.dataset.pickMotionMode='fallback';
    const siblings=[...card.parentElement.children].filter(e=>e!==card&&!e.hidden);
    const before=siblings.map(e=>e.getBoundingClientRect());
    update();
    motions=[card.animate([{opacity:.4},{opacity:1}],{duration:250,easing:'cubic-bezier(.22,1,.36,1)'})];
    siblings.forEach((e,i)=>{const after=e.getBoundingClientRect(),dx=before[i].left-after.left,dy=before[i].top-after.top;if(dx||dy)motions.push(e.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:250,easing:'cubic-bezier(.22,1,.36,1)'}));});
    Promise.all(motions.map(a=>a.finished.catch(()=>{}))).then(settle);
  });
  document.addEventListener('click',event=>{if(event.target.closest('a[href]'))transition?.skipTransition();});
  reduced.addEventListener('change',()=>{if(reduced.matches){transition?.skipTransition();motions.forEach(a=>a.cancel());}});
})();
