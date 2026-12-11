import { once } from 'node:events';
import { createConnection } from 'node:net';

export async function scanFile(host: string, port: number, bytes: Buffer): Promise<boolean> {
  const socket = createConnection({ host, port });
  const result = new Promise<string>((resolve, reject) => {
    let reply = '';
    socket.setTimeout(10000, () => socket.destroy(new Error('ClamAV timeout')));
    socket.on('error', reject);
    socket.on('close', () => reject(new Error('ClamAV closed without a result')));
    socket.on('data', (data: Buffer) => {
      reply += data.toString('utf8');
      if (reply.length > 1024) socket.destroy(new Error('Invalid ClamAV response'));
      if (reply.includes('\0')) resolve(reply.split('\0')[0]);
    });
  });
  try {
    socket.write('zINSTREAM\0');
    for (let offset = 0; offset < bytes.length; offset += 65536) {
      const block = bytes.subarray(offset, offset + 65536);
      const header = Buffer.alloc(4);
      header.writeUInt32BE(block.length);
      socket.write(header);
      if (!socket.write(block)) {
        const response = await Promise.race([result, once(socket, 'drain').then(() => null)]);
        if (response !== null) {
          if (response.endsWith(' FOUND')) return false;
          throw new Error('ClamAV stopped before reading the file');
        }
      }
    }
    socket.write(Buffer.alloc(4));
    const response = await result;
    if (response === 'stream: OK') return true;
    if (response.endsWith(' FOUND')) return false;
    throw new Error('ClamAV could not scan the file');
  } finally {
    socket.destroy();
  }
}
