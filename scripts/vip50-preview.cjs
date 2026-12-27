// Local preview only. No Discord credentials or network calls.
const {welcomePin,freeOffer}=require('../bot/lib/vip-trial');
const free='1539061878062583848';
console.log(JSON.stringify({welcome:welcomePin(),freePickButtons:freeOffer({},free,free).components},null,2));
