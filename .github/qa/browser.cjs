/* Browser regression tests; no real quiz answers or user data are used. */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const {chromium} = require("playwright");
const axe = require("axe-core");
const root = process.cwd();
const pages = ["index.html","openness-quiz.html","minuchin-quiz.html"];
const server = http.createServer((req,res)=>{
  const pathname = new URL(req.url,"http://localhost").pathname;
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!pages.includes(rel) && !/^assets\/[a-z0-9_.-]+$/i.test(rel)) {res.writeHead(404);res.end();return;}
  const file = path.join(root,rel);
  if (!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader("Content-Type",rel.endsWith(".html")?"text/html; charset=utf-8":rel.endsWith(".webp")?"image/webp":rel.endsWith(".png")?"image/png":"application/octet-stream");
  res.end(fs.readFileSync(file));
});
async function scan(page,label) {
  await page.evaluate(axe.source);
  const result = await page.evaluate(async()=>await axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}}));
  if(result.violations.length) throw Error(label+": "+JSON.stringify(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))));
  console.log(label+": axe checks passed");
}
async function width(page,label) {
  assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),label+": horizontal overflow");
}
async function openPage(context,base,file) {
  const page=await context.newPage();
  const problems=[], unexpected=[];
  page.on("pageerror",e=>problems.push(String(e)));
  page.on("console",m=>{const message=m.text();if(m.type()!=="error" || !/content security policy|refused to execute/i.test(message))return;
    // axe inspects external stylesheets with fetch; the production CSP correctly blocks this.
    if(message.includes("https://use.typekit.net/ebb4fin.css") && message.includes("connect-src 'none'"))return;
    problems.push(message);
  });
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.origin===base || u.protocol==="data:") return route.continue();
    if(["use.typekit.net","p.typekit.net"].includes(u.hostname)) return route.abort(); // deliberate font failure
    unexpected.push(u.hostname);return route.abort();
  });
  await page.goto(base+"/"+file+"?test_parameter=not_for_sharing#test");
  return {page,problems,unexpected};
}
(async()=>{
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true});
  try{
    for(const scheme of ["light","dark"]){
      const context=await browser.newContext({viewport:{width:320,height:720},colorScheme:scheme,reducedMotion:"reduce"});
      for(const file of pages){
        const {page,problems,unexpected}=await openPage(context,base,file);
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(()=>document.activeElement.className),"skip-link");
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(()=>document.activeElement.id),"main-content");
        await width(page,file+" "+scheme);
        await scan(page,file+" "+scheme+" intro");
        const ambience=page.locator("#ambience-toggle");
        assert.equal(await ambience.getAttribute("aria-pressed"),"false");
        assert(await page.locator("#ambience-volume").isHidden());
        assert.equal(await page.locator("footer .footer-info>summary").first().evaluate(el=>getComputedStyle(el).textDecorationLine),"none");
        if(await ambience.isVisible()){
          await ambience.click();
          await page.waitForFunction(()=>document.getElementById("ambience-toggle").getAttribute("aria-pressed")==="true");
          assert(await page.locator("#ambience-volume").isVisible());
          await width(page,file+" sound controls");
          await page.locator(".sound-settings summary").click();
          assert.equal(await page.locator("#ambience-style option").count(),4);
          assert.equal(await page.locator("#ambience-effects").isChecked(),false);
          await page.locator("#ambience-style").selectOption("piano");
          assert.equal(await ambience.getAttribute("aria-pressed"),"true");
          await page.locator("#ambience-style").selectOption("light");
          await page.locator("#ambience-style").selectOption("happy");
          assert.equal(await ambience.getAttribute("aria-pressed"),"true");
          await page.waitForTimeout(2100);
          await page.locator("#ambience-effects").check();
          await width(page,file+" expanded sound settings");
          await scan(page,file+" "+scheme+" sound settings");
          await page.locator("#ambience-effects").uncheck();
          await page.locator("#ambience-style").focus();
          await page.keyboard.press("Escape");
          assert.equal(await page.locator(".sound-settings").evaluate(el=>el.open),false);
          await ambience.click();
          assert.equal(await ambience.getAttribute("aria-pressed"),"false");
          assert(await page.locator("#ambience-volume").isHidden());
        }
        if(file==="index.html"){
          await page.locator("#reflection-notice summary").click();
          const prompt=page.locator("#reflection-notice .reflection-prompt");
          const original=await prompt.textContent();
          await page.locator("#reflection-notice .reflection-next").click();
          assert.notEqual(await prompt.textContent(),original);
          await scan(page,file+" "+scheme+" reflection");
          await page.locator("#reflection-notice .panel-close").click();
          await page.waitForFunction(()=>!document.querySelector("#reflection-notice").open);
        }
        await page.locator("#accessibility-notice summary").click();
        assert(await page.locator("#accessibility-notice .info-panel").isVisible());
        const disclosureLayout=await page.locator("#accessibility-notice").evaluate(box=>{
          const summary=box.querySelector("summary"),panel=box.querySelector(".info-panel"),heading=panel.querySelector("h2"),close=panel.querySelector(".panel-close");
          const b=box.getBoundingClientRect(),s=summary.getBoundingClientRect(),p=panel.getBoundingClientRect();
          return {rtl:getComputedStyle(box).direction==="rtl",summaryAtRight:Math.abs(b.right-s.right)<=2,panelBelow:p.top>=s.bottom-2,headingAtRight:heading.getBoundingClientRect().right>=close.getBoundingClientRect().right};
        });
        assert.deepEqual(disclosureLayout,{rtl:true,summaryAtRight:true,panelBelow:true,headingAtRight:true},file+" disclosure must open from the RTL start edge");
        await width(page,file+" disclosure");
        await scan(page,file+" "+scheme+" disclosure");
        const contact=page.locator("#accessibility-notice a");
        assert.equal(await contact.getAttribute("target"),"_blank");
        assert.equal(await contact.getAttribute("rel"),"noopener noreferrer");
        assert.equal(await contact.getAttribute("referrerpolicy"),"no-referrer");
        assert.equal(await contact.evaluate(el=>getComputedStyle(el).fontWeight),"400");
        assert.equal(await contact.getAttribute("href"),"https://linktr.ee/yosefelishevits");
        await page.locator("#accessibility-notice summary").click();
        if(file!=="index.html"){
          assert(await page.locator("#start").isEnabled());
          assert(await page.locator("#advance-help").isVisible());
          assert.equal(await page.locator("#advance-help").textContent(),"לאחר בחירת תשובה, לחצו על \"לשאלה הבאה\".");
          await page.locator("#auto-advance").check();
          assert(await page.locator("#advance-help").isVisible());
          assert.equal(await page.locator("#advance-help").textContent(),"בחירת תשובה תעביר אתכם לשאלה הבאה. בסיום יוצגו התוצאות באופן אוטומטי.");
          await page.locator("#auto-advance").uncheck();
          assert(await page.locator("#advance-help").isVisible());
          assert.equal(await page.locator("#advance-help").textContent(),"לאחר בחירת תשובה, לחצו על \"לשאלה הבאה\".");
          await page.locator("#start").click();
          assert.equal(await page.evaluate(()=>document.activeElement.id),"q");
          assert(await page.locator("#next").isDisabled());
          await page.locator("#opts input").first().focus();
          await page.keyboard.press("Space");
          assert(await page.locator("#opts input").first().isChecked());
          assert.equal(await page.locator("#progress .brand-step").count(),10);
          assert(await page.locator("#progress .brand-step").first().evaluate(el=>getComputedStyle(el).backgroundImage.includes("brand-rings.webp")));
          await scan(page,file+" "+scheme+" question");
          // Open the external contact destination in a stubbed new tab; no request reaches Linktree.
          const destination="https://linktr.ee/yosefelishevits";
          await context.route(destination,route=>route.fulfill({contentType:"text/html",body:"<html><body>Contact test stub</body></html>"}));
          await page.locator("#accessibility-notice summary").click();
          const popupPromise=page.waitForEvent("popup");
          await page.locator("#accessibility-notice a").click();
          const popup=await popupPromise;
          await popup.waitForLoadState("domcontentloaded");
          assert.equal(popup.url(),destination);
          assert(await popup.evaluate(()=>window.opener===null));
          await popup.close();
          await context.unroute(destination);
          assert(await page.locator("#quiz").isVisible());
          assert(await page.locator("#opts input").first().isChecked());
          await page.locator("#accessibility-notice .panel-close").click();
          await page.waitForFunction(()=>!document.querySelector("#accessibility-notice").open);
          await page.locator("#next").click();
          await page.locator("#back").click();
          assert(await page.locator("#opts input").first().isChecked());
          for(let i=0;i<10;i++){
            await page.locator("#opts input").first().check();
            await width(page,file+" question "+(i+1));
            await page.waitForFunction(()=>Date.now()>=window.advanceLock);
            await page.locator("#next").click();
          }
          assert(await page.locator("#result").isVisible());
          assert.equal(await page.evaluate(()=>document.activeElement.id),"rt");
          await width(page,file+" result");
          assert(await page.locator("#result .completion-mark").isVisible());
          const prompt=page.locator("#result .reflection-prompt");
          const original=await prompt.textContent();
          await page.locator("#result .reflection-next").click();
          assert.notEqual(await prompt.textContent(),original);
          assert(await page.locator(".result-other").isVisible());
          await scan(page,file+" "+scheme+" result");
          await page.locator("#shareBox summary").click();
          assert.equal(await page.locator("#url").inputValue(),"https://neti-ho.github.io/yo-quizzes/"+file);
          assert(await page.locator("#qr img").evaluate(el=>el.complete&&el.naturalWidth>0));
          await scan(page,file+" "+scheme+" share");
          await page.locator("#share-close").focus();
          await page.keyboard.press("Escape");
          assert.equal(await page.locator("#shareBox").evaluate(el=>el.open),false);
          await page.locator("#again").click();
          await page.locator("#auto-advance").check();
          await page.locator("#start").click();
          for(let i=0;i<10;i++){assert(await page.locator("#next").isHidden());await page.waitForFunction(()=>Date.now()>=window.advanceLock);await page.locator("#opts button").first().click();}
          assert(await page.locator("#result").isVisible());
          await page.locator(".result-home").click();
          await page.waitForURL(base+"/index.html");
        }
        assert.deepEqual(problems,[],file+" JS/CSP errors");
        assert.deepEqual(unexpected,[],file+" unexpected external request");
        await page.close();
      }
      await context.close();
    }
    // A representative large Android phone viewport, with the external fonts deliberately blocked.
    const mobile=await browser.newContext({viewport:{width:412,height:780},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    for(const file of pages){
      const {page,problems,unexpected}=await openPage(mobile,base,file);
      await width(page,file+" mobile intro");
      assert(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+2),file+" mobile intro should fit");
      await page.locator("#accessibility-notice summary").click();
      await page.waitForFunction(()=>document.activeElement===document.querySelector("#accessibility-notice h2"));
      assert(await page.locator("#accessibility-notice .info-panel").evaluate(el=>el.getBoundingClientRect().top<innerHeight&&el.getBoundingClientRect().bottom>0));
      await page.locator("#accessibility-notice .panel-close").click();
      await page.waitForFunction(()=>!document.querySelector("#accessibility-notice").open&&document.activeElement===document.querySelector("#accessibility-notice summary"));
      await page.waitForFunction(()=>Math.abs(document.querySelector("footer").getBoundingClientRect().bottom-innerHeight)<=3);
      await page.locator("#privacy-notice summary").click();
      await page.waitForFunction(()=>document.activeElement===document.querySelector("#privacy-notice h2"));
      await page.locator("#privacy-notice h2").click();
      await page.waitForFunction(()=>!document.querySelector("#privacy-notice").open);
      if(file!=="index.html"){
        await page.locator("#shareBox summary").click();
        await page.waitForFunction(()=>document.activeElement===document.querySelector(".share-panel-title"));
        await page.locator("#share-close").click();
        await page.waitForFunction(()=>!document.querySelector("#shareBox").open);
        await page.locator("#start").click();
        await width(page,file+" mobile question");
        assert(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+2),file+" mobile first question should fit");
      }
      assert.deepEqual(problems,[],file+" mobile JS/CSP errors");
      assert.deepEqual(unexpected,[],file+" mobile unexpected external request");
      await page.close();
    }
    await mobile.close();
    // Desktop and landscape reflow, including keyboard focus in forced-colors mode.
    for(const viewport of [{width:1280,height:800},{width:780,height:412}]){
      const view=await browser.newContext({viewport,colorScheme:"light",forcedColors:"active",reducedMotion:"reduce"});
      for(const file of pages){
        const {page,problems,unexpected}=await openPage(view,base,file);
        await width(page,file+" "+viewport.width+" forced colors");
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(()=>document.activeElement.className),"skip-link");
        await page.locator("#accessibility-notice summary").click();
        await width(page,file+" disclosure "+viewport.width);
        await page.locator("#accessibility-notice .panel-close").click();
        await page.waitForFunction(()=>!document.querySelector("#accessibility-notice").open);
        if(file!=="index.html"){
          await page.locator("#start").click();
          await page.locator("#opts input").first().check();
          await width(page,file+" question "+viewport.width);
          assert(await page.locator("#next").isEnabled());
        }
        assert.deepEqual(problems,[],file+" layout JS/CSP errors");
        assert.deepEqual(unexpected,[],file+" layout unexpected external request");
        await page.close();
      }
      await view.close();
    }
    // Verify the selected-answer ripple, keyboard focus, and automatic advance.
    for(const reducedMotion of ["no-preference","reduce"]){
      const view=await browser.newContext({viewport:{width:412,height:780},reducedMotion,colorScheme:"light"});
      for(const file of pages.slice(1)){
        const {page,problems,unexpected}=await openPage(view,base,file);
        await page.locator("#start").click();
        assert.equal(await page.locator("#q").evaluate(el=>getComputedStyle(el).outlineStyle),"none");
        await page.locator("#opts input").first().check();
        const selected=page.locator("#opts .sel").first();
        assert.equal(await selected.evaluate(el=>getComputedStyle(el,"::after").animationName),reducedMotion==="reduce"?"none":"answer-rings");
        assert.equal(await page.locator("#quiz").evaluate(el=>getComputedStyle(el,"::after").content),"none");
        page.once("dialog",d=>d.accept());
        await page.locator("#back").click();
        await page.locator("#intro").waitFor({state:"visible"});
        await page.locator("#auto-advance").check();
        await page.locator("#start").click();
        await page.locator("#opts button").first().click();
        if(reducedMotion==="no-preference"){
          assert.equal(await page.locator("#opts .brand-ripple").count(),1);
          assert.equal(await page.locator("#opts .brand-ripple").evaluate(el=>getComputedStyle(el,"::after").animationName),"answer-rings");
        }
        await page.waitForFunction(()=>document.querySelector("#progress").getAttribute("aria-valuenow")==="1");
        assert.equal(await page.locator("#q").evaluate(el=>getComputedStyle(el).outlineStyle),"none");
        assert.deepEqual(problems,[],file+" ripple JS/CSP errors");
        assert.deepEqual(unexpected,[],file+" ripple unexpected requests");
        await page.close();
      }
      await view.close();
    }
    // Verify motion is present in both directions and respects the OS preference.
    for(const reducedMotion of ["no-preference","reduce"]){
      const motion=await browser.newContext({viewport:{width:412,height:780},reducedMotion});
      for(const file of pages.slice(1)){
        const {page,problems,unexpected}=await openPage(motion,base,file);
        await page.locator("#start").click();
        await page.locator("#opts input").first().check();
        await page.locator("#next").click();
        await page.waitForFunction(()=>document.querySelector("#progress").getAttribute("aria-valuenow")==="1");
        const forward=await page.locator("#opts").evaluate(el=>getComputedStyle(el).animationName);
        assert.equal(forward,reducedMotion==="reduce"?"none":"brand-question-in");
        await page.locator("#back").click();
        await page.waitForFunction(()=>document.querySelector("#progress").getAttribute("aria-valuenow")==="0");
        const backward=await page.locator("#opts").evaluate(el=>getComputedStyle(el).animationName);
        assert.equal(backward,reducedMotion==="reduce"?"none":"brand-question-back");
        assert(await page.locator("#opts input").first().isChecked());
        assert.deepEqual(problems,[],file+" motion JS/CSP errors");
        assert.deepEqual(unexpected,[],file+" motion unexpected requests");
        await page.close();
      }
      await motion.close();
    }
    const fallback=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:720}});
    for(const file of pages.slice(1)){
      const page=await fallback.newPage();
      await page.goto(base+"/"+file);
      assert(await page.locator("#quiz-unavailable").isVisible());
      assert(await page.locator("#start").isDisabled());
      await page.close();
    }
    await fallback.close();
    console.log("Browser regression checks passed.");
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
