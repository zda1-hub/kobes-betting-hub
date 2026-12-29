// Shared with Next's bundled API routes in the custom, single-process server.
// Fail closed if the app is accidentally started with next start.
const key=Symbol.for('kbh.companion.identity');
function install(fn){ globalThis[key]=fn; }
async function getUser(req){ return (await globalThis[key]?.(req))?.user || null; }
module.exports={install,getUser};
