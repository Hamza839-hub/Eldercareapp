import './env.js';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { openDatabase } from './db.js';
import { setEmitter } from './emitter.js';
import { createRealtime } from './realtime.js';
import { startOrderSweeper } from './routes/order.js';

const port = Number(process.env.PORT ?? 4000);

// The database must be open before any request is served.
await openDatabase();

const server = createServer(createApp());

setEmitter(createRealtime(server));

startOrderSweeper();

server.listen(port, () => {
  console.log(`ElderCare API ready at http://localhost:${port} (PGlite database)`);
  console.log('REST: /api/v1/* · Socket.io: /tracking, /sos-war-room, /care-feed');
});
