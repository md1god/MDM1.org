// Official campaign connectors for MDM1 Office.
// Meta OAuth is user-scoped; Telegram targets are accepted only when the bot is an administrator.
// Tokens are encrypted at rest and never returned to the browser.
type ConnectorUser = { id: string; email: string };
type Send = (data: unknown, status?: number) => Response;
const env = (k: string) => (Deno.env.get(k) || "").trim();
const apiBase = () => env("SUPABASE_URL").replace(/\/+$/, "");
const serviceKey = () => env("SUPABASE_SERVICE_ROLE_KEY");
const graphVersion = () => env("META_GRAPH_API_VERSION") || "v27.0";
// First rollout is company-owner-only. Missing allowlist fails closed.
const connectorOwnerId = () => env("OFFICE_CONNECTOR_OWNER_USER_ID");
const isConnectorOwner = (userId: string) => !!connectorOwnerId() && userId === connectorOwnerId();
const approvalTtlSeconds = 300;
const currentKeyVersion = () => { const value=Number(env("OFFICE_CONNECTOR_ENCRYPTION_KEY_CURRENT_VERSION") || 1); return Number.isInteger(value) && value>=1 && value<=99 ? value : 1; };
const keyForVersion = (version: number) => env(version === 1 ? "OFFICE_CONNECTOR_ENCRYPTION_KEY_V1" : `OFFICE_CONNECTOR_ENCRYPTION_KEY_V${version}`) || (version === 1 ? env("OFFICE_CONNECTOR_ENCRYPTION_KEY") : "");
function b64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
function fromB64url(value: string) { const raw=value.replace(/-/g,"+").replace(/_/g,"/"); return Uint8Array.from(atob(raw+"=".repeat((4-raw.length%4)%4)),c=>c.charCodeAt(0)); }
async function hmac(value: string, secret: string) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)));
}
async function signedApprovalReceipt(userId: string, provider: string, accountId: string, intentId: string, contentHash: string) {
  const secret=env("OFFICE_APPROVAL_SIGNING_SECRET");
  if (!secret) throw new Error("OFFICE_APPROVAL_SIGNING_SECRET is not configured");
  const payload={v:1,sub:userId,provider,accountId,intentId,contentHash,exp:Math.floor(Date.now()/1000)+approvalTtlSeconds};
  const encoded=b64url(new TextEncoder().encode(JSON.stringify(payload)));
  return `v1.${encoded}.${b64url(await hmac(`v1.${encoded}`,secret))}`;
}
async function verifyApprovalReceipt(receipt: string, userId: string, provider: string, accountId: string, intentId: string, contentHash: string) {
  const parts=String(receipt||"").split(".");
  if (parts.length!==3 || parts[0]!=="v1") return false;
  const secret=env("OFFICE_APPROVAL_SIGNING_SECRET");
  if (!secret) return false;
  let payload:any;
  try { payload=JSON.parse(new TextDecoder().decode(fromB64url(parts[1]))); } catch (_) { return false; }
  if (payload?.v!==1 || payload.sub!==userId || payload.provider!==provider || payload.accountId!==accountId || payload.intentId!==intentId || payload.contentHash!==contentHash || Number(payload.exp||0)<Math.floor(Date.now()/1000)) return false;
  const expected=await hmac(`${parts[0]}.${parts[1]}`,secret), actual=fromB64url(parts[2]);
  return expected.length===actual.length && expected.every((value,index)=>value===actual[index]);
}

