const {chromium}=require('playwright');const {cookie}=require('./auth.cjs');
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:430,height:932},deviceScaleFactor:1,colorScheme:'dark',isMobile:true,hasTouch:true});
await c.addCookies([cookie]);const pg=await c.newPage();
for(const u of process.argv.slice(2)){const r=await pg.goto('http://localhost:3000'+u,{waitUntil:'networkidle'});await pg.waitForTimeout(1500);console.log(u,r.status(),pg.url());await pg.screenshot({path:'/home/user/vg-tools/shots/probe'+u.replace(/\W/g,'_')+'.png'});}
await b.close();})();
