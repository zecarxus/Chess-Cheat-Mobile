const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const origFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (typeof url === 'string' && !/^https?:\/\//i.test(url)) {
    const fileBuf = fs.readFileSync(url);
    return new Response(fileBuf, {
      status: 200,
      headers: { 'content-type': 'application/wasm' },
    });
  }
  return origFetch(url, opts);
};

const stockfishEntry = path.resolve(
  __dirname,
  '../node_modules/stockfish/src/stockfish.js'
);
process.argv[1] = stockfishEntry;
Module.runMain();
