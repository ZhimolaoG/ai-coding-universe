// 用 `node --import <本文件>` 运行构建产物：任何网络访问都会抛出错误，
// 从而把“CLI 不联网”变成可观察的进程行为。
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';

const deny = (channel) => () => {
  throw new Error(`禁止访问网络：CLI 不得调用 ${channel}`);
};

globalThis.fetch = deny('fetch');
net.Socket.prototype.connect = deny('net.Socket.connect');
net.connect = deny('net.connect');
net.createConnection = deny('net.createConnection');
tls.connect = deny('tls.connect');
dns.lookup = deny('dns.lookup');
dns.resolve = deny('dns.resolve');
dns.resolve4 = deny('dns.resolve4');
dns.resolve6 = deny('dns.resolve6');
http.request = deny('http.request');
http.get = deny('http.get');
https.request = deny('https.request');
https.get = deny('https.get');
