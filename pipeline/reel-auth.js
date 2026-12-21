'use strict';
async function check(providers,env){
  const checks=await Promise.all(Object.entries(providers).map(async ([name,auth])=>{
    try{await auth(env);return [name,'verified'];}
    catch(error){return [name,error.reason||'API verification failed'];}
  }));
  console.log(JSON.stringify(Object.fromEntries(checks)));
  if(checks.some(([,status])=>status!=='verified'))process.exitCode=1;
}
if(require.main===module)check(require('./reel-providers'),process.env);
module.exports=check;
