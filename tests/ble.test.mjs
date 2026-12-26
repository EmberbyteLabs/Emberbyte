import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BluetoothFrames } from '../build/shared/ble.js'

test('GATT packet boundaries interoperate at both minimum and negotiated sizes including sequence wrap',()=>{
  for(const size of [20,23,64,180]){
    const output=[],packets=[]
    const rx=new BluetoothFrames(20,()=>assert.fail(),frame=>output.push(frame),()=>assert.fail())
    const tx=new BluetoothFrames(size,packet=>packets.push(packet),()=>assert.fail(),()=>assert.fail())
    const expected=['["hello","emberbyte-main-v1"]','风'.repeat(6000),'😀'.repeat(6100),'end']
    for(const text of expected)tx.send(text)
    assert.equal(packets.length,1)
    for(const packet of packets) {
      assert.ok(packet.length<=size)
      rx.receive(packet)
      tx.sent()
    }
    assert.deepEqual(output,expected)
    tx.close()
    rx.close()
  }
})

test('a disconnected, corrupt or oversized Bluetooth stream cannot deliver partial content',()=>{
  for(const packet of [[1,0,1,42],[0,0,0,0],[0,255,255,1],[0,0,1,255],[0,0,1,1,2],[0,0]]) {
    let failures=0
    const link=new BluetoothFrames(20,()=>assert.fail(),()=>assert.fail(),()=>failures++)
    link.receive(Uint8Array.from(packet))
    link.receive(Uint8Array.from([0,0,1,42]))
    assert.equal(failures,1)
  }
  let failures=0
  const link=new BluetoothFrames(20,()=>{},()=>assert.fail(),()=>failures++)
  link.send('x'.repeat(24577))
  assert.equal(failures,1)
  assert.throws(()=>new BluetoothFrames(500,()=>{},()=>{},()=>{}))
})
