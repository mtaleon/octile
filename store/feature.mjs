import puppeteer from 'puppeteer';
import fs from 'fs';
const img='data:image/png;base64,'+fs.readFileSync('store/shots/01-village3.png').toString('base64');
const b=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const p=await b.newPage();
await p.setViewport({width:1024,height:500,deviceScaleFactor:1});
await p.setContent(`<body style="margin:0;background:linear-gradient(135deg,#16213e,#1a3a5c);font-family:Arial;color:#fff;display:flex;overflow:hidden">
<div style="padding:90px 0 0 70px;width:520px">
<div style="font-size:96px;font-weight:bold">Octile</div>
<div style="font-size:38px;color:#ffdc78;font-weight:bold;margin-top:14px">Fit every piece.</div>
<div style="font-size:26px;margin-top:12px;opacity:.85">11,378 puzzles. Four worlds.</div></div>
<div style="margin:64px 0 0 20px;width:400px;height:320px;overflow:hidden;border-radius:24px">
<img src="${img}" style="width:400px;margin-top:-78px"></div></body>`);
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'store/final/feature.png'});
await b.close(); console.log('feature done');
