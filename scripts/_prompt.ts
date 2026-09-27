import { createInterface } from 'node:readline/promises';
export async function prompt(label:string) { const rl=createInterface({input:process.stdin,output:process.stderr}); try{return (await rl.question(label)).trim();} finally{rl.close();} }
