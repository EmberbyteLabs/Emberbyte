import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cards,CardReader} from '../build/shared/card.js'
import {newIdentity,sign} from '../build/shared/events.js'
import {PUBLIC} from '../build/shared/forum.js'

test('offline cards are bounded, verified and reassemble out of order without accepting another post',async()=>{
  const key=await newIdentity()
  const draft={kind:'post',topic:'general',title:'Offline',body:'风'.repeat(6000)}
  const first=await sign(key,'A',draft,Date.now(),PUBLIC)
  const second=await sign(key,'B',{...draft,body:'中文 😀'},Date.now(),PUBLIC)
  const frames=cards(first)
  assert.ok(frames.length>20 && frames.length<41)
  const reader=new CardReader()
  await reader.add(frames[2])
  await reader.add(frames[2])
  assert.equal(reader.count,1)
  await assert.rejects(reader.add(cards(second)[0]))
  let value
  for(const raw of frames.reverse()) value=await reader.add(raw)
  assert.deepEqual(value,first)
  assert.deepEqual(await new CardReader().add('https://example.org/'+cards(second)[0]),second)
  await assert.rejects(new CardReader().add(cards({...second,body:'changed'})[0]))
  await assert.rejects(new CardReader().add(cards(second)[0].replace('1.1/','1.41/')))
  await assert.rejects(new CardReader().add('A'.repeat(50000)))
  const local=await sign(key,'A',draft)
  assert.throws(()=>cards(local))
  await assert.rejects(new CardReader().add(cards({...local,version:2,body:'x'})[0]))
})
