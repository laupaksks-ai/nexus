const crypto=require('crypto');
const b64=(o)=>Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');
const now=Math.floor(Date.now()/1000);
const payload={sub:'11111111-1111-4111-8111-111111111111',email:'demo@vetguard.app',role:'authenticated',aud:'authenticated',exp:now+86400*30,iat:now,session_id:'s1'};
const h=b64({alg:'HS256',typ:'JWT'}), p=b64(payload);
const sig=crypto.createHmac('sha256','x').update(h+'.'+p).digest('base64url');
const token=`${h}.${p}.${sig}`;
const session={access_token:token,token_type:'bearer',expires_in:86400*30,expires_at:now+86400*30,refresh_token:'r',user:{id:payload.sub,email:payload.email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}};
module.exports={cookie:{name:'sb-localhost-auth-token',value:'base64-'+b64(session),domain:'localhost',path:'/'}};
