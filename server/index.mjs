import http from 'node:http';
import { handleApiRequest } from './apiHandler.mjs';

const PORT = Number(process.env.PORT || 3001);

const server = http.createServer(async (req, res) => {
  const handled = await handleApiRequest(req, res);
  if (!handled) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Not found' }));
  }
});

server.listen(PORT, () => {
  console.log(`EduGames Arena API server listening on http://localhost:${PORT}`);
});

