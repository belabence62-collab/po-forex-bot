// Összerakja az egyfájlos programot: node build.js
const fs = require('fs'), r = f => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
fs.writeFileSync(__dirname + '/ruhatervezo.html', r('template.html').replace('/*LUA*/', () => r('client.lua')).replace('/*CORE*/', () => r('core.js')).replace('/*APP*/', () => r('app.js')));
