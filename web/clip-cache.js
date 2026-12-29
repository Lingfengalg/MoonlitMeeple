// SPDX-License-Identifier: GPL-3.0-or-later
// Session-local decoded PCM, separate from the browser's private HTTP cache.
// The budget is a ceiling, never a reservation. Avoid retaining source bytes.
export function automaticBudget(memory,small=false){
  if(memory>0&&memory<=2)return 16;
  if(memory>0&&memory<=4)return 32;
  return small?32:64;
}
const MiB=1024*1024;
export class ClipCache{
  constructor(mib){
    this.items=new Map();this.pending=new Map();this.used=0;this.resize(mib);
  }
  resize(mib){
    if(![0,16,32,64,128,256].includes(mib))throw RangeError('Invalid clip budget');
    this.limit=mib*MiB;
    while(this.used>this.limit)this.evict();
  }
  evict(){
    const key=this.items.keys().next().value;
    this.used-=this.items.get(key).bytes;
    this.items.delete(key);
  }
  clear(){
    this.items.clear();this.pending.clear();this.used=0;
  }
  get(key,decode){
    const hit=this.items.get(key);
    if(hit){
      this.items.delete(key);
      this.items.set(key,hit);
      return Promise.resolve(hit.clip);
    }
    if(this.pending.has(key))return this.pending.get(key);
    // Replacing the pack invalidates even an in-flight decode with the same key.
    const task=Promise.resolve().then(decode).then(clip=>{
      const bytes=clip.length*clip.numberOfChannels*4;
      if(this.pending.get(key)===task&&Number.isSafeInteger(bytes)&&bytes>0&&bytes<=this.limit){
        while(this.used+bytes>this.limit)this.evict();
        this.items.set(key,{clip,bytes});this.used+=bytes;
      }
      return clip;
    }).finally(()=>{if(this.pending.get(key)===task)this.pending.delete(key);});
    this.pending.set(key,task);return task;
  }
}
