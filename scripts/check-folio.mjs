import fs from "node:fs";
import assert from "node:assert/strict";
import {parseHTML} from "linkedom";
import {register} from "node:module";
register("./loader.mjs",import.meta.url);
globalThis.__TL_PRERENDER__=true;
const {applyAll}=await import("/app.js");
const {seedDoc}=await import("/content-store.js");
const doc=seedDoc();
const read=file=>fs.readFileSync(file,"utf8").replaceAll("\r\n","\n");
for(const file of ["index.html","about/index.html","writing/index.html","books/index.html","ideas/index.html","projects/index.html","course/index.html","ola/index.html"]){
  const {document}=parseHTML(read(file));
  globalThis.document=document;
  globalThis.window={location:new URL(file,"https://tobilawson.com/"),addEventListener(){}};
  for(let i=0;i<2;i++)applyAll(doc,{prerender:true});
  assert.equal(document.querySelectorAll(".folio-top nav a").length,3,file);
  assert.equal(document.querySelectorAll(".folio-end details").length,1,file);
  assert.equal(document.querySelectorAll('script[src^="/reader.js"]').length,file==="ola/index.html"?0:1,file);
  if(file==="index.html"){
    const cover=document.querySelector(".home-cover");
    const portrait=doc.settings.homeHeroImage;
    for(const [src,description] of [["",""],["data:image/png;base64,AAAA","First"],["data:image/webp;base64,BBBB",""],["",""],["javascript:void(0)",""]]){
      doc.settings.homeCover=src;
      doc.settings.homeCoverAlt=description;
      applyAll(doc,{prerender:true});
      const visible=src.startsWith("data:");
      assert.equal(cover.hidden,!visible);
      assert.equal(cover.getAttribute("src"),visible?src:null);
      assert.equal(cover.getAttribute("alt"),description);
      assert.equal(doc.settings.homeHeroImage,portrait);
    }
    doc.settings.homeCover="";
  }
  if(file==="index.html"||file==="writing/index.html"){
    assert.equal(document.querySelectorAll("#letters article").length,file==="index.html"?Math.min(3,doc.collections.posts.length):doc.collections.posts.length);
    assert.equal(document.querySelectorAll("#letters img").length,0);
  }
}
assert.equal(read("admin.html"),read("admin/index.html"));
const config=read("deploy/studio-host.conf");
for(const file of ["admin","studio","studio-data","prose-editor","content-schema","content-store","supabase"]){
  assert.ok(config.includes(file),file);
}
assert.ok(config.includes("location = /debt/live/monitor.json"));
assert.ok(config.includes("location / { return 404; }"));
console.log("PASS: repeated public rendering, navigation, article index, tracking and Studio files");