async function db(path: string, method = "GET", body?: unknown, prefer?: string) {
  const base = apiBase(), key = serviceKey();
  if (!base || !key) throw new Error("connector database unavailable");
  const headers: Record<string,string> = { apikey:key, Authorization:"Bearer "+key, "Content-Type":"application/json" };
  if (prefer) headers.Prefer = prefer;
  return fetch(base+"/rest/v1"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
async function encryptToken(token: string): Promise<string> {
  const version = currentKeyVersion();
  const raw = keyForVersion(version);
  if (!raw) throw new Error(`OFFICE_CONNECTOR_ENCRYPTION_KEY_V${version} is not configured`);
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(raw), c=>c.charCodeAt(0)); } catch (_) { throw new Error("connector encryption key must be base64-encoded 32 bytes"); }
  if (bytes.length !== 32) throw new Error("connector encryption key must be base64-encoded 32 bytes");
  const keyBytes = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const key = await crypto.subtle.importKey("raw",keyBytes,{name:"AES-GCM"},false,["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(token));
  const out = new Uint8Array(iv.length+cipher.byteLength); out.set(iv); out.set(new Uint8Array(cipher),iv.length);
  return JSON.stringify({v:version,c:btoa(String.fromCharCode(...out))});
}
async function decryptToken(value: string, storedVersion = 1): Promise<string> {
  let packedValue=value;
  try { const envelope=JSON.parse(value); if (envelope?.v && envelope?.c) { storedVersion=Number(envelope.v); packedValue=String(envelope.c); } } catch (_) { /* legacy raw ciphertext uses version 1 */ }
  const raw = keyForVersion(storedVersion);
  if (!raw) throw new Error(`OFFICE_CONNECTOR_ENCRYPTION_KEY_V${storedVersion} is not configured`);
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(raw), c=>c.charCodeAt(0)); } catch (_) { throw new Error("connector encryption key must be base64-encoded 32 bytes"); }
  if (bytes.length !== 32) throw new Error("connector encryption key must be base64-encoded 32 bytes");
  const keyBytes = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const key = await crypto.subtle.importKey("raw",keyBytes,{name:"AES-GCM"},false,["decrypt"]);
  const packed = Uint8Array.from(atob(packedValue), c=>c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:packed.slice(0,12)},key,packed.slice(12));
  return new TextDecoder().decode(plain);
}
async function sha256(value: string) {
  const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");
}
function randomState() { const b=crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); }
async function graph(path: string, token: string, method="GET", body?: Record<string,unknown>) {
  const url = new URL("https://graph.facebook.com/"+graphVersion()+"/"+path);
  const appSecret=env("META_APP_SECRET");
  if (!appSecret) throw new Error("Meta app secret is not configured");
  const hmacKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(appSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const proofBytes=await crypto.subtle.sign("HMAC",hmacKey,new TextEncoder().encode(token));
  const proof=Array.from(new Uint8Array(proofBytes)).map(x=>x.toString(16).padStart(2,"0")).join("");
  url.searchParams.set("appsecret_proof",proof);
  const headers: Record<string,string> = { Authorization:"Bearer "+token };
  if (method==="POST") headers["Content-Type"]="application/json";
  return fetch(url,{method,headers,body:body?JSON.stringify(body):undefined});
}
async function storeMetaAccounts(user: ConnectorUser, accessToken: string) {
  const saved:any[]=[];
  let after="";
  for (let pageIndex=0;pageIndex<20;pageIndex++) {
    const query="me/accounts?limit=100&fields=id,name,access_token,instagram_business_account{id,username}"+
      (after ? "&after="+encodeURIComponent(after) : "");
    const pagesRes=await graph(query,accessToken);
    const pagesBody=await pagesRes.json().catch(()=>({}));
    if (!pagesRes.ok || !Array.isArray(pagesBody.data)) {
      throw new Error("Meta did not return managed Pages; check granted permissions");
    }
    for (const page of pagesBody.data) {
      if (!page?.id || !page?.access_token) continue;
      const encrypted=await encryptToken(String(page.access_token));
      const row={user_id:user.id,provider:"facebook",account_id:String(page.id),account_name:String(page.name||"Facebook Page"),encrypted_token:encrypted,metadata:{page_id:String(page.id)},encryption_key_version:currentKeyVersion(),status:"connected",updated_at:new Date().toISOString()};
      const r=await db("/office_connected_accounts?on_conflict=user_id,provider,account_id","POST",row,"resolution=merge-duplicates,return=representation");
      if (!r.ok) throw new Error("could not save Facebook Page connector");
      saved.push({provider:"facebook",accountId:String(page.id),name:String(page.name||"Facebook Page")});
      const ig=page.instagram_business_account;
      if (ig?.id) {
        const ir=await db("/office_connected_accounts?on_conflict=user_id,provider,account_id","POST",{
          user_id:user.id,provider:"instagram",account_id:String(ig.id),account_name:String(ig.username||"Instagram professional account"),
          encrypted_token:encrypted,metadata:{page_id:String(page.id),instagram_user_id:String(ig.id)},encryption_key_version:currentKeyVersion(),status:"connected",updated_at:new Date().toISOString()
        },"resolution=merge-duplicates,return=representation");
        if (!ir.ok) throw new Error("could not save Instagram connector");
        saved.push({provider:"instagram",accountId:String(ig.id),name:String(ig.username||"Instagram")});
      }
    }
    after=String(pagesBody.paging?.cursors?.after||"");
    if (!pagesBody.paging?.next || !after) break;
  }
  return saved;
}
export async function handleMetaOAuthCallback(req: Request): Promise<Response> {
  const url=new URL(req.url), code=url.searchParams.get("code")||"", state=url.searchParams.get("state")||"";
  const fail=(msg:string)=>new Response("<!doctype html><meta charset=utf-8><title>MDM1 connector</title><p>تعذر ربط حساب Meta: "+msg.replace(/[<>]/g,"")+"</p>",{status:400,headers:{"content-type":"text/html; charset=utf-8"}});
  if (!code || !state) return fail("OAuth response is incomplete");
  const stateHash=await sha256(state);
  const claim=await db("/rpc/office_connector_oauth_consume","POST",{p_state_hash:stateHash});
  if (!claim.ok) return fail("OAuth state validation failed");
  const rows=await claim.json().catch(()=>[]);
  const userId=Array.isArray(rows)?rows[0]?.user_id:null;
  if (!userId) return fail("OAuth state expired or already used");
  if (!isConnectorOwner(String(userId))) return fail("This Office account is not authorized to link publishing accounts");
  const appId=env("META_APP_ID"), appSecret=env("META_APP_SECRET"), redirect=env("OFFICE_META_REDIRECT_URI");
  if (!appId||!appSecret||!redirect) return fail("Meta OAuth secrets or redirect URI are not configured");
  const tokenUrl=new URL("https://graph.facebook.com/"+graphVersion()+"/oauth/access_token");
  for (const [key,value] of Object.entries({client_id:appId,client_secret:appSecret,redirect_uri:redirect,code})) tokenUrl.searchParams.set(key,value);
  const tokenRes=await fetch(tokenUrl); const tokenBody=await tokenRes.json().catch(()=>({}));
  if (!tokenRes.ok || !tokenBody.access_token) return fail("Meta token exchange failed");
  const longUrl=new URL("https://graph.facebook.com/"+graphVersion()+"/oauth/access_token");
  for (const [key,value] of Object.entries({grant_type:"fb_exchange_token",client_id:appId,client_secret:appSecret,fb_exchange_token:String(tokenBody.access_token)})) longUrl.searchParams.set(key,value);
  const longRes=await fetch(longUrl); const longBody=await longRes.json().catch(()=>({}));
  if (!longRes.ok || !longBody.access_token) return fail("Meta long-lived token exchange failed");
  try {
    const saved=await storeMetaAccounts({id:String(userId),email:""},String(longBody.access_token));
    const target=env("OFFICE_APP_URL")||"https://mdm1.org/office/";
    return Response.redirect(target+"?connector=meta&connected="+encodeURIComponent(String(saved.length)),303);
  } catch (e) { return fail((e as Error).message||"account import failed"); }
}
export async function handleConnectorAction(action: string, body: any, user: ConnectorUser, send: Send) {
  if (!isConnectorOwner(user.id)) return send({ok:false,error:"Official publishing connectors are restricted to the configured Office owner"},403);
  if (action==="connector_oauth_start") {
    const appId=env("META_APP_ID"), redirect=env("OFFICE_META_REDIRECT_URI");
    if (!appId||!redirect) return send({ok:false,error:"Meta OAuth is not configured on the Relay"},503);
    const state=randomState(), expires=new Date(Date.now()+10*60_000).toISOString();
    const saved=await db("/office_connector_oauth_states","POST",{state_hash:await sha256(state),user_id:user.id,expires_at:expires,used:false},"return=minimal");
    if (!saved.ok) return send({ok:false,error:"could not create OAuth state"},502);
    const u=new URL("https://www.facebook.com/"+graphVersion()+"/dialog/oauth");
    u.searchParams.set("client_id",appId); u.searchParams.set("redirect_uri",redirect);
    u.searchParams.set("state",state);
    u.searchParams.set("scope","pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish");
    u.searchParams.set("response_type","code");
    return send({ok:true,provider:"meta",authorizeUrl:u.toString(),expiresAt:expires});
  }
  if (action==="connector_accounts") {
    const r=await db("/office_connected_accounts?user_id=eq."+encodeURIComponent(user.id)+"&select=provider,account_id,account_name,status,updated_at&order=provider,account_name");
    if (!r.ok) return send({ok:false,error:"could not list connected accounts"},502);
    return send({ok:true,accounts:await r.json()});
  }
  if (action==="connector_telegram_link") {
    const chatId=String(body.chatId||"").trim();
    if (!/^-?\d{5,20}$/.test(chatId)) return send({ok:false,error:"A valid Telegram channel/group chat ID is required"},400);
    const bot=env("TELEGRAM_BOT_TOKEN");
    if (!bot) return send({ok:false,error:"Telegram bot is not configured on the Relay"},503);
    const check=await fetch("https://api.telegram.org/bot"+bot+"/getChatMember?chat_id="+encodeURIComponent(chatId)+"&user_id="+encodeURIComponent(env("OFFICE_TELEGRAM_BOT_USER_ID")));
    const checkBody=await check.json().catch(()=>({}));
    if (!check.ok || !checkBody.ok || !["administrator","creator"].includes(String(checkBody.result?.status))) {
      return send({ok:false,error:"The configured bot must be an administrator in this channel/group"},400);
    }
    const chat=await fetch("https://api.telegram.org/bot"+bot+"/getChat?chat_id="+encodeURIComponent(chatId));
    const chatBody=await chat.json().catch(()=>({}));
    if (!chat.ok||!chatBody.ok) return send({ok:false,error:"Telegram could not verify this destination"},400);
    const name=String(chatBody.result?.title||chatBody.result?.username||chatId).slice(0,160);
    const saved=await db("/office_connected_accounts?on_conflict=user_id,provider,account_id","POST",{
      user_id:user.id,provider:"telegram",account_id:chatId,account_name:name,encrypted_token:"",encryption_key_version:currentKeyVersion(),metadata:{chat_type:chatBody.result?.type||"unknown"},status:"connected",updated_at:new Date().toISOString()
    },"resolution=merge-duplicates,return=representation");
    if (!saved.ok) return send({ok:false,error:"could not save Telegram destination"},502);
    return send({ok:true,provider:"telegram",accountId:chatId,name});
  }
  if (action==="connector_issue_approval_receipt") {
    const provider=String(body.provider||"").toLowerCase(), accountId=String(body.accountId||"").trim();
    const text=String(body.text||"").trim(), imageUrl=String(body.imageUrl||"");
    const intentId=String(body.intentId||"").trim();
    if (body.approved!==true) return send({ok:false,error:"explicit publish approval is required"},403);
    if (!["facebook","instagram","telegram"].includes(provider) || !accountId || !text || text.length>5000 || !intentId || intentId.length>100) return send({ok:false,error:"invalid approval payload"},400);
    if (provider==="telegram" && text.length>4096) return send({ok:false,error:"Telegram message exceeds 4096 characters"},400);
    if (provider==="instagram" && (text.length>2200 || !/^https:\/\//i.test(imageUrl))) return send({ok:false,error:"Instagram requires a caption and public HTTPS image"},400);
    if (imageUrl && !/^https:\/\//i.test(imageUrl)) return send({ok:false,error:"campaign image URL must use HTTPS"},400);
    const found=await db("/office_connected_accounts?user_id=eq."+encodeURIComponent(user.id)+"&provider=eq."+provider+"&account_id=eq."+encodeURIComponent(accountId)+"&status=eq.connected&select=account_id&limit=1");
    const rows=await found.json().catch(()=>[]);
    if (!found.ok || !Array.isArray(rows) || !rows[0]) return send({ok:false,error:"connected account not found for this user"},404);
    const contentHash=await sha256(provider+"\n"+accountId+"\n"+text+"\n"+imageUrl);
    return send({ok:true,approvalReceipt:await signedApprovalReceipt(user.id,provider,accountId,intentId,contentHash),expiresIn:approvalTtlSeconds});
  }
  if (action==="connector_send") {
    const provider=String(body.provider||"").toLowerCase();
    const accountId=String(body.accountId||"").trim();
    const text=String(body.text||"").trim();
    const target=String(body.target||"").trim();
    const approved=body.approved===true;
    if (!approved) return send({ok:false,error:"explicit publish approval is required"},403);
    if (!["facebook","instagram","telegram"].includes(provider)) return send({ok:false,error:"unsupported publishing provider"},400);
    if (!accountId||!text||text.length>5000) return send({ok:false,error:"accountId and campaign text (1-5000 chars) are required"},400);
    if (provider==="telegram" && text.length>4096) return send({ok:false,error:"Telegram message exceeds 4096 characters"},400);
    if (provider==="instagram" && text.length>2200) return send({ok:false,error:"Instagram caption exceeds 2200 characters"},400);
    const requestedImage=String(body.imageUrl||"");
    if (requestedImage && !/^https:\/\//i.test(requestedImage)) return send({ok:false,error:"campaign image URL must use HTTPS"},400);
    const approvalReceipt=String(body.approvalReceipt||"");
    if (!approvalReceipt) return send({ok:false,error:"signed approval receipt is required"},403);
    const found=await db("/office_connected_accounts?user_id=eq."+encodeURIComponent(user.id)+"&provider=eq."+provider+"&account_id=eq."+encodeURIComponent(accountId)+"&status=eq.connected&select=account_id,encrypted_token,encryption_key_version,metadata&limit=1");
    const accounts=await found.json().catch(()=>[]);
    if (!found.ok||!Array.isArray(accounts)||!accounts[0]) return send({ok:false,error:"connected account not found for this user"},404);
    const account=accounts[0];
    const intentId=String(body.intentId||"").slice(0,100);
    if (!intentId) return send({ok:false,error:"intentId is required for one-time publish protection"},400);
    const imageUrl=String(body.imageUrl||"");
    const contentHash=await sha256(provider+"\n"+accountId+"\n"+text+"\n"+imageUrl);
    if (!await verifyApprovalReceipt(approvalReceipt,user.id,provider,accountId,intentId,contentHash)) return send({ok:false,error:"invalid or expired signed approval receipt"},403);
    let bot="";
    let token="";
    if (provider==="telegram") {
      bot=env("TELEGRAM_BOT_TOKEN");
      if (!bot) return send({ok:false,error:"Telegram bot is not configured"},503);
    } else {
      token=await decryptToken(String(account.encrypted_token||""),Number(account.encryption_key_version||1));
      if (Number(account.encryption_key_version||1)!==currentKeyVersion()) {
        const rotated=await encryptToken(token);
        await db("/office_connected_accounts?user_id=eq."+encodeURIComponent(user.id)+"&provider=eq."+provider+"&account_id=eq."+encodeURIComponent(accountId),"PATCH",{encrypted_token:rotated,encryption_key_version:currentKeyVersion(),updated_at:new Date().toISOString()});
      }
      if (provider==="instagram" && !/^https:\/\//i.test(imageUrl)) {
        return send({ok:false,error:"Instagram publishing requires a public HTTPS imageUrl"},400);
      }
    }
    const dailyLimit=provider==="telegram"?20:10;
    const reserve=await db("/rpc/office_connector_publish_reserve","POST",{
      p_user_id:user.id,p_intent_id:intentId,p_provider:provider,p_account_id:accountId,
      p_content_hash:contentHash,p_daily_limit:dailyLimit
    });
    const reservation=await reserve.json().catch(()=>[]);
    if (!reserve.ok || !Array.isArray(reservation) || !reservation[0]) {
      return send({ok:false,error:"could not reserve one-time publication"},502);
    }
    if (!reservation[0].reserved) {
      const duplicate=reservation[0].error==="duplicate_intent";
      return send({ok:false,error:duplicate?"this approved intent was already submitted":"daily publishing limit reached",code:reservation[0].error},duplicate?409:429);
    }
    const markFailed=async (reason:string) => {
      await db("/office_connector_publications?user_id=eq."+encodeURIComponent(user.id)+"&intent_id=eq."+encodeURIComponent(intentId),"PATCH",{
        status:"failed",provider_result:{error:String(reason).slice(0,240)},completed_at:new Date().toISOString()
      });
    };
    let result:any={};
    if (provider==="telegram") {
      const res=await fetch("https://api.telegram.org/bot"+bot+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:accountId,text,disable_web_page_preview:true})});
      const data=await res.json().catch(()=>({}));
      if (!res.ok||!data.ok) { await markFailed("Telegram publish failed"); return send({ok:false,error:"Telegram publish failed",providerStatus:res.status},502); }
      result={messageId:data.result?.message_id||null};
    } else {
      if (provider==="facebook") {
        const edge=requestedImage ? "photos" : "feed";
        const payload=requestedImage ? {url:requestedImage,caption:text,published:true} : {message:text};
        const res=await graph(encodeURIComponent(accountId)+"/"+edge,token,"POST",payload);
        const data=await res.json().catch(()=>({}));
        if (!res.ok||!data.id) { await markFailed("Facebook Page publish failed"); return send({ok:false,error:"Facebook Page publish failed",providerStatus:res.status,details:data.error?.message||null},502); }
        result={postId:data.id,media:requestedImage?"photo":"text"};
      } else {
        const media=await graph(encodeURIComponent(accountId)+"/media",token,"POST",{image_url:imageUrl,caption:text});
        const mediaData=await media.json().catch(()=>({}));
        if (!media.ok||!mediaData.id) { await markFailed("Instagram media container creation failed"); return send({ok:false,error:"Instagram media container creation failed",providerStatus:media.status},502); }
        let ready=false;
        for (let attempt=0;attempt<8;attempt++) {
          const statusRes=await graph(encodeURIComponent(String(mediaData.id))+"?fields=status_code",token);
          const statusBody=await statusRes.json().catch(()=>({}));
          const statusCode=String(statusBody.status_code||"");
          if (statusCode==="FINISHED") { ready=true; break; }
          if (statusCode==="ERROR" || statusCode==="EXPIRED") break;
          await new Promise(resolve=>setTimeout(resolve,1500));
        }
        if (!ready) { await markFailed("Instagram media container was not ready"); return send({ok:false,error:"Instagram media processing did not finish; check the account before retrying"},502); }
        const publish=await graph(encodeURIComponent(accountId)+"/media_publish",token,"POST",{creation_id:mediaData.id});
        const publishData=await publish.json().catch(()=>({}));
        if (!publish.ok||!publishData.id) { await markFailed("Instagram publish failed"); return send({ok:false,error:"Instagram publish failed",providerStatus:publish.status},502); }
        result={mediaId:publishData.id};
      }
    }
    const completedAt=new Date().toISOString();
    await db("/office_connector_publications?user_id=eq."+encodeURIComponent(user.id)+"&intent_id=eq."+encodeURIComponent(intentId),"PATCH",{
      status:"published",provider_result:result,completed_at:completedAt
    });
    return send({ok:true,published:true,provider,accountId,providerResult:result,completedAt});
  }
  return send({ok:false,error:"unknown connector action"},400);
}
