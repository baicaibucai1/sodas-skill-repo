import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import puppeteer from 'puppeteer-core';
import ffmpeg from '@ffmpeg-installer/ffmpeg';

const str={type:'string'}, flag={type:'boolean'};
const {values:o, positionals:args}=parseArgs({allowPositionals:true,
  options:{frame:str,duration:str,offset:str,fps:str,shot:str,audio:flag,help:flag}});
if(o.help || args.length!==2){
  console.log('node film.mjs input.mp4 output.mp4 [--shot code|left|macro|terminal|path.json] [--offset S] [--duration S] [--fps 30] [--audio]\nnode film.mjs input.mp4 preview.jpg --frame S [same shot and timing options]');
  process.exit(o.help?0:1);
}
const [src,dst]=args.map(a=>path.resolve(a));
const preview=o.frame!==undefined;
const fps=Number(o.fps??30), offset=Number(o.offset??0);
if(!fs.statSync(src).isFile() || fs.existsSync(dst)) throw Error('Expected a local input and a new output path');
if(!/\.mp4$/i.test(src)||!(preview?/\.jpe?g$/i:/\.mp4$/i).test(dst)) throw Error('Use MP4 input, MP4 output or JPEG preview');
if(!Number.isFinite(offset)||offset<0||!Number.isInteger(fps)||fps<1||fps>60)throw Error('Invalid offset or fps');
const presets={
 left:[[587,453,1660,341,.49,-.094,-.037,.006],[679,529,1485,731,.39,-.094,-.019,.006]],
 macro:[[683,512,685,554,.65,.06,-.049,.0065],[859,537,800,1037,.52,.06,-.028,.0065]],
 terminal:[[733,788,1240,908,-.44,-.12,.024,.0067],[670,876,1119,562,-.36,-.12,-.001,.0067]]
};
const key=o.shot??'code';
const shot=key==='code'?null:Object.hasOwn(presets,key)?presets[key]:JSON.parse(fs.readFileSync(key,'utf8').replace(/^\uFEFF/,''));
function valid(p){
  return Array.isArray(p)&&p.length===8&&p.every(Number.isFinite)&&p[2]>0&&Math.abs(p[4])>=.08&&Math.abs(p[4])<=.85&&Math.abs(p[5])<=.35&&p[7]>=0&&p[7]<=.02;
}
if(key!=='code'&&(!Array.isArray(shot)||shot.length!==2||!shot.every(valid)||shot[0][4]*shot[1][4]<=0))throw Error('Invalid camera path, check SKILL.md');
const executablePath=[process.env.CHROME_PATH,
 ...[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(d=>[path.join(d,'Google/Chrome/Application/chrome.exe'),path.join(d,'Microsoft/Edge/Application/msedge.exe')]),
 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium']
 .find(p=>p&&fs.existsSync(p));
if(!executablePath)throw Error('Set CHROME_PATH to a WebGL2 and H.264 capable browser');
const fragment=fs.readFileSync(new URL('lens.glsl',import.meta.url),'utf8');
const size=fs.statSync(src).size;
// Only the local render page and its MP4 are served. Support seeks without buffering the whole file.
const server=http.createServer((r,s)=>{
 if(r.url==='/'){s.writeHead(200,{'Content-Type':'text/html'});s.end('<video muted preload="auto"></video><canvas width="1920" height="1080"></canvas>');return}
 if(r.url!=='/source.mp4'){s.writeHead(404);s.end();return}
 const range=/^bytes=(\d+)-(\d*)$/.exec(r.headers.range||'');
 const start=Number(range?.[1]||0),end=Math.min(size-1,Number(range?.[2]||size-1));
 if(start>end){s.writeHead(416);s.end();return}
 s.writeHead(range?206:200,{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1,...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})});
 const stream=fs.createReadStream(src,{start,end});
 s.on('close',()=>stream.destroy());stream.on('error',()=>s.destroy());stream.pipe(s);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser,enc;
try{
 browser=await puppeteer.launch({executablePath,headless:true,args:['--enable-gpu']});
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 const length=await page.evaluate(async fragment=>{
  const v=document.querySelector('video'),c=document.querySelector('canvas');
  const gl=c.getContext('webgl2',{preserveDrawingBuffer:true,alpha:false,antialias:false});
  if(!gl)throw Error('WebGL2 unavailable');
  function waitFor(event){
    return new Promise((ok,fail)=>{
      const timer=setTimeout(()=>fail(Error('Timeout: '+event)),20000);
      v['on'+event]=()=>{clearTimeout(timer);ok()};
      v.onerror=()=>{clearTimeout(timer);fail(Error('Video decode failed. Use H.264 MP4.'))};
    });
  }
  const first=waitFor('loadeddata');v.src='/source.mp4';await first;
  if(Math.abs(v.videoWidth/v.videoHeight-16/9)>.01)throw Error('Prepare a 16:9 source before rendering');
  const pr=gl.createProgram();
  const vertex='#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*p-1.,0.,1.);}';
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const sh=gl.createShader(kind);gl.shaderSource(sh,source);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(pr,sh);
  }
  gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  const loc=k=>gl.getUniformLocation(pr,k);
  window.render=async({time,t,duration,shot})=>{
    const seek=waitFor('seeked');v.currentTime=time;await seek;
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,v);
    gl.uniform1f(loc('t'),t);gl.uniform1f(loc('shotTime'),17.5*t/duration);
    gl.uniform1i(loc('customShot'),shot?1:0);
    if(shot){
      const f=t/duration,u=f*f*(3-2*f),a=shot[0].map((x,i)=>x+(shot[1][i]-x)*u);
      gl.uniform4fv(loc('pose'),a.slice(0,4));gl.uniform4fv(loc('angles'),a.slice(4));
    }
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('WebGL render failed');
    return c.toDataURL('image/jpeg',.95).split(',')[1];
  };
  return v.duration;
 },fragment);
 const duration=Number(o.duration??(length-offset));
 if(!Number.isFinite(duration)||duration<=0||duration+offset>length+.0001)throw Error('Requested clip outside source duration '+length);
 const frame=async t=>{
   if(!(t>=0&&t<duration))throw Error('Frame time outside clip');
   const time=Math.min(length-.00001,offset+t+.24/fps);
   return Buffer.from(await page.evaluate(params=>window.render(params),{time,t,duration,shot}),'base64');
 };
 if(preview)fs.writeFileSync(dst,await frame(Number(o.frame)),{flag:'wx'});
 else{
   const total=Math.max(1,Math.round(duration*fps));
   const audio=o.audio?['-ss',String(offset),'-t',String(duration),'-i',src,'-map','0:v:0','-map','1:a:0?','-c:a','aac']:['-an'];
   enc=spawn(process.env.FFMPEG_PATH||ffmpeg.path,['-n','-loglevel','error','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0',...audio,'-c:v','libx264','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',dst],{stdio:['pipe','inherit','inherit']});
   const status=once(enc,'close');status.catch(()=>{});
   const written=finished(enc.stdin);written.catch(()=>{});
   for(let i=0;i<total;i++){
     const data=await frame(i/fps);
     if(enc.stdin.destroyed)throw Error('Encoder stopped');
     if(!enc.stdin.write(data))await once(enc.stdin,'drain');
     if(i%100===0)console.log(i+'/'+total);
   }
   enc.stdin.end();await written;
   const [exit]=await status;if(exit!==0)throw Error('FFmpeg failed: '+exit);
 }
 console.log(dst);
}finally{
 if(enc&&enc.exitCode===null)enc.kill();
 server.close();server.closeAllConnections();await browser?.close();
}
