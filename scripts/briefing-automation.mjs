import { once } from 'node:events';
import { readFile } from 'node:fs/promises';

process.stdin.resume();
if (process.stdin.isTTY) process.stdin.setRawMode(true);
console.log('Ready for JSON on stdin (input is hidden).');
let input='';
try {
  while (!input.includes('\n') && !input.includes('\r')) {
    const [bytes]=await once(process.stdin,'data');
    input+=bytes;
    if (input.includes('\u0003') || input.length>10_000) throw new Error('input_invalid');
  }
} finally {
  if(process.stdin.isTTY)process.stdin.setRawMode(false);
  process.stdin.pause();
}
const {url,token,method='GET',day,csvPath,contract=false,omitKey=false}=JSON.parse(input.trim());input='';
if(url!=='https://woong-personal-hub.woong22222.chatgpt.site'||!['GET','PUT'].includes(method)||typeof token!=='string'||!token)throw new Error('unexpected_destination_or_method');
const target=new URL('/api/news/briefing/automation',url);
if(day) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new Error('bad_day');
  target.searchParams.set('day',day);
}
if(contract)target.searchParams.set('format','contract');
const headers={'OAI-Sites-Authorization':`Bearer ${token}`,...(!omitKey?{'X-Woong-Briefing-Key':token}:{})};
const body=method==='PUT'?await readFile(csvPath):undefined;
if (body) {
  if(body.length>128*1024)throw new Error('file_too_large');
  headers['Content-Type']='text/csv; charset=utf-8';
}
const response=await fetch(target,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(20000)});
const data=await response.json().catch(()=>({error:'unexpected_response'}));
console.log(JSON.stringify({httpStatus:response.status,...data}));
