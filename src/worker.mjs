import {BASE,links,metadata,advance,argentinaDay,rssDocument,xml,canonical} from "./catalog.mjs";
const END="2016-11-15", BATCH=2;
const json=(obj,status=200)=>Response.json(obj,{status,headers:{"cache-control":"no-store"}});
const text=(body,status=200)=>new Response(body,{status,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
const get=async(db,key)=>(await db.prepare("SELECT value FROM config WHERE key=?").bind(key).first())?.value||"";
const set=(db,key,value)=>db.prepare("INSERT INTO config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,String(value)).run();
function authorized(request,env){
  if(!env.ADMIN_PASSWORD)return false;
  try{return atob((request.headers.get("Authorization")||"").replace(/^Basic\s+/i,""))==="admin:"+env.ADMIN_PASSWORD;}catch{return false;}
}
async function exclusive(db,work){
  const now=Date.now();
  const r=await db.prepare("UPDATE config SET value=? WHERE key='lock_until' AND CAST(value AS INTEGER)<?").bind(String(now+90000),now).run();
  if(!r.meta.changes)return {busy:true};
  try{return await work();}finally{await set(db,"lock_until",0);}
}
async function fetchPage(url){
  const r=await fetch(url,{redirect:"follow",headers:{"User-Agent":"ArchivoFeinmann/1.0 (historical metadata catalog)","Accept":"text/html"},signal:AbortSignal.timeout(10000)});
  if(new URL(r.url).hostname!=="www.pagina12.com.ar"&&new URL(r.url).hostname!=="pagina12.com.ar")throw new Error("Redirección fuera del dominio");
  if([401,403,429].includes(r.status))throw new Error("BLOCK:"+r.status);
  if([404,410].includes(r.status))return null;
  if(!r.ok)throw new Error("HTTP "+r.status);
  const html=await r.text();
  if(/<title[^>]*>[^<]*(just a moment|access denied|captcha)/i.test(html))throw new Error("BLOCK: página de desafío");
  return html;
}
async function enqueue(db,urls){
  if(!urls.length)return 0;
  const r=await db.batch(urls.map(url=>db.prepare("INSERT OR IGNORE INTO jobs(url,kind) VALUES(?,'article')").bind(url)));
  return r.reduce((n,x)=>n+(x.meta.changes||0),0);
}
async function processArticle(db,job){
  const html=await fetchPage(job.url);
  if(html===null){await db.prepare("UPDATE jobs SET status='missing',detail='HTTP 404/410' WHERE url=?").bind(job.url).run();return "missing";}
  const m=metadata(html,job.url);
  if(!m.ok){await db.prepare("UPDATE jobs SET status='review',detail=? WHERE url=?").bind(m.reason,job.url).run();return "review";}
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO entries(url,title,original_date,author,evidence) VALUES(?,?,?,?,?)").bind(m.url,m.title,m.original_date,m.author,m.evidence),
    db.prepare("UPDATE jobs SET status='done',detail=NULL WHERE url=?").bind(job.url)
  ]);
  return "done";
}
async function processIndex(db,key){
  const cursor=await get(db,key);
  if(cursor==="done")return "finished";
  const modern=key==="author_page";
  if(!modern&&cursor>END){await set(db,key,"done");return "finished";}
  if(key==="daily"&&cursor>="2002-01-01"&&[0,6].includes(new Date(cursor+"T00:00:00Z").getUTCDay())){await set(db,key,advance(cursor,1));return "skip";}
  const url=modern?BASE+"/autores/jose-pablo-feinmann/?page="+cursor:BASE+"/diario/contratapa/index-"+cursor+".html";
  const next=modern?String(Number(cursor)+1):advance(cursor,["sunday","saturday"].includes(key)?7:1);
  try{
    const html=await fetchPage(url);
    let found=html?links(html,url,!modern):[];
    if(modern&&!found.length){
      const alternate=BASE+"/autores/jose-pablo-feinmann/"+cursor+"/";
      const extra=await fetchPage(alternate);
      if(extra)found=[...new Set([...found,...links(extra,alternate,false)])];
    }
    const added=await enqueue(db,found);
    await db.prepare("INSERT OR REPLACE INTO jobs(url,kind,status,detail) VALUES(?,?,?,?)").bind(url,key,html?"done":"missing","Candidatos: "+found.length+"; nuevos: "+added).run();
    if(modern){
      const misses=added?0:Number(await get(db,"author_empty")||0)+1;
      await set(db,"author_empty",misses);
      await set(db,key,misses>=3?"done":next);
    }else await set(db,key,next);
    return "indexed";
  }catch(e){
    if(String(e.message).startsWith("BLOCK:"))throw e;
    const old=await db.prepare("SELECT tries FROM jobs WHERE url=?").bind(url).first();
    const tries=Number(old?.tries||0)+1;
    await db.prepare("INSERT INTO jobs(url,kind,status,tries,detail) VALUES(?,?,'error',?,?) ON CONFLICT(url) DO UPDATE SET tries=excluded.tries,status='error',detail=excluded.detail").bind(url,key,tries,String(e.message)).run();
    if(tries>=3)await set(db,key,next);
    return "error";
  }
}
async function scan(db){
  const summary={examined:0,verified:0,review:0,errors:0,indexed:0};
  const started=Date.now();
  await set(db,"last_scan_started",new Date(started).toISOString());
  await db.prepare("UPDATE jobs SET status='pending',tries=0,detail=NULL WHERE kind='article' AND status='review' AND detail='fecha no confirmada'").run();
  if(await get(db,"priority_v013")!=="1"){
    const sunday=await get(db,"sunday");
    if(sunday!=="done"&&sunday<"2002-01-06")await set(db,"sunday","2002-01-06");
    await set(db,"saturday","2002-01-05");
    await enqueue(db,[
      BASE+"/diario/contratapa/13-8160-2002-07-27.html",
      BASE+"/diario/contratapa/13-20201-2003-05-17.html",
      BASE+"/diario/contratapa/13-102757-2008-04-20.html",
      BASE+"/diario/contratapa/13-157694-2010-11-28.html"
    ]);
    await set(db,"priority_v013",1);
  }
  const turn=Number(await get(db,"scan_turn")||0)%2;
  for(let i=0;i<BATCH;i++){
    if(i>0&&Date.now()-started>15000)break;
    const phase=(turn+i)%2;
    const job=await db.prepare("SELECT * FROM jobs WHERE status='pending' AND kind='article' ORDER BY created,url LIMIT 1").first();
    try{
      if(job&&phase===1){
        const result=await processArticle(db,job);summary.examined++;if(result==="done")summary.verified++;if(result==="review")summary.review++;
      }else{
        const prefer=await get(db,"index_preference");
        const order=["author_page","sunday","saturday"];
        const pos=Math.max(0,order.indexOf(prefer));
        const keys=[...order.slice(pos),...order.slice(0,pos),"daily"];
        let key=null;for(const k of keys){if(await get(db,k)!=="done"){key=k;break;}}
        if(key){await set(db,"index_preference",order[(order.indexOf(key)+1)%order.length]);const result=await processIndex(db,key);if(result==="indexed")summary.indexed++;if(result==="error")summary.errors++;}
        else if(job){const result=await processArticle(db,job);summary.examined++;if(result==="done")summary.verified++;if(result==="review")summary.review++;}
        else{await set(db,"import",0);break;}
      }
    }catch(e){
      if(String(e.message).startsWith("BLOCK:")){await set(db,"import",0);await set(db,"last_error",String(e.message));summary.blocked=String(e.message);break;}
      if(job){const tries=job.tries+1;await db.prepare("UPDATE jobs SET tries=?,status=?,detail=? WHERE url=?").bind(tries,tries>=3?"error":"pending",String(e.message),job.url).run();}
      summary.errors++;
    }
  }
  await set(db,"scan_turn",1-turn);
  await set(db,"last_scan_result",JSON.stringify(summary));
  await set(db,"last_scan",new Date().toISOString());
  return summary;
}
async function release(db,now=new Date()){
  if(await get(db,"release")!=="1")return {paused:true};
  const day=argentinaDay(now);
  const r=await db.prepare("INSERT OR IGNORE INTO releases(day,url,released_at) SELECT ?,e.url,? FROM entries e WHERE length(trim(coalesce(e.body,'')))>0 AND NOT EXISTS(SELECT 1 FROM releases r WHERE r.url=e.url) ORDER BY e.original_date,e.url LIMIT 1").bind(day,now.toISOString()).run();
  return {released:!!r.meta.changes,day};
}
async function status(db){
  const results=await db.batch([
    db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN length(trim(coalesce(body,'')))>0 THEN 1 ELSE 0 END) AS ready FROM entries"),
    db.prepare("SELECT kind,status,COUNT(*) AS total FROM jobs GROUP BY kind,status ORDER BY kind,status"),
    db.prepare("SELECT key,value FROM config"),
    db.prepare("SELECT COUNT(*) AS total FROM releases")
  ]);
  return {catalog:results[0].results[0],jobs:results[1].results,config:Object.fromEntries(results[2].results.map(r=>[r.key,r.value])),published:results[3].results[0].total};
}
async function panel(db){
  const s=await status(db);
  const rows=(await db.prepare("SELECT title,original_date,url FROM entries ORDER BY original_date DESC LIMIT 30").all()).results;
  const errors=(await db.prepare("SELECT url,status,detail FROM jobs WHERE status IN ('error','review') ORDER BY created DESC LIMIT 20").all()).results;
  const button=(path,label)=>'<form method="post" action="/admin/'+path+'"><button>'+label+'</button></form>';
  return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archivo Feinmann</title><style>body{font:16px system-ui;background:#f6f5f0;color:#18232c;max-width:960px;margin:32px auto;padding:16px}h1{font-family:Georgia,serif;font-size:38px}section{background:white;border:1px solid #ddd;padding:20px;border-radius:12px;margin:18px 0}button{background:#183853;color:white;padding:12px 16px;border:0;border-radius:7px;cursor:pointer}form{display:inline-block;margin:4px}li{margin:9px 0}a{color:#245a84}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Archivo Feinmann</h1><p>Catálogo histórico independiente · Página/12</p><section><h2>'+s.catalog.total+' contratapas verificadas</h2><p>Textos incorporados: '+(s.catalog.ready||0)+' · Distribuidas: '+s.published+'</p><p>Importación: '+(s.config.import==="1"?"activa":"pausada")+' · RSS: '+(s.config.release==="1"?"activo":"pausado")+'</p>'+button("start","Iniciar importación")+button("scan","Procesar lote")+button("pause","Pausar")+button("retry","Reintentar errores")+button("release-on","Habilitar RSS")+button("release-off","Pausar RSS")+'<details><summary>Importar textos de un archivo propio</summary><form method="post" action="/admin/bodies"><p>JSON: lista de objetos con url y body (hasta 50 por lote).</p><textarea name="data" rows="8" cols="45" required></textarea><br><button>Importar textos</button></form></details><p><a href="/rss/feinmann.xml">RSS</a> · <a href="/admin/catalog">Catálogo JSON</a> · <a href="/admin/status">Estado JSON</a></p><pre>'+xml(JSON.stringify({progreso:s.config,trabajos:s.jobs},null,2))+'</pre></section><section><h2>Últimos registros del catálogo</h2><ul>'+rows.map(r=>'<li><a href="'+xml(r.url)+'">'+xml(r.title)+'</a> — '+xml(r.original_date)+'</li>').join("")+'</ul></section><section><h2>Revisión y errores</h2><ul>'+errors.map(r=>'<li>'+xml(r.status)+' — <a href="'+xml(r.url)+'">'+xml(r.url)+'</a><br>'+xml(r.detail)+'</li>').join("")+'</ul></section></html>',{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
}
export default{
  async fetch(request,env){
    try{
      const u=new URL(request.url),db=env.DB,path=u.pathname;
      if(path==="/rss/feinmann.xml"&&request.method==="GET"){
        const entry=await get(db,"release")==="1"?await db.prepare("SELECT e.*,r.released_at FROM releases r JOIN entries e ON e.url=r.url WHERE r.day=?").bind(argentinaDay()).first():null;
        return new Response(rssDocument(entry,u.origin),{headers:{"content-type":"application/rss+xml; charset=utf-8","cache-control":"public,max-age=60"}});
      }
      if(path==="/health")return json({ok:true,service:"archivo-feinmann",version:"0.1.3"});
      if(!env.ADMIN_PASSWORD)return text("Configurá ADMIN_PASSWORD como secreto del Worker.",503);
      if(!authorized(request,env))return new Response("Acceso restringido",{status:401,headers:{"WWW-Authenticate":'Basic realm="Archivo Feinmann"',"cache-control":"no-store"}});
      if(request.method==="GET"){
        if(path==="/admin/status")return json(await status(db));
        if(path==="/admin/catalog"){
          const offset=Math.max(0,Number(u.searchParams.get("offset")||0)||0);
          const result=await db.prepare("SELECT url,title,author,original_date,evidence FROM entries ORDER BY original_date,url LIMIT 500 OFFSET ?").bind(Math.floor(offset)).all();
          return json({entries:result.results,next:result.results.length===500?Math.floor(offset)+500:null});
        }
        if(path==="/"||path==="/admin")return panel(db);
        return text("No encontrado",404);
      }
      if(request.method!=="POST")return text("Método no permitido",405);
      const origin=request.headers.get("Origin");if(origin&&origin!==u.origin)return text("Origen no permitido",403);
      if(request.headers.get("Sec-Fetch-Site")==="cross-site")return text("Origen no permitido",403);
      if(path==="/admin/body"){
        const input=await request.json(),url=canonical(input.url),body=typeof input.body==="string"?input.body.trim():"";
        if(!url||body.length<50||body.length>150000)return json({error:"URL o texto inválido"},400);
        const r=await db.prepare("UPDATE entries SET body=? WHERE url=?").bind(body,url).run();
        return json({updated:r.meta.changes});
      }
      if(path==="/admin/bodies"){
        const data=request.headers.get("Content-Type")?.includes("application/json")?await request.json():JSON.parse(String((await request.formData()).get("data")||"[]"));
        const items=Array.isArray(data)?data:data.entries;
        if(!Array.isArray(items)||items.length<1||items.length>50)return json({error:"Se requieren entre 1 y 50 registros con url y body."},400);
        const valid=[],invalid=[],seen=new Set();
        for(const [i,item] of items.entries()){
          const url=canonical(item?.url),body=typeof item?.body==="string"?item.body.trim():"";
          if(!url||body.length<50||body.length>150000||seen.has(url)){invalid.push(i+1);continue;}
          seen.add(url);valid.push({url,body});
        }
        if(invalid.length)return json({error:"Registros inválidos o duplicados",positions:invalid},400);
        const results=await db.batch(valid.map(x=>db.prepare("UPDATE entries SET body=? WHERE url=?").bind(x.body,x.url)));
        return json({updated:results.reduce((n,x)=>n+Number(x.meta.changes||0),0),notFound:valid.filter((_,i)=>!results[i].meta.changes).map(x=>x.url)});
      }
      const result=await exclusive(db,async()=>{
        switch(path){
          case "/admin/start": await set(db,"import",1);return scan(db);
          case "/admin/scan":return scan(db);
          case "/admin/pause":await set(db,"import",0);return {paused:true};
          case "/admin/retry":await db.prepare("UPDATE jobs SET status='pending',tries=0 WHERE status='error' AND kind='article'").run();return {ok:true};
          case "/admin/release-on":await set(db,"release",1);return release(db);
          case "/admin/release-off":await set(db,"release",0);return {paused:true};
          default:return null;
        }
      });
      if(!result)return text("No encontrado",404);
      if(request.headers.get("Accept")?.includes("text/html"))return Response.redirect(u.origin+"/admin",303);
      return json(result);
    }catch(e){console.error(String(e));return json({error:"Error del servicio; revisar registros del Worker"},500);}
  },
  async scheduled(_event,env,ctx){
    ctx.waitUntil(exclusive(env.DB,async()=>{const r=await release(env.DB);if(await get(env.DB,"import")==="1")return {release:r,scan:await scan(env.DB)};return r;}).then(x=>console.log(JSON.stringify(x))));
  }
};
