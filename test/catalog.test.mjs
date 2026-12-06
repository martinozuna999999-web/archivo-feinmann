import test from "node:test";
import assert from "node:assert/strict";
import {plain,canonical,links,metadata,advance,argentinaDay,rssDocument} from "../src/catalog.mjs";
const url="https://www.pagina12.com.ar/diario/contratapa/13-12345-2015-09-06.html";
test("normaliza caracteres",()=>assert.equal(plain("Jos&eacute; Pablo Feinmann &#8220;A&#8221;"),"José Pablo Feinmann “A”"));
test("solo URLs de artículos del dominio",()=>{
 assert.equal(canonical(url+"?x=1#test"),url);
 assert.equal(canonical("https://example.com/12345-nota/"),"");
 assert.deepEqual(links('<a href="'+url+'">Nota</a><a href="/diario/contratapa/index-2015-09-06.html">Índice</a>',url,true),[url]);
});
test("archivo antiguo verifica firma, sección y fecha",()=>{
 const r=metadata("<h2>Título de prueba</h2><p>Por José Pablo Feinmann</p>",url);
 assert.equal(r.ok,true);assert.equal(r.original_date,"2015-09-06");
 assert.equal(metadata("<h2>Otro autor</h2><p>Por Juan Pérez</p>",url).ok,false);
});
test("archivo moderno exige sección y autor",()=>{
 const u="https://www.pagina12.com.ar/378307-nota/";
 const h='<meta property="article:section" content="Contratapa"><meta name="author" content="José Pablo Feinmann"><meta property="article:published_time" content="2021-10-31T03:00:00Z"><h1>Título de prueba</h1>';
 assert.equal(metadata(h,u).ok,true);
 assert.equal(metadata(h.replace("Contratapa","Economía"),u).ok,false);
 assert.equal(metadata(h.replace("José Pablo Feinmann","Juan Pérez"),u).ok,false);
});
test("fecha local y cambio de mes",()=>{
 assert.equal(advance("2016-02-28",1),"2016-02-29");
 assert.equal(argentinaDay(new Date("2026-12-06T01:00:00Z")),"2026-12-05");
});
test("RSS conserva firma, fecha original y párrafos",()=>{
 const r=rssDocument({url,title:"A & B",original_date:"2015-09-06",released_at:"2026-12-05T12:00:00Z",body:"Primer párrafo.\n\nSegundo párrafo."},"https://example.com");
 assert.match(r,/A &amp; B/);assert.match(r,/<category>Opinión<\/category>/);assert.match(r,/2015-09-06/);assert.match(r,/&lt;\/p&gt;&lt;p&gt;/);
 assert.doesNotMatch(rssDocument(null,"https://example.com"),/<item>/);
});
