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

// Bind every interface: hosts route traffic to the container's public address, not to localhost.
server.listen(port, '0.0.0.0', () => {
  console.log(`ElderCare API listening on 0.0.0.0:${port}`);
  console.log('REST: /api/v1/* · Socket.io: /tracking, /sos-war-room, /care-feed');
});
