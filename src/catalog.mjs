export const AUTHOR = "José Pablo Feinmann";
export const BASE = "https://www.pagina12.com.ar";
export function plain(v="") {
  return String(v).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi," ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|nbsp|lt|gt|oacute|eacute|aacute|iacute|uacute|ntilde);/gi,(m,k)=>{
    const map={amp:"&",quot:'"',apos:"'",nbsp:" ",lt:"<",gt:">",oacute:"ó",eacute:"é",aacute:"á",iacute:"í",uacute:"ú",ntilde:"ñ"};
    k=k.toLowerCase();if(k[0]!=="#")return map[k]??m;
    const n=k[1]==="x"?parseInt(k.slice(2),16):Number(k.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):m;
  }).replace(/\s+/g," ").trim();
}
export const norm=v=>plain(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export const xml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
export function attr(tag,key){
  const m=tag.match(new RegExp("(?:^|\\s)"+key+"\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))","i"));
  return m?plain(m[1]??m[2]??m[3]):"";
}
export function canonical(href,base=BASE){
  try{const u=new URL(href,base);if(!["www.pagina12.com.ar","pagina12.com.ar"].includes(u.hostname)||u.protocol!=="https:")return "";
    u.hostname="www.pagina12.com.ar";u.hash="";u.search="";
    if(/^\/diario\/contratapa\/13-\d+-\d{4}-\d{2}-\d{2}\.html$/i.test(u.pathname))return u.href;
    if(/^\/\d{4,9}-[a-z0-9%-]+\/?$/i.test(u.pathname)||/^\/20\d\d\/\d\d\/\d\d\/[a-z0-9%-]+\/?$/i.test(u.pathname)){u.pathname=u.pathname.replace(/\/?$/,"/");return u.href;}
  }catch{}return "";
}
export function links(html,base,legacy){
  const out=new Set();
  for(const m of html.matchAll(/<a\b[^>]*>/gi)){
    const u=canonical(attr(m[0],"href"),base);if(u&&(!legacy||u.includes("/diario/contratapa/")))out.add(u);
  }return [...out];
}
export function metadata(html,url){
  const metas={};
  for(const m of html.matchAll(/<meta\b[^>]*>/gi)){
    const key=(attr(m[0],"property")||attr(m[0],"name")||attr(m[0],"itemprop")).toLowerCase();
    if(key)metas[key]=attr(m[0],"content");
  }
  const legacy=url.includes("/diario/contratapa/");
  const headings=[...html.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const heading=headings.find(m=>m[1]==="1"&&!/^(pagina.?12|contratapa)$/i.test(norm(m[2])))||headings.find(m=>! /^(pagina.?12|contratapa)$/i.test(norm(m[2])));
  const title=plain(metas["og:title"]||heading?.[2]||"").replace(/\s*(?:–|\||::)\s*Página\s*\|?\s*12\s*$/i,"").trim();
  const scripts=[...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const structured=[];
  function walk(x){if(!x||typeof x!=="object")return;if(Array.isArray(x))return x.forEach(walk);if(x["@type"]&&/article|posting/i.test(String(x["@type"])))structured.push(x);if(x["@graph"])walk(x["@graph"]);}
  for(const m of scripts)try{walk(JSON.parse(m[1]));}catch{}
  const doc=structured.find(x=>x.headline&&norm(x.headline)===norm(title))||structured[0]||{};
  const jsonAuthors=(Array.isArray(doc.author)?doc.author:[doc.author]).map(a=>typeof a==="string"?a:a?.name||"");
  const metadataAuthor=[metas.author,metas["article:author"],...jsonAuthors].some(a=>norm(a)==="jose pablo feinmann"||String(a||"").includes("/autores/jose-pablo-feinmann"));
  const idx=heading?.index??0;
  const after=norm(html.slice(idx,idx+10000)).slice(0,1200);
  const legacyAuthor=legacy&&/\bpor\s+jose pablo feinmann\b/.test(after);
  const byline=metadataAuthor||legacyAuthor||/\bpor\s+jose pablo feinmann\b/.test(after.slice(0,500));
  const before=norm(html.slice(Math.max(0,idx-18000),idx)).slice(-600);
  const section=legacy||[metas["article:section"],metas.section,doc.articleSection].some(s=>norm(s)==="contratapa")||/\bportada\s+contratapa\b/.test(before);
  const date=(legacy?url.match(/(\d{4}-\d{2}-\d{2})\.html$/)?.[1]:(doc.datePublished||metas["article:published_time"]||metas.date||metas.datepublished||url.match(/\/(20\d\d)\/(\d\d)\/(\d\d)\//)?.slice(1).join("-")||"")).slice(0,10);
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>="1997-01-01"&&date<="2021-12-31"&&Number.isFinite(Date.parse(date));
  if(!title||title.length<4||title.length>400||!byline||!section)return {ok:false,reason:[!title?"sin título":"",!byline?"autoría no confirmada":"",!section?"sección no confirmada":"",title.length>400?"título anómalo":""].filter(Boolean).join("; ")||"título anómalo"};
  return {ok:true,url,title,original_date:validDate?date:"",author:AUTHOR,evidence:legacy?"Archivo Contratapa + firma o metadato":"Sección Contratapa + firma o metadato"};
}
export function advance(date,days){const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function argentinaDay(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function rssDocument(entry,origin){
  const item=entry?"<item><title>"+xml(entry.title)+"</title><link>"+xml(entry.url)+"</link><guid isPermaLink=\"true\">"+xml(entry.url)+"</guid><category>Opinión</category><dc:creator>"+xml(AUTHOR)+"</dc:creator><pubDate>"+new Date(entry.released_at).toUTCString()+"</pubDate>"+(entry.original_date?"<dc:date>"+xml(entry.original_date)+"</dc:date>":"")+"<description>"+xml("Contratapa de José Pablo Feinmann."+(entry.original_date?" Publicación original: "+entry.original_date+".":"")+" Fuente: Página/12.")+"</description><content:encoded>"+xml(String(entry.body).split(/\r?\n\s*\r?\n/).map(p=>"<p>"+xml(p.trim()).replace(/\r?\n/g,"<br/>")+"</p>").join(""))+"</content:encoded></item>":"";
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Archivo Feinmann</title><link>'+xml(origin)+'</link><description>Contratapas de José Pablo Feinmann</description>'+item+'</channel></rss>';
}
