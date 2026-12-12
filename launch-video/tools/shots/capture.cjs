const {chromium}=require('playwright');const {cookie}=require('./auth.cjs');
const A='854e3a3a-07a3-4739-98ab-2bf0a5efa7db', I='d0085ceb-6c71-4bb2-89de-43f4b47dc676', AI='ddb320b3-f82a-4855-8504-9d6e6b048cd1', INC='71e7e10c-87af-4038-ae6f-eaa07d89bb54';
const routes={dashboard:'/dashboard',animals:'/animals',animal:`/animals/${A}`,animal_history:`/animals/${A}?tab=history`,animal_vacc:`/animals/${A}?tab=vaccinations`,
 inspections:'/inspections',inspection:`/inspections/${I}`,inspection_new:'/inspections/new',calendar:'/calendar',alerts:'/alerts',label:`/animals/${A}/label`,scan:'/scan',
 reports:'/reports',map:'/map',biosecurity:'/biosecurity',bio_detail:'/biosecurity/higiene-basica',intelligence:'/intelligence',analysis:`/intelligence/${AI}`,incident:`/incidents/${INC}`,statistics:'/statistics',field:'/field'};
(async()=>{const b=await chromium.launch();
 const only=process.argv[2]?process.argv[2].split(','):null;
 for(const [mode,opts] of [['m',{viewport:{width:430,height:932},deviceScaleFactor:3,isMobile:true,hasTouch:true}],...(process.env.DESK?[['d',{viewport:{width:1600,height:1000},deviceScaleFactor:2}]]:[])]){
  const c=await b.newContext({...opts,colorScheme:'dark',reducedMotion:'reduce'});await c.addCookies([cookie]);
  await c.addInitScript(()=>{try{sessionStorage.setItem('vg-splash','1')}catch{}});
  const pg=await c.newPage();
  for(const [k,u] of Object.entries(routes)){ if(only&&!only.includes(k))continue;
   const r=await pg.goto('http://localhost:3000'+u,{waitUntil:'networkidle'}).catch(e=>null);await pg.waitForTimeout(2500);
   if(mode==='m'){await pg.screenshot({path:`/home/user/vg-tools/shots/mv_${k}.png`});
     await pg.evaluate(()=>{for(const el of document.querySelectorAll('body *')){const cs=getComputedStyle(el);if(cs.position==='fixed'){const r=el.getBoundingClientRect();if(r.bottom>=innerHeight-2&&r.top>innerHeight/2)el.style.display='none';}}});}
   await pg.screenshot({path:`/home/user/vg-tools/shots/${mode}_${k}.png`,fullPage:true});
   console.log(mode,k,r&&r.status());}
  await c.close();}
 await b.close();})();
