import {mkdir,writeFile,readFile} from "node:fs/promises";
import {BASE,links,metadata,advance,norm} from "../src/catalog.mjs";
const dir="salida", start=process.env.START_YEAR||"1997", end=process.env.END_YEAR||"2021";
if(!/^\d{4}$/.test(start)||!/^\d{4}$/.test(end)||+start<1997||+end>2021||+start>+end)throw Error("Rango inválido");
const records=new Map(), candidates=new Set(), checked=new Set(), issues=[];
let requests=0, indices=0, blocked=false, complete=false, last=0;
const begin=Date.now(), deadline=begin+285*60000;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const csv=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
const sql=v=>"'"+String(v??"").replace(/'/g,"''")+"'";
async function save(){
 const entries=[...records.values()].sort((a,b)=>(a.original_date||"").localeCompare(b.original_date||"")||a.url.localeCompare(b.url));
 const summary={start,end,complete,blocked,requests,indices,candidates:candidates.size,checked:checked.size,verified:entries.length,pending:[...candidates].filter(u=>!checked.has(u)).length,errors:issues.length,generated_at:new Date().toISOString(),note:"Inventario de metadatos y enlaces. No incluye los textos íntegros del sitio."};
 await writeFile(dir+"/catalogo.json",JSON.stringify({summary,entries},null,2));
 await writeFile(dir+"/inventario.csv","\ufeff"+["titulo,autor,fecha,url,evidencia",...entries.map(e=>[e.title,e.author,e.original_date,e.url,e.evidence].map(csv).join(","))].join("\n"));
 await writeFile(dir+"/importar-d1.sql",entries.map(e=>"INSERT OR IGNORE INTO entries(url,title,original_date,author,evidence) VALUES("+[e.url,e.title,e.original_date,e.author,e.evidence].map(sql).join(",")+");").join("\n")+"\n");
 await writeFile(dir+"/informe.json",JSON.stringify({summary,issues,pending:[...candidates].filter(u=>!checked.has(u))},null,2));
 console.log(JSON.stringify(summary));
}
async function page(url){
 if(blocked||Date.now()>deadline)throw Error("STOP");
 await pause(Math.max(0,900-(Date.now()-last)));last=Date.now();requests++;
 let r;
 try{r=await fetch(url,{headers:{"User-Agent":"ArchivoFeinmannCatalogo/1.0","Accept":"text/html"},redirect:"follow",signal:AbortSignal.timeout(15000)});}
 catch(e){issues.push({url,reason:String(e)});return null;}
 if([401,403,429].includes(r.status)){blocked=true;issues.push({url,reason:"Acceso restringido HTTP "+r.status});throw Error("STOP");}
 if([404,410].includes(r.status))return "";
 if(!r.ok){issues.push({url,reason:"HTTP "+r.status});return null;}
 if(!["pagina12.com.ar","www.pagina12.com.ar"].includes(new URL(r.url).hostname)){issues.push({url,reason:"Redirección fuera del dominio"});return null;}
 const h=await r.text();
 if(/<title[^>]*>[^<]*(just a moment|access denied|captcha)/i.test(h)){blocked=true;issues.push({url,reason:"Desafío de acceso"});throw Error("STOP");}
 return h;
}
async function verify(url){
 if(checked.has(url))return;
 const html=await page(url);if(html===null)return;
 checked.add(url);
 if(!html)return;
 const m=metadata(html,url);
 if(m.ok)records.set(m.url,m);
 else if(!m.reason.includes("autoría no confirmada"))issues.push({url,reason:m.reason});
}
async function index(url,legacy){
 const html=await page(url);indices++;
 if(!html)return 0;
 if(legacy&&!norm(html).includes("jose pablo feinmann"))return 0;
 let n=0;
 for(const u of links(html,url,legacy)){if(!candidates.has(u)){candidates.add(u);n++;}}
 return n;
}
await mkdir(dir,{recursive:true});
try{
 // The modern author archive uses both query and path pagination.
 if(+end>=2016){
  let misses=0;
  for(let n=1;n<=500&&misses<5;n++){
   const path=BASE+"/autores/jose-pablo-feinmann/"+n+"/";
   const before=candidates.size;
   await index(path,false);
   if(candidates.size===before)await index(BASE+"/autores/jose-pablo-feinmann/?page="+n,false);
   misses=candidates.size===before?misses+1:0;
   if(n%5===0)await save();
  }
  for(const u of candidates)await verify(u);
  await save();
 }
 const cutoff=end+"-12-31"<"2016-11-15"?end+"-12-31":"2016-11-15";
 // Prioritize the days the column most frequently appeared, then cover all other days.
 for(const weekend of [true,false]){
  for(let d=start+"-01-01";d<=cutoff;d=advance(d,1)){
   const day=new Date(d+"T00:00:00Z").getUTCDay();
   if(([0,6].includes(day))!==weekend)continue;
   await index(BASE+"/diario/contratapa/index-"+d+".html",true);
   for(const u of candidates)if(!checked.has(u)&&!issues.some(e=>e.url===u&&/HTTP|fetch|timeout/i.test(e.reason)))await verify(u);
   if(indices%50===0)await save();
  }
 }
 complete=!blocked&&issues.length===0&&[...candidates].every(u=>checked.has(u));
}catch(e){if(e.message!=="STOP")issues.push({reason:String(e)});else if(!blocked)issues.push({reason:"Límite de tiempo; resultado parcial"});}
finally{await save();}
