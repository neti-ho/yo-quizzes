/* Additional cross-engine and accessibility stress tests. Synthetic answers only. */
const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs");
const {chromium,firefox,webkit}=require("playwright");
const axe=require("axe-core");
const engine=process.env.QUIZ_ENGINE||"chromium";
const files=["index.html","openness-quiz.html","minuchin-quiz.html"];
const host="https://neti-ho.github.io/yo-quizzes/";
const server=http.createServer((req,res)=>{
 const file=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
 if(!files.includes(file)&&!/^assets\/[a-z0-9_.-]+$/i.test(file)){res.writeHead(404);res.end();return}
 if(!fs.existsSync(file)){res.writeHead(404);res.end();return}
 res.setHeader("Content-Type",file.endsWith(".html")?"text/html; charset=utf-8":file.endsWith(".png")?"image/png":"image/webp");
 res.end(fs.readFileSync(file));
});
async function reflow(page,label){
 const m=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
 assert(m.scroll<=m.width+1,label+" horizontal overflow "+JSON.stringify(m));
}
async function check(page,file,base,config){
 const label=engine+" "+config.name+" "+file;
 const unexpected=[],errors=[];
 page.on("pageerror",e=>errors.push(String(e)));
 await page.route("**/*",route=>{
  const u=new URL(route.request().url());
  if(u.origin===base||u.protocol==="data:")return route.continue();
  if(["use.typekit.net","p.typekit.net"].includes(u.hostname))return route.abort();
  unexpected.push(u.hostname);return route.abort();
 });
 await page.goto(base+"/"+file+"?synthetic=1");
 if(config.text)await page.evaluate(()=>{
  const root=document.documentElement;
  root.style.fontSize=(parseFloat(getComputedStyle(root).fontSize)*2)+"px";
 });
 await reflow(page,label+" intro");
 await page.locator("#accessibility-notice summary").click();
 await page.waitForFunction(()=>document.activeElement===document.querySelector("#accessibility-notice h2"));
 await reflow(page,label+" accessibility");
 await page.locator("#accessibility-notice .panel-close").click();
 await page.waitForFunction(()=>document.activeElement===document.querySelector("#accessibility-notice summary"));
 await page.locator("#privacy-notice summary").click();
 await page.waitForFunction(()=>document.querySelector("#privacy-notice").open);
 await reflow(page,label+" privacy");
 await page.locator("#privacy-notice .panel-close").click();
 await page.waitForFunction(()=>!document.querySelector("#privacy-notice").open);
 if(file!=="index.html"){
  assert(await page.locator("#start").isEnabled());
  await page.locator("#start").click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),"q");
  for(let i=0;i<10;i++){
   await page.locator("#opts input").first().focus();
   await page.keyboard.press("Space");
   assert(await page.locator("#opts input").first().isChecked());
   await reflow(page,label+" manual question "+(i+1));
   await page.waitForFunction(()=>Date.now()>=window.advanceLock);
   await page.locator("#next").click();
  }
  assert(await page.locator("#result").isVisible());
  await reflow(page,label+" result");
  await page.locator("#shareBox summary").click();
  await page.waitForFunction(()=>document.activeElement===document.querySelector(".share-panel-title"));
  assert.equal(await page.locator("#url").inputValue(),host+file);
  assert(await page.locator("#qr img").evaluate(el=>el.complete&&el.naturalWidth>0));
  await reflow(page,label+" share");
  await page.locator("#share-close").focus();
  await page.keyboard.press("Escape");
  await page.waitForFunction(()=>!document.querySelector("#shareBox").open);
  await page.locator("#again").click();
  await page.locator("#auto-advance").check();
  await page.locator("#start").click();
  for(let i=0;i<10;i++){
   await page.waitForFunction(()=>Date.now()>=window.advanceLock);
   await reflow(page,label+" automatic question "+(i+1));
   await page.locator("#opts button").first().focus();
   await page.keyboard.press("Enter");
  }
  assert(await page.locator("#result").isVisible());
  await reflow(page,label+" automatic result");
 }
 assert.deepEqual(errors,[],label+" script errors");
 assert.deepEqual(unexpected,[],label+" unexpected network requests");
 console.log("PASS "+label);
}
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base="http://127.0.0.1:"+server.address().port;
 const browser=await {chromium,firefox,webkit}[engine].launch({headless:true});
 try{
  const scenarios=[
   {name:"narrow reflow (320 CSS px)",viewport:{width:320,height:720}},
   {name:"200% root font simulation",viewport:{width:640,height:800},text:true},
   {name:"landscape",viewport:{width:780,height:360}}
  ];
  if(engine==="chromium")scenarios.push({name:"forced colors",viewport:{width:412,height:780},forcedColors:"active"});
  for(const config of scenarios){
   const context=await browser.newContext({viewport:config.viewport,reducedMotion:"reduce",forcedColors:config.forcedColors||"none"});
   try{for(const file of files){const page=await context.newPage();try{await check(page,file,base,config)}finally{await page.close()}}}
   finally{await context.close()}
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
