import { rolldown } from 'rolldown'

// The runtime ZIP contains these modules and can start without installing dependencies.
// Do not load optional native helpers from the host machine.
for (const path of ['shared/envelope', 'node/socket', 'node/unpack', 'scripts/runtime']) {
  const input = await rolldown({
    input: path + (path.startsWith('scripts/') ? '.mjs' : '.ts'), platform:'node',
    transform:{ define:{'process.env.WS_NO_BUFFER_UTIL':'"1"','process.env.WS_NO_UTF_8_VALIDATE':'"1"'} },
    external:['bufferutil','utf-8-validate']
  })
  try {
    await input.write({file:'build/'+path+(path.startsWith('scripts/') ? '.mjs' : '.js'),format:'esm'})
  } finally { await input.close() }
}
