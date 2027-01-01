import puppeteer from 'puppeteer';
const [url,out,scroll,clicks]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const p=await b.newPage();
await p.setViewport({width:540,height:900,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.evaluateOnNewDocument(()=>{localStorage.setItem('octile_lang','en');localStorage.setItem('octile_onboarded','1'); if(location.search.includes('unlock'))localStorage.setItem('octile_unlock_all','1'); const th=new URLSearchParams(location.search).get('theme'); if(th)localStorage.setItem('octile-theme',th);});
await p.goto(url,{waitUntil:'networkidle2',timeout:30000});
await new Promise(r=>setTimeout(r,url.includes('v=')?9000:3500));
if(scroll) await p.evaluate(s=>{const e=document.querySelector(s); if(e)e.scrollIntoView({block:'start'});},scroll);
await new Promise(r=>setTimeout(r,800));
if(clicks&&clicks.startsWith('tap:')){const[x,y]=clicks.slice(4).split(',').map(Number); await p.touchscreen.tap(x,y); await new Promise(r=>setTimeout(r,1500));}
for(let i=0;i<+(clicks||0);i++){await p.evaluate(()=>{const b=[...document.querySelectorAll('#wp-world-map button')].pop(); if(b)b.click();}); await new Promise(r=>setTimeout(r,700));}
await p.screenshot({path:out});
await b.close(); console.log(out);
