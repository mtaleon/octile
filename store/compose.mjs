import puppeteer from 'puppeteer';
import fs from 'fs';
fs.mkdirSync('store/final',{recursive:true});
const shots=[
 ['01-village3.png','Fit every piece.','8 pieces. One 8x8 board.','#16213e'],
 ['home-en.png','A daily puzzle,','plus 11,378 more.','#143c28','transform:scale(1.55);transform-origin:50% 40%'],
 ['world-sky-open.png','Four worlds.','Grasslands to the Void.','#5a1e0a'],
 ['village-cyber.png','15 themes.','Make it yours.','#1e1e5a'],
];
const b=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const p=await b.newPage();
await p.setViewport({width:540,height:960,deviceScaleFactor:2});
for(let i=0;i<shots.length;i++){
 const[src,h1,h2,bg,extra]=shots[i];
 const img='data:image/png;base64,'+fs.readFileSync('store/shots/'+src).toString('base64');
 await p.setContent(`<body style="margin:0;background:${bg};font-family:Arial;color:#fff">
 <div style="padding:36px 30px 0;font-size:46px;font-weight:bold">${h1}</div>
 <div style="padding:6px 30px 18px;font-size:32px;font-weight:bold;color:#ffdc78">${h2}</div>
 <div style="margin:0 25px;height:772px;overflow:hidden;border-radius:20px"><img src="${img}" style="width:490px;${extra||''}"></div></body>`);
 await new Promise(r=>setTimeout(r,600));
 await p.screenshot({path:`store/final/phone-${i+1}.png`});
 console.log(i+1,src);
}
await b.close();
