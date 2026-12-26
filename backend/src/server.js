import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';
import { attachWebSocketHub, hubStatus, connectedCount } from './ws/hub.js';
import { startSimulator } from './simulator.js';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/api/status', (_req, res) => {
  res.json({ ...hubStatus(), demoConnections: connectedCount('demo') });
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 4000;
const server = http.createServer(app);
attachWebSocketHub(server);

server.listen(PORT, () => {
  console.log(`Krikbuzz Live backend listening on :${PORT}`);
  if (process.env.DISABLE_SIMULATOR !== 'true') {
    startSimulator();
  }
});
