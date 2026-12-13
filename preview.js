import http from 'node:http'
import worker from './dist/server/index.js'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
const db=new DatabaseSync(':memory:')
db.exec(fs.readFileSync('0000_tracker.sql','utf8'))
const env={DB:{prepare(sql){
 const query=db.prepare(sql)
 return {first:()=>query.get(),bind:(...args)=>({run:()=>({meta:query.run(...args)})})}
}}}
http.createServer(async(req,res)=>{
 const body=[]
 for await(const part of req)body.push(part)
 const origin=req.headers.origin||'http://'+req.headers.host
 const out=await worker.fetch(new Request(origin+req.url,{headers:req.headers,method:req.method,body:body.length?Buffer.concat(body):undefined}),env)
 res.writeHead(out.status,Object.fromEntries(out.headers))
 res.end(Buffer.from(await out.arrayBuffer()))
}).listen(Number(process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port')+1] : 3000),'127.0.0.1')
