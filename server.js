var http = require('http');
var fs = require('fs');
var path = require('path');
var WebSocketServer = require('ws').WebSocketServer;

var PORT = process.env.PORT || 3000;
var pages = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/control.html': 'control.html'
};

var server = http.createServer(function (req, res) {
  var url = req.url.split('?')[0];
  var file = pages[url];
  if (!file) { res.writeHead(404); res.end('No encontrado'); return; }
  fs.readFile(path.join(__dirname, file), function (err, data) {
    if (err) { res.writeHead(500); res.end('Error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

var wss = new WebSocketServer({ server: server });
var rooms = {}; // codigo -> { host: ws, ctrls: [ws] }

function send(ws, obj) {
  if (ws && ws.readyState === 1) { ws.send(JSON.stringify(obj)); }
}

wss.on('connection', function (ws) {
  ws.isAlive = true;
  ws.on('pong', function () { ws.isAlive = true; });

  ws.on('message', function (raw) {
    var m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return; }

    if (m.type === 'host') {
      var code = String(m.code || '').toUpperCase();
      ws.role = 'host';
      ws.code = code;
      rooms[code] = { host: ws, ctrls: [] };
      send(ws, { type: 'ready' });

    } else if (m.type === 'join') {
      var c = String(m.code || '').toUpperCase();
      var room = rooms[c];
      if (!room || room.host.readyState !== 1) { send(ws, { type: 'error', msg: 'nocode' }); return; }
      ws.role = 'ctrl';
      ws.code = c;
      room.ctrls.push(ws);
      send(ws, { type: 'joined' });
      send(room.host, { type: 'joined' });

    } else if (m.type === 'd' && ws.role === 'ctrl') {
      var r = rooms[ws.code];
      if (r) { send(r.host, m); }
    }
  });

  ws.on('close', function () {
    var r = rooms[ws.code];
    if (!r) { return; }
    if (ws.role === 'host' && r.host === ws) {
      for (var i = 0; i < r.ctrls.length; i++) { send(r.ctrls[i], { type: 'hostleft' }); }
      delete rooms[ws.code];
    } else if (ws.role === 'ctrl') {
      var k = r.ctrls.indexOf(ws);
      if (k >= 0) { r.ctrls.splice(k, 1); }
      send(r.host, { type: 'ctrlleft' });
    }
  });
});

// Mantener las conexiones vivas
setInterval(function () {
  wss.clients.forEach(function (ws) {
    if (!ws.isAlive) { ws.terminate(); return; }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

server.listen(PORT, function () { console.log('Servidor en puerto ' + PORT); });
